/* Órdenes de plan (contrato hc-orden-plan v1): validación, recálculo y estados. */
import {randomBytes} from 'node:crypto';
import {validateCatalog, calculatePlan, selectionKey, PAYMENT_PERIODS} from '../public/core.mjs';
import {applyMenu, menuItem} from '../public/menu.mjs';

export const ORDER_SCHEMA = 'hc-orden-plan';
export const ORDER_VERSION = 1;
export const STATUSES = ['pending', 'received', 'ingested', 'discarded', 'withdrawn'];
const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export class OrderError extends Error {
  constructor(message, status = 400, code = 'invalid') { super(message); this.status = status; this.code = code; }
}

export function newOrderId() {
  const bytes = randomBytes(6);
  return 'HC-' + Array.from(bytes, byte => CROCKFORD[byte & 31]).join('');
}
export const ORDER_ID = /^HC-[0-9A-HJKMNP-TV-Z]{6}$/;

function cleanText(value, name, limit, required = false) {
  if (value === undefined || value === null) value = '';
  if (typeof value !== 'string') throw new OrderError(`${name}: debe ser texto.`);
  const text = value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();
  if (required && !text) throw new OrderError(`${name} es obligatorio.`);
  if (text.length > limit) throw new OrderError(`${name}: máximo ${limit} caracteres.`);
  return text;
}

function cleanDate(value) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new OrderError('Fecha de inicio: usa el formato AAAA-MM-DD.');
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value || value < '2024-01-01' || value > '2100-12-31') {
    throw new OrderError('Fecha de inicio no válida.');
  }
  return value;
}

function cleanPerson(raw) {
  if (!raw || typeof raw !== 'object') throw new OrderError('Faltan los datos de la persona.');
  const phone = cleanText(raw.phone, 'Celular', 80, true);
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) throw new OrderError('Celular: escribe un número válido (7 a 15 dígitos).');
  const email = cleanText(raw.email, 'Correo', 180);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new OrderError('Correo no válido.');
  return {
    name: cleanText(raw.name, 'Nombre', 120, true), last_name: cleanText(raw.last_name, 'Apellido', 120),
    phone, email, instagram: cleanText(raw.instagram, 'Instagram', 100), age: cleanText(raw.age === undefined ? '' : String(raw.age), 'Edad', 20),
  };
}

/**
 * Valida lo que envía el navegador, recalcula con el menú vigente y devuelve la orden lista para guardar.
 * input: {client_request_id, menu_revision, person, plan:{months,start,ticket_id,coupon_percent,notes}, selection:[{id,variantId,coach_id}], quoted}
 * El descuento es un ticket del menú (ticket_id) o un cupón personalizado (coupon_percent, entero de 1 a 100); nunca los dos.
 */
