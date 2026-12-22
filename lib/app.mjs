/*
 * API del bowl. Una sola función recibe todas las rutas /api/* (ver vercel.json) y las resuelve aquí.
 * handle(request, deps) devuelve un Response; deps = {store, env, rawCatalog, now?}.
 */
import {createSession, readSession, sessionCookie, clearedCookie, cookieValue, verifyPassword, hasGestionToken, sameOrigin, clientIp} from './auth.mjs';
import {buildOrder, newOrderId, orderForGestion, orderForSeller, gestionTransition, OrderError, ORDER_ID, ORDER_SCHEMA, ORDER_VERSION} from './orders.mjs';
import {validateMenu} from '../public/menu.mjs';

const MAX_BODY = 64 * 1024;
const LOGIN_WINDOW_MINUTES = 15;
const LOGIN_MAX_FAILURES = 10;
const DAY = 24 * 60 * 60 * 1000;

class HttpError extends Error {
  constructor(status, message, code = 'error') { super(message); this.status = status; this.code = code; }
}

/** JSON con claves ordenadas: jsonb de Postgres no conserva el orden original. */
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  return JSON.stringify(value);
}

function json(status, body, headers = {}) {
  return new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers}});
}

async function readJson(request) {
  const type = request.headers.get('content-type') || '';
  if (!type.toLowerCase().startsWith('application/json')) throw new HttpError(415, 'Envía los datos como JSON.');
  const text = await request.text();
  if (text.length > MAX_BODY) throw new HttpError(413, 'Los datos superan el tamaño permitido.');
  try { return JSON.parse(text); } catch { throw new HttpError(400, 'JSON no válido.'); }
}

/** Ruta relativa a /api, venga de la reescritura (?route=) o de la URL original. */
export function routeOf(request) {
  const url = new URL(request.url);
  const rewritten = url.searchParams.get('route');
  const path = rewritten !== null ? rewritten : url.pathname.replace(/^\/api\/?/, '');
  return path.replace(/^\/+|\/+$/g, '');
}

function secure(env) { return env.COOKIE_INSECURE !== '1'; }

/** La sesión se valida con el mismo reloj que la creó (now), no con el del sistema. */
function session(request, env, now) {
  const value = cookieValue(request);
  return value ? readSession(value, env.SESSION_SECRET, now.getTime()) : null;
}

function requireSession(request, env, now, {mutation = false} = {}) {
  const current = session(request, env, now);
  if (!current) throw new HttpError(401, 'Tu sesión terminó. Vuelve a entrar.', 'unauthenticated');
  if (mutation && !sameOrigin(request)) throw new HttpError(403, 'Origen no permitido.', 'forbidden');
  return current;
}

function requireGestion(request, env) {
  if (!hasGestionToken(request, env.GESTION_TOKEN)) throw new HttpError(401, 'Token de Gestión no válido.', 'unauthenticated');
}

function loginWindow(now) {
  const size = LOGIN_WINDOW_MINUTES * 60 * 1000;
  return new Date(Math.floor(now.getTime() / size) * size).toISOString();
}

function cleanSellerName(value) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001f\u007f]/g, '').trim().replace(/\s+/g, ' ').slice(0, 60);
}

async function purge(store, now) {
  return store.purge(now.toISOString(), {
    closedBefore: new Date(now.getTime() - 7 * DAY).toISOString(),
    pendingBefore: new Date(now.getTime() - 60 * DAY).toISOString(),
  });
}

