import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {handle, routeOf} from '../lib/app.mjs';
import {createMemoryStore} from '../lib/store-memory.mjs';
import {hashPassword} from '../lib/auth.mjs';
import {validateMenu, applyMenu} from '../public/menu.mjs';
import {validateCatalog} from '../public/core.mjs';

const ORIGIN = 'https://bowl.example.com';
const TOKEN = 'token-de-gestion-para-pruebas-0123456789';
const rawCatalog = JSON.parse(await readFile(new URL('../public/ingredientes.json', import.meta.url), 'utf8'));
const exampleMenu = JSON.parse(await readFile(new URL('../scripts/menu-ejemplo.json', import.meta.url), 'utf8'));
const passwordHash = await hashPassword('clave-de-prueba', 100000);

async function setup({menu = exampleMenu} = {}) {
  const store = createMemoryStore();
  if (menu) await store.insertMenu(validateMenu(menu));
  const env = {BOWL_PASSWORD_HASH: passwordHash, SESSION_SECRET: 's'.repeat(40), GESTION_TOKEN: TOKEN};
  let now = new Date('2026-12-15T15:00:00Z'), cookie = '';
  const call = async (method, path, {body, headers = {}, auth = false, origin = true} = {}) => {
    const request = new Request(`${ORIGIN}/api/handler?route=${encodeURIComponent(path.split('?')[0])}${path.includes('?') ? '&' + path.split('?')[1] : ''}`, {
      method,
      headers: {host: 'bowl.example.com', ...(origin ? {origin: ORIGIN} : {}), ...(cookie ? {cookie} : {}),
        ...(auth ? {authorization: `Bearer ${TOKEN}`} : {}), ...(body !== undefined ? {'content-type': 'application/json'} : {}), ...headers},
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const response = await handle(request, {store, env, rawCatalog, now});
    const setCookie = response.headers.get('set-cookie');
    if (setCookie) cookie = setCookie.split(';')[0];
    return {status: response.status, body: await response.json()};
  };
  return {store, call, setNow: value => { now = value; }, clearCookie: () => { cookie = ''; }};
}

function orderInput(overrides = {}) {
  return {
    client_request_id: randomUUID(), menu_revision: 1,
    person: {name: 'Andrea', last_name: 'Gómez', phone: '300 123 4567'},
    plan: {months: 3, start: '2026-12-20', ticket_id: 'trimestre10', notes: 'Prefiere la mañana.'},
    selection: [
      {id: 'entrenamiento', coach_id: '1'},
      {id: 'nutricion', coach_id: '2'},
      {id: 'clases', variantId: 'virtual-4', coach_id: '1'},
      {id: 'capsulas', variantId: 'fisiologia', coach_id: null},
    ],
    quoted: {subtotal: 1219400, discount: 121940, total: 1097460},
    ...overrides,
  };
}

test('la ruta sale de la reescritura de Vercel o de la URL original', () => {
  assert.equal(routeOf(new Request('https://x/api/handler?route=orders/HC-ABC123/withdraw')), 'orders/HC-ABC123/withdraw');
  assert.equal(routeOf(new Request('https://x/api/gestion/orders?status=pending')), 'gestion/orders');
});

test('login: clave errada, nombre obligatorio, origen y límite de intentos', async () => {
  const {call} = await setup();
  assert.equal((await call('GET', 'menu')).status, 401);
  assert.equal((await call('POST', 'login', {body: {password: 'clave-de-prueba', name: ''}})).status, 400);
  assert.equal((await call('POST', 'login', {body: {password: 'clave-de-prueba', name: 'Mariana'}, origin: false})).status, 403);
  for (let i = 0; i < 10; i++) assert.equal((await call('POST', 'login', {body: {password: 'otra', name: 'Mariana'}})).status, 401);
  const blocked = await call('POST', 'login', {body: {password: 'clave-de-prueba', name: 'Mariana'}});
  assert.equal(blocked.status, 429);
});

test('login correcto abre sesión y entrega el menú; logout la cierra', async () => {
  const {call} = await setup();
  const login = await call('POST', 'login', {body: {password: 'clave-de-prueba', name: '  Mariana  '}});
  assert.equal(login.status, 200);
  assert.equal(login.body.name, 'Mariana');
  assert.equal((await call('GET', 'session')).body.name, 'Mariana');
  const menu = await call('GET', 'menu');
  assert.equal(menu.status, 200);
  assert.equal(menu.body.revision, 1);
  assert.ok(menu.body.items.every(item => !('cost' in item)));
  await call('POST', 'logout');
  assert.equal((await call('GET', 'menu')).status, 401);
});

test('sin menú publicado el bowl avisa y no deja enviar', async () => {
  const {call} = await setup({menu: null});
  await call('POST', 'login', {body: {password: 'clave-de-prueba', name: 'Mariana'}});
  assert.equal((await call('GET', 'menu')).body.code, 'menu_missing');
  assert.equal((await call('POST', 'orders', {body: orderInput()})).body.code, 'menu_missing');
});

test('publicar menú exige token, revisión nueva y es seguro reintentar', async () => {
  const {call} = await setup({menu: null});
  assert.equal((await call('PUT', 'gestion/menu', {body: exampleMenu})).status, 401);
  assert.equal((await call('GET', 'gestion/menu', {auth: true})).body.revision, 0);
  assert.equal((await call('PUT', 'gestion/menu', {body: exampleMenu, auth: true})).status, 201);
  const again = await call('PUT', 'gestion/menu', {body: exampleMenu, auth: true});
  assert.equal(again.status, 200);
  assert.equal(again.body.repeated, true);
  const changed = structuredClone(exampleMenu);
  changed.items[0].price = 1;
  assert.equal((await call('PUT', 'gestion/menu', {body: changed, auth: true})).body.code, 'stale_revision');
  changed.revision = 2;
  assert.equal((await call('PUT', 'gestion/menu', {body: changed, auth: true})).status, 201);
  const invalid = {...changed, revision: 3, items: [{...changed.items[0], cost: 5, requires_coach: 'sí'}]};
  assert.equal((await call('PUT', 'gestion/menu', {body: invalid, auth: true})).status, 400);
});

test('los precios del bowl salen del menú y lo que no está en el menú no se ofrece', () => {
  const menu = validateMenu(structuredClone(exampleMenu));
  menu.items = menu.items.filter(item => item.id !== 'virtual-8').map(item => item.id === 'nutricion' ? {...item, price: 200000} : item);
  const catalog = validateCatalog(applyMenu(rawCatalog, menu));
  assert.equal(catalog.ingredients.find(item => item.id === 'nutricion').price, 200000);
  assert.equal(catalog.ingredients.find(item => item.id === 'clases').options.some(option => option.id === 'virtual-8'), false);
  assert.equal(catalog.discounts.find(ticket => ticket.id === 'trimestre10').periodId, 'quarterly');
  assert.equal(catalog.discounts.find(ticket => ticket.id === 'objetivo5').periodId, undefined);
});

test('todo servicio del menú se ofrece: con su tarjeta si ingredientes.json lo describe y con una genérica si no', () => {
  const menu = validateMenu(structuredClone(exampleMenu));
  const names = type => validateCatalog(applyMenu(rawCatalog, menu)).ingredients.filter(item => item.type === type).map(item => item.name);
  assert.deepEqual(names('valuation'), ['Valoración']);
  assert.deepEqual(names('base'), ['Health Training', 'Performance Training', 'Nutrición', 'HealthCrossfit', 'HealthHyrox']);

  // Servicios creados en Gestión que el bowl no conoce: salen igual, con el nombre de Gestión.
  menu.items.push({id: 'servicio-0123456789ab', name: 'Plan de movilidad', category: 'base', billing: 'monthly', price: 55000, requires_coach: false},
    {id: 'capsulas', name: 'Charla grupal', category: 'topping', billing: 'package', price: 20000, requires_coach: false});
  const catalog = validateCatalog(applyMenu(rawCatalog, menu));
  const generic = catalog.ingredients.find(item => item.ref === 'servicio-0123456789ab');
  assert.deepEqual([generic.id, generic.type, generic.name, generic.price, generic.billing], ['servicio-0123456789ab', 'base', 'Plan de movilidad', 55000, 'monthly']);
  // El id del servicio choca con un ingrediente existente: la tarjeta genérica recibe otro id y conserva su ref.
  const clash = catalog.ingredients.find(item => item.ref === 'capsulas');
  assert.deepEqual([clash.id, clash.type, clash.name], ['capsulas-2', 'topping', 'Charla grupal']);

  // Un ingrediente con enabled: false oculta su servicio en vez de dejarlo como genérico.
  const hidden = structuredClone(rawCatalog);
  hidden.ingredients.find(item => item.id === 'valoracion').enabled = false;
  assert.equal(validateCatalog(applyMenu(hidden, menu)).ingredients.some(item => item.ref === 'valoracion'), false);

  // Con el menú anterior (sin valoración ni programaciones) el bowl queda como estaba.
  const old = validateMenu(structuredClone(exampleMenu));
  old.items = old.items.filter(item => !['valoracion', 'programacion-crossfit', 'programacion-hyrox'].includes(item.id));
  const before = validateCatalog(applyMenu(rawCatalog, old)).ingredients;
  assert.deepEqual(before.filter(item => item.type !== 'topping').map(item => item.id), ['entrenamiento', 'performance-training', 'nutricion']);
  assert.throws(() => validateMenu({...structuredClone(exampleMenu), items: [{...exampleMenu.items[0], category: 'otra'}]}), /category/);
});

test('una orden válida queda pendiente con refs, coaches y total recalculado; reenviarla no la duplica', async () => {
  const {call} = await setup();
  await call('POST', 'login', {body: {password: 'clave-de-prueba', name: 'Mariana'}});
  const input = orderInput();
  const created = await call('POST', 'orders', {body: input});
  assert.equal(created.status, 201);
  assert.match(created.body.id, /^HC-[0-9A-HJKMNP-TV-Z]{6}$/);
  const repeated = await call('POST', 'orders', {body: input});
  assert.equal(repeated.body.id, created.body.id);
  assert.equal(repeated.body.repeated, true);

  const pulled = await call('GET', 'gestion/orders?status=pending', {auth: true});
  assert.equal(pulled.body.schema, 'hc-orden-plan');
  assert.equal(pulled.body.orders.length, 1);
  const order = pulled.body.orders[0];
  assert.equal(order.created_by, 'Mariana');
  assert.deepEqual(order.items.map(item => [item.ref, item.coach_id]),
    [['entrenamiento', '1'], ['nutricion', '2'], ['virtual-4', '1'], ['capsula-fisiologia', null]]);
  assert.deepEqual(order.plan, {months: 3, start: '2026-12-20', ticket_id: 'trimestre10', coupon_percent: null, notes: 'Prefiere la mañana.'});
  // En dólares: 3 × 50 + 3 × 60 + 70 + 10 = 410; el 10% (41) baja a 40.
  assert.deepEqual(order.quoted, {subtotal: 1219400, discount: 121940, total: 1097460, currency: 'COP', total_usd: 370});
  assert.equal(order.person.phone, '300 123 4567');
  const mine = (await call('GET', 'orders')).body.orders[0];
  assert.deepEqual([mine.total, mine.total_usd], [1097460, 370]);
});

test('cupón personalizado: la orden lleva el porcentaje, sin ticket, y el total se recalcula en el servidor', async () => {
  const {call} = await setup();
  await call('POST', 'login', {body: {password: 'clave-de-prueba', name: 'Mariana'}});
  const send = (plan, quoted) => call('POST', 'orders', {body: orderInput({plan: {months: 3, start: '2026-12-20', notes: '', ...plan}, quoted})});
  // 12% sobre 1.219.400 = 146.328, con una duración (trimestral) cuyo ticket sería de 10%.
  const created = await send({coupon_percent: 12}, {subtotal: 1219400, discount: 146328, total: 1073072});
  assert.equal(created.status, 201);
  const order = (await call('GET', 'gestion/orders?status=pending', {auth: true})).body.orders[0];
  assert.deepEqual(order.plan, {months: 3, start: '2026-12-20', ticket_id: null, coupon_percent: 12, notes: ''});
  assert.deepEqual(order.quoted, {subtotal: 1219400, discount: 146328, total: 1073072, currency: 'COP', total_usd: 365});
  assert.equal(order.schema, 'hc-orden-plan');
  assert.equal(order.version, 1);

  // El navegador no decide el descuento: el servidor lo recalcula con el porcentaje.
  assert.equal((await send({coupon_percent: 12}, {subtotal: 1219400, discount: 500000, total: 719400})).body.code, 'menu_changed');
  for (const percent of [0, 101, -1, 12.5, '12', true]) {
    assert.match((await send({coupon_percent: percent}, {subtotal: 1219400, discount: 0, total: 1219400})).body.error, /entre 1 y 100/, String(percent));
  }
  const both = await send({coupon_percent: 12, ticket_id: 'trimestre10'}, {subtotal: 1219400, discount: 146328, total: 1073072});
  assert.equal(both.status, 400);
  assert.match(both.body.error, /no los dos/);
});

test('una valoración sola y un servicio sin tarjeta propia se envían con su ref de Gestión', async () => {
  const menu = structuredClone(exampleMenu);
  menu.items.push({id: 'servicio-0123456789ab', name: 'Plan de movilidad', category: 'base', billing: 'monthly', price: 55000, requires_coach: false});
  const {call} = await setup({menu});
  await call('POST', 'login', {body: {password: 'clave-de-prueba', name: 'Mariana'}});
  const alone = orderInput({plan: {months: 1}, selection: [{id: 'valoracion', coach_id: '2'}], quoted: {subtotal: 60000, discount: 0, total: 60000}});
  assert.equal((await call('POST', 'orders', {body: alone})).status, 201);
  const noCoach = orderInput({plan: {months: 1}, selection: [{id: 'valoracion', coach_id: null}], quoted: {subtotal: 60000, discount: 0, total: 60000}});
  assert.match((await call('POST', 'orders', {body: noCoach})).body.error, /Asigna un coach a Valoración/);
  const mixed = orderInput({plan: {months: 2}, selection: [{id: 'servicio-0123456789ab', coach_id: null}, {id: 'programacion-crossfit', coach_id: '1'}, {id: 'valoracion', coach_id: '2'}],
    quoted: {subtotal: 309800, discount: 0, total: 309800}});
  assert.equal((await call('POST', 'orders', {body: mixed})).status, 201);
  const orders = (await call('GET', 'gestion/orders?status=pending', {auth: true})).body.orders;
  assert.deepEqual(orders[0].items.map(item => [item.ref, item.name, item.billing, item.coach_id]), [['valoracion', 'Valoración', 'package', '2']]);
  assert.deepEqual(orders[1].items.map(item => [item.ref, item.name, item.coach_id]),
    [['servicio-0123456789ab', 'Plan de movilidad', null], ['programacion-crossfit', 'HealthCrossfit', '1'], ['valoracion', 'Valoración', '2']]);
});

test('se rechazan: total desactualizado, coach faltante o inexistente, ticket que no aplica, sin base, sin celular y otro origen', async () => {
  const {call} = await setup();
  await call('POST', 'login', {body: {password: 'clave-de-prueba', name: 'Mariana'}});
  const send = body => call('POST', 'orders', {body});
  assert.equal((await send(orderInput({quoted: {subtotal: 1, discount: 0, total: 1}}))).body.code, 'menu_changed');
  assert.equal((await send(orderInput({menu_revision: 7}))).body.code, 'menu_changed');
  const noCoach = orderInput();
  noCoach.selection[0].coach_id = null;
  assert.match((await send(noCoach)).body.error, /Asigna un coach a Health Training/);
  const ghostCoach = orderInput();
  ghostCoach.selection[0].coach_id = '99';
  assert.equal((await send(ghostCoach)).status, 409);
  const wrongTicket = orderInput({plan: {months: 1, ticket_id: 'trimestre10'}, quoted: {subtotal: 589800, discount: 0, total: 589800}});
  assert.match((await send(wrongTicket)).body.error, /no aplica/);
  const noBase = orderInput({selection: [{id: 'acompanamiento', coach_id: '1'}], plan: {months: 1}, quoted: {subtotal: 75000, discount: 0, total: 75000}});
  assert.match((await send(noBase)).body.error, /base/);
  assert.match((await send(orderInput({person: {name: 'Andrea', phone: ''}}))).body.error, /Celular/);
  assert.equal((await call('POST', 'orders', {body: orderInput(), origin: false})).status, 403);
});

test('Gestión marca recibida e ingresada; los estados cerrados no cambian y la persona puede retirar antes', async () => {
  const {call, clearCookie} = await setup();
  await call('POST', 'login', {body: {password: 'clave-de-prueba', name: 'Mariana'}});
  const first = (await call('POST', 'orders', {body: orderInput()})).body.id;
  const second = (await call('POST', 'orders', {body: orderInput()})).body.id;

  const status = (id, body) => call('POST', `gestion/orders/${id}/status`, {body, auth: true});
  assert.equal((await status(first, {status: 'received'})).body.status, 'received');
  assert.equal((await status(first, {status: 'received'})).status, 200);
  assert.equal((await status(first, {status: 'ingested'})).status, 400);
  assert.equal((await status(first, {status: 'ingested', program_id: 41})).body.status, 'ingested');
  assert.equal((await status(first, {status: 'ingested', program_id: 41})).status, 200);
  assert.equal((await status(first, {status: 'ingested', program_id: 42})).body.code, 'conflict');
  assert.equal((await status(first, {status: 'discarded', reason: 'x'})).body.code, 'closed');

  const mine = await call('GET', 'orders');
  assert.deepEqual(mine.body.orders.map(order => order.status).sort(), ['ingested', 'pending']);
  assert.ok(mine.body.orders.every(order => !('person' in order)));
  assert.equal((await call('POST', `orders/${first}/withdraw`)).status, 409);
  assert.equal((await call('POST', `orders/${second}/withdraw`)).body.status, 'withdrawn');
  assert.equal((await status(second, {status: 'ingested', program_id: 5})).body.code, 'withdrawn');

  clearCookie();
  await call('POST', 'login', {body: {password: 'clave-de-prueba', name: 'Otra persona'}});
  assert.equal((await call('GET', 'orders')).body.orders.length, 0);
  assert.equal((await call('POST', `orders/${second}/withdraw`)).status, 404);
});

test('los datos personales se borran 7 días después de cerrar y las pendientes vencen a los 60 días', async () => {
  const {call, setNow} = await setup();
  await call('POST', 'login', {body: {password: 'clave-de-prueba', name: 'Mariana'}});
  const closed = (await call('POST', 'orders', {body: orderInput()})).body.id;
  const forgotten = (await call('POST', 'orders', {body: orderInput()})).body.id;
  await call('POST', `gestion/orders/${closed}/status`, {body: {status: 'ingested', program_id: '9'}, auth: true});

  setNow(new Date('2026-12-23T15:00:00Z'));
  const pulled = await call('GET', 'gestion/orders?status=pending,received', {auth: true});
  assert.equal(pulled.body.purge.purged, 1);
  assert.deepEqual(pulled.body.orders.map(order => order.id), [forgotten]);

  setNow(new Date('2027-02-20T15:00:00Z'));
  const later = await call('GET', 'gestion/orders', {auth: true});
  assert.equal(later.body.purge.expired, 1);
  assert.equal(later.body.orders.length, 0);
});

test('rutas y métodos desconocidos', async () => {
  const {call} = await setup();
  assert.equal((await call('GET', 'nada')).status, 404);
  assert.equal((await call('DELETE', 'orders')).status, 405);
  assert.equal((await call('POST', 'orders/no-es-codigo/withdraw')).status, 404);
});