export function buildOrder({input, menu, rawCatalog, createdBy, id, now = new Date()}) {
  if (!input || typeof input !== 'object') throw new OrderError('Orden no válida.');
  if (typeof input.client_request_id !== 'string' || !UUID.test(input.client_request_id)) throw new OrderError('Falta el identificador del envío.');
  if (!menu) throw new OrderError('El menú aún no está publicado desde Gestión.', 409, 'menu_missing');
  if (input.menu_revision !== menu.revision) throw new OrderError('El menú se actualizó; revisa el plan antes de enviarlo.', 409, 'menu_changed');
  const plan = input.plan && typeof input.plan === 'object' ? input.plan : {};
  const period = PAYMENT_PERIODS.find(entry => entry.months === plan.months);
  if (!period) throw new OrderError('La duración debe ser 1, 2, 3 o 6 meses.');
  if (!Array.isArray(input.selection) || !input.selection.length || input.selection.length > 50) throw new OrderError('Selecciona entre 1 y 50 servicios.');
  const ticketId = plan.ticket_id === undefined || plan.ticket_id === null || plan.ticket_id === '' ? null : plan.ticket_id;
  if (ticketId !== null && typeof ticketId !== 'string') throw new OrderError('Ticket no válido.');
  const couponPercent = plan.coupon_percent === undefined || plan.coupon_percent === null ? null : plan.coupon_percent;
  if (couponPercent !== null && (!Number.isSafeInteger(couponPercent) || couponPercent < 1 || couponPercent > 100)) {
    throw new OrderError('El cupón personalizado debe ser un porcentaje entero entre 1 y 100.');
  }
  if (couponPercent !== null && ticketId !== null) throw new OrderError('Usa un ticket o el cupón personalizado, no los dos.');

  let catalog, summary;
  try {
    catalog = validateCatalog(applyMenu(rawCatalog, menu));
    const selection = input.selection.map(entry => {
      if (!entry || typeof entry !== 'object' || typeof entry.id !== 'string') throw new Error('Servicio no válido.');
      return {id: entry.id, ...(entry.variantId !== undefined && entry.variantId !== null ? {variantId: String(entry.variantId)} : {})};
    });
    summary = calculatePlan(catalog, selection, couponPercent !== null ? {percent: couponPercent} : ticketId, period.id);
  } catch (error) {
    throw new OrderError(error.message || 'La selección no es válida.');
  }
  if (!summary.canFinalize) throw new OrderError('El plan necesita al menos una base o una valoración.');
  if (summary.discount && !summary.discount.eligible) {
    throw new OrderError(`${summary.discount.custom ? summary.discount.name : `El ticket ${summary.discount.name}`} no aplica a este plan. Quítalo o cambia la duración.`);
  }
  const quoted = input.quoted && typeof input.quoted === 'object' ? input.quoted : {};
  if (quoted.subtotal !== summary.subtotal || quoted.discount !== summary.discountTotal || quoted.total !== summary.total) {
    throw new OrderError('El menú se actualizó; revisa el plan antes de enviarlo.', 409, 'menu_changed');
  }

  const coaches = new Set(menu.coaches.map(coach => coach.id));
  const chosen = new Map(input.selection.map(entry => [selectionKey({id: entry.id, variantId: entry.variantId ?? undefined}), entry.coach_id]));
  const items = summary.lines.map(line => {
    const key = selectionKey(line);
    const item = menuItem(menu, line.ref);
    if (!item) throw new OrderError(`${line.name} ya no está en el menú.`, 409, 'menu_changed');
    const rawCoach = chosen.get(key) ?? chosen.get(line.id);
    const coach = rawCoach === undefined || rawCoach === null || rawCoach === '' ? null : String(rawCoach);
    if (coach !== null && !coaches.has(coach)) throw new OrderError(`El coach elegido para ${line.variantName || line.name} ya no está disponible.`, 409, 'menu_changed');
    if (item.requires_coach && coach === null) throw new OrderError(`Asigna un coach a ${line.variantName || line.name}.`);
    return {ref: line.ref, name: line.variantName || line.name, billing: line.billing, coach_id: coach, bowl_key: key};
  });

  return {
    id, client_request_id: input.client_request_id.toLowerCase(), created_at: now.toISOString(),
    created_by: createdBy, menu_revision: menu.revision, status: 'pending', status_at: now.toISOString(),
    program_id: null, reason: null,
    person: cleanPerson(input.person),
    plan: {months: period.months, start: cleanDate(plan.start), ticket_id: summary.discount ? ticketId : null,
      coupon_percent: summary.discount?.custom ? couponPercent : null, notes: cleanText(plan.notes, 'Notas', 2000)},
    items,
    // total_usd: el total en dólares que vio la persona en el PDF (precios cerrados; lo calcula core.mjs).
    quoted: {subtotal: summary.subtotal, discount: summary.discountTotal, total: summary.total, currency: summary.currency, total_usd: summary.usd.total},
  };
}

/** Forma pública de la orden para Gestión (contrato hc-orden-plan v1). */
export function orderForGestion(order) {
  return {schema: ORDER_SCHEMA, version: ORDER_VERSION, id: order.id, created_at: order.created_at, created_by: order.created_by,
    menu_revision: order.menu_revision, status: order.status, status_at: order.status_at, person: order.person,
    plan: order.plan, items: order.items, quoted: order.quoted};
}

/** Resumen para «Mis envíos»: sin datos de contacto. */
export function orderForSeller(order) {
  return {id: order.id, created_at: order.created_at, status: order.status, status_at: order.status_at, reason: order.reason,
    person_name: order.person ? `${order.person.name} ${order.person.last_name}`.trim() : null,
    months: order.plan.months, total: order.quoted.total, total_usd: order.quoted.total_usd ?? null, items: order.items.map(item => item.name)};
}

/**
 * Cambio de estado pedido por Gestión. Devuelve {changes} a aplicar, {same: true} si ya estaba así,
 * o lanza OrderError 409 si la transición no es posible.
 */
export function gestionTransition(order, body) {
  const status = body?.status;
  if (!['received', 'ingested', 'discarded'].includes(status)) throw new OrderError('status debe ser received, ingested o discarded.');
  const programId = status === 'ingested' ? cleanText(body.program_id === undefined || body.program_id === null ? '' : String(body.program_id), 'program_id', 40, true) : null;
  const reason = status === 'discarded' ? cleanText(body.reason, 'Motivo', 500, true) : null;
  if (order.status === status) {
    if (status === 'ingested' && order.program_id !== programId) throw new OrderError(`La orden ya se ingresó como el programa ${order.program_id}.`, 409, 'conflict');
    return {same: true};
  }
  if (order.status === 'withdrawn') throw new OrderError('Quien armó el plan retiró esta orden.', 409, 'withdrawn');
  if (order.status === 'ingested' || order.status === 'discarded') throw new OrderError(`La orden ya está cerrada (${order.status}).`, 409, 'closed');
  if (status === 'received' && order.status !== 'pending') return {same: true};
  return {changes: {status, program_id: programId, reason}, from: status === 'received' ? ['pending'] : ['pending', 'received']};
}