const routes = {
  async 'GET session'({request, env, now}) {
    const current = session(request, env, now);
    if (!current) throw new HttpError(401, 'Sin sesión.', 'unauthenticated');
    return json(200, {name: current.name});
  },

  async 'POST login'({request, env, store, now}) {
    if (!sameOrigin(request)) throw new HttpError(403, 'Origen no permitido.', 'forbidden');
    const body = await readJson(request);
    const name = cleanSellerName(body.name);
    if (!name) throw new HttpError(400, 'Escribe tu nombre para saber quién arma cada plan.');
    const ip = clientIp(request), window = loginWindow(now);
    if (await store.countLoginFailures(ip, window) >= LOGIN_MAX_FAILURES) {
      throw new HttpError(429, `Demasiados intentos. Espera ${LOGIN_WINDOW_MINUTES} minutos e intenta de nuevo.`, 'rate_limited');
    }
    if (!(await verifyPassword(body.password, env.BOWL_PASSWORD_HASH))) {
      await store.addLoginFailure(ip, window);
      throw new HttpError(401, 'La clave no es correcta.', 'bad_password');
    }
    const token = createSession(name, env.SESSION_SECRET, now.getTime());
    return json(200, {name}, {'Set-Cookie': sessionCookie(token, {secure: secure(env)})});
  },

  async 'POST logout'({env}) {
    return json(200, {ok: true}, {'Set-Cookie': clearedCookie({secure: secure(env)})});
  },

  async 'GET menu'({request, env, store, now}) {
    requireSession(request, env, now);
    const menu = await store.getMenu();
    if (!menu) throw new HttpError(404, 'El menú aún no está publicado desde Gestión.', 'menu_missing');
    return json(200, menu);
  },

  async 'POST orders'({request, env, store, rawCatalog, now}) {
    const current = requireSession(request, env, now, {mutation: true});
    const input = await readJson(request);
    const previous = typeof input.client_request_id === 'string' ? await store.getOrderByRequest(input.client_request_id.toLowerCase()) : null;
    if (previous) return json(200, {id: previous.id, status: previous.status, created_at: previous.created_at, repeated: true});
    const menu = await store.getMenu();
    for (let attempt = 0; attempt < 5; attempt++) {
      const order = buildOrder({input, menu, rawCatalog, createdBy: current.name, id: newOrderId(), now});
      const result = await store.insertOrder(order);
      if (result.inserted) return json(201, {id: order.id, status: order.status, created_at: order.created_at});
      if (result.conflict === 'request') {
        const existing = await store.getOrderByRequest(order.client_request_id);
        return json(200, {id: existing.id, status: existing.status, created_at: existing.created_at, repeated: true});
      }
    }
    throw new HttpError(503, 'No se pudo asignar un código a la orden. Intenta de nuevo.');
  },

  async 'GET orders'({request, env, store, now}) {
    const current = requireSession(request, env, now);
    const since = new Date(now.getTime() - 30 * DAY).toISOString();
    const orders = await store.listOrdersByCreator(current.name, since);
    return json(200, {orders: orders.map(orderForSeller)});
  },

  async 'POST orders/:id/withdraw'({request, env, store, now, params}) {
    const current = requireSession(request, env, now, {mutation: true});
    const order = await store.getOrder(params.id);
    if (!order || order.created_by !== current.name) throw new HttpError(404, 'No encontramos esa orden entre tus envíos.', 'not_found');
    if (order.status === 'withdrawn') return json(200, orderForSeller(order));
    if (!['pending', 'received'].includes(order.status)) throw new HttpError(409, 'Esta orden ya fue procesada en Gestión.', 'closed');
    const updated = await store.updateOrderStatus(order.id, ['pending', 'received'], {status: 'withdrawn', program_id: null, reason: 'Retirada por quien armó el plan.'}, now.toISOString());
    if (!updated) throw new HttpError(409, 'La orden cambió mientras la retirabas. Actualiza la lista.', 'conflict');
    return json(200, orderForSeller(updated));
  },

  async 'GET gestion/menu'({request, env, store}) {
    requireGestion(request, env);
    const menu = await store.getMenu();
    return json(200, {revision: menu?.revision ?? 0, published_at: menu?.published_at ?? null});
  },

  async 'PUT gestion/menu'({request, env, store}) {
    requireGestion(request, env);
    let menu;
    try { menu = validateMenu(await readJson(request)); } catch (error) {
      if (error instanceof HttpError) throw error;
      throw new HttpError(400, error.message, 'invalid');
    }
    const current = await store.getMenu();
    if (current && menu.revision <= current.revision) {
      const same = await store.getMenuRevision(menu.revision);
      if (same && canonical(same) === canonical(menu)) return json(200, {revision: menu.revision, published_at: same.published_at, repeated: true});
      throw new HttpError(409, `La revisión ${menu.revision} no es nueva: la vigente es ${current.revision}.`, 'stale_revision');
    }
    await store.insertMenu(menu);
    return json(201, {revision: menu.revision, published_at: menu.published_at});
  },

  async 'GET gestion/orders'({request, env, store, now}) {
    requireGestion(request, env);
    const wanted = (new URL(request.url).searchParams.get('status') || 'pending').split(',');
    if (!wanted.every(status => ['pending', 'received'].includes(status))) throw new HttpError(400, 'status admite pending y received.');
    const cleanup = await purge(store, now);
    const orders = await store.listOrdersByStatus(wanted);
    return json(200, {schema: ORDER_SCHEMA, version: ORDER_VERSION, orders: orders.map(orderForGestion), purge: cleanup});
  },

  async 'POST gestion/orders/:id/status'({request, env, store, now, params}) {
    requireGestion(request, env);
    const body = await readJson(request);
    const order = await store.getOrder(params.id);
    if (!order) throw new HttpError(404, 'Orden no encontrada.', 'not_found');
    const step = gestionTransition(order, body);
    if (step.same) return json(200, orderForGestion(order));
    const updated = await store.updateOrderStatus(order.id, step.from, step.changes, now.toISOString());
    if (!updated) {
      const latest = await store.getOrder(order.id);
      const retry = gestionTransition(latest, body);
      if (retry.same) return json(200, orderForGestion(latest));
      throw new HttpError(409, 'La orden cambió mientras se actualizaba. Vuelve a traer los planes.', 'conflict');
    }
    return json(200, orderForGestion(updated));
  },
};

function match(method, route) {
  const parts = route.split('/');
  let allowed = false;
  for (const key of Object.keys(routes)) {
    const [verb, pattern] = key.split(' ');
    const expected = pattern.split('/');
    if (expected.length !== parts.length) continue;
    const params = {};
    if (expected.every((segment, index) => {
      if (segment === ':id') { params.id = parts[index]; return ORDER_ID.test(parts[index]); }
      return segment === parts[index];
    })) {
      if (verb === method) return {handler: routes[key], params};
      allowed = true;
    }
  }
  return allowed ? {allowed} : null;
}

export async function handle(request, {store, env, rawCatalog, now = new Date()}) {
  try {
    const found = match(request.method, routeOf(request));
    if (!found) throw new HttpError(404, 'Ruta no encontrada.', 'not_found');
    if (!found.handler) throw new HttpError(405, 'Método no permitido.', 'method');
    return await found.handler({request, env, store, rawCatalog, now, params: found.params});
  } catch (error) {
    if (error instanceof HttpError || error instanceof OrderError) {
      return json(error.status, {error: error.message, code: error.code});
    }
    console.error('[bowl-api]', error);
    return json(500, {error: 'Ocurrió un error en el servidor. Intenta de nuevo.', code: 'server'});
  }
}
