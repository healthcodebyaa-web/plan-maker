/*
 * Menú publicado por Gestión (contrato hc-menu v1) y su combinación con ingredientes.json.
 * Se usa igual en el navegador y en las funciones de Vercel: los precios siempre salen del menú.
 */
import {PAYMENT_PERIODS} from './core.mjs';

export const MENU_SCHEMA = 'hc-menu';
export const MENU_VERSION = 1;
const ITEM_ID = /^[a-z0-9][a-z0-9_-]{0,79}$/;
const COACH_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const MONTHS_TO_PERIOD = new Map(PAYMENT_PERIODS.map(period => [period.months, period.id]));
const CATEGORIES = ['base', 'topping', 'valuation'];
// Presentación de un servicio del menú que ingredientes.json todavía no describe.
const GENERIC = {
  base: {color: '#5cc3e6', icon: 'sparkles'},
  topping: {color: '#8fd8c6', icon: 'sparkles'},
  valuation: {color: '#c9b8f5', icon: 'clipboard'},
};

function fail(message) { throw new Error(`Menú: ${message}`); }
function label(value, name, limit) {
  if (typeof value !== 'string' || !value.trim() || value.length > limit) fail(`${name} debe ser un texto de 1 a ${limit} caracteres.`);
  return value.trim().replace(/\s+/g, ' ');
}
function amount(value, name, maximum = 1000000000) {
  if (!Number.isSafeInteger(value) || value < 0 || value > maximum) fail(`${name} debe ser un entero entre 0 y ${maximum}.`);
  return value;
}
function list(value, name, minimum, maximum) {
  if (!Array.isArray(value) || value.length < minimum || value.length > maximum) fail(`${name} debe tener entre ${minimum} y ${maximum} elementos.`);
  return value;
}
function unique(entries, name) {
  const seen = new Set();
  for (const entry of entries) {
    if (seen.has(entry.id)) fail(`${name} repite el id "${entry.id}".`);
    seen.add(entry.id);
  }
  return entries;
}

/** Valida y normaliza el menú que publica Gestión. Lanza un Error con un mensaje en español. */
export function validateMenu(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail('formato no válido.');
  if (raw.schema !== MENU_SCHEMA) fail(`schema debe ser "${MENU_SCHEMA}".`);
  if (raw.version !== MENU_VERSION) fail(`versión ${raw.version} no soportada; se espera ${MENU_VERSION}.`);
  const revision = amount(raw.revision, 'revision', 2147483647);
  if (revision < 1) fail('revision debe ser 1 o mayor.');
  if (typeof raw.published_at !== 'string' || Number.isNaN(Date.parse(raw.published_at))) fail('published_at debe ser una fecha ISO.');
  if (raw.currency !== 'COP') fail('currency debe ser COP.');
  const items = unique(list(raw.items, 'items', 1, 200).map(item => {
    if (!item || typeof item !== 'object') fail('servicio no válido.');
    if (typeof item.id !== 'string' || !ITEM_ID.test(item.id)) fail(`id de servicio no válido: ${JSON.stringify(item.id)}.`);
    if (!CATEGORIES.includes(item.category)) fail(`${item.id}: category debe ser base, topping o valuation.`);
    if (!['monthly', 'package'].includes(item.billing)) fail(`${item.id}: billing debe ser monthly o package.`);
    if (typeof item.requires_coach !== 'boolean') fail(`${item.id}: requires_coach debe ser true o false.`);
    return {id: item.id, name: label(item.name, `${item.id}.name`, 150), category: item.category, billing: item.billing,
      price: amount(item.price, `${item.id}.price`), requires_coach: item.requires_coach};
  }), 'items');
  const tickets = unique(list(raw.tickets ?? [], 'tickets', 0, 50).map(ticket => {
    if (!ticket || typeof ticket !== 'object') fail('ticket no válido.');
    if (typeof ticket.id !== 'string' || !ITEM_ID.test(ticket.id)) fail(`id de ticket no válido: ${JSON.stringify(ticket.id)}.`);
    if (!['percent', 'fixed'].includes(ticket.kind)) fail(`${ticket.id}: kind debe ser percent o fixed.`);
    const value = amount(ticket.value, `${ticket.id}.value`, ticket.kind === 'percent' ? 100 : 1000000000);
    if (ticket.months !== undefined && ticket.months !== null && !MONTHS_TO_PERIOD.has(ticket.months)) fail(`${ticket.id}: months debe ser 1, 2, 3 o 6.`);
    return {id: ticket.id, name: label(ticket.name, `${ticket.id}.name`, 100), kind: ticket.kind, value,
      ...(ticket.months ? {months: ticket.months} : {})};
  }), 'tickets');
  const coaches = unique(list(raw.coaches ?? [], 'coaches', 0, 200).map(coach => {
    if (!coach || typeof coach !== 'object') fail('coach no válido.');
    if (typeof coach.id !== 'string' || !COACH_ID.test(coach.id)) fail(`id de coach no válido: ${JSON.stringify(coach.id)}.`);
    return {id: coach.id, name: label(coach.name, `coach ${coach.id}.name`, 120)};
  }), 'coaches');
  return {schema: MENU_SCHEMA, version: MENU_VERSION, revision, published_at: raw.published_at, currency: 'COP', items, tickets, coaches};
}

function genericDescription(item) {
  if (item.category === 'valuation') return 'Una valoración para conocer tu punto de partida.';
  return item.billing === 'monthly' ? 'Servicio mensual de HealthCode.' : 'Servicio de pago único de HealthCode.';
}

/**
 * Devuelve una copia de ingredientes.json con precios, cobro y tickets tomados del menú.
 * Un ingrediente u opción cuyo `ref` no está en el menú no se ofrece. Al revés, todo servicio del menú se ofrece:
 * si ningún ingrediente lo referencia (ni siquiera uno con enabled: false, que sirve para ocultarlo), sale con una
 * tarjeta genérica que usa el nombre de Gestión. El resultado se pasa a validateCatalog().
 */
export function applyMenu(rawCatalog, menu) {
  const items = new Map(menu.items.map(item => [item.id, item]));
  const ingredients = [];
  for (const ingredient of rawCatalog.ingredients || []) {
    if (ingredient?.enabled === false) continue;
    if (Array.isArray(ingredient.options)) {
      const options = ingredient.options.filter(option => items.has(option.ref)).map(option => {
        const item = items.get(option.ref);
        return {...option, price: item.price, billing: item.billing};
      });
      if (!options.length) continue;
      ingredients.push({...ingredient, options, price: options[0].price, billing: options[0].billing});
    } else {
      const item = items.get(ingredient.ref);
      if (!item) continue;
      ingredients.push({...ingredient, price: item.price, billing: item.billing});
    }
  }
  const described = new Set(), taken = new Set();
  for (const ingredient of rawCatalog.ingredients || []) {
    if (!ingredient || typeof ingredient !== 'object') continue;
    taken.add(ingredient.id);
    if (Array.isArray(ingredient.options)) ingredient.options.forEach(option => described.add(option?.ref));
    else described.add(ingredient.ref);
  }
  for (const item of menu.items) {
    if (described.has(item.id)) continue;
    let id = item.id.slice(0, 64);
    for (let n = 2; taken.has(id); n++) id = `${item.id.slice(0, 64 - String(n).length - 1)}-${n}`;
    taken.add(id);
    ingredients.push({id, ref: item.id, type: item.category, name: item.name.slice(0, 80), description: genericDescription(item),
      price: item.price, billing: item.billing, ...GENERIC[item.category], enabled: true});
  }
  if (!ingredients.length) throw new Error('El menú publicado por Gestión no tiene servicios para el bowl.');
  const tickets = new Map(menu.tickets.map(ticket => [ticket.id, ticket]));
  const discounts = (rawCatalog.discounts || []).filter(discount => discount?.enabled !== false && tickets.has(discount.id)).map(discount => {
    const ticket = tickets.get(discount.id);
    const {periodId: _ignored, ...rest} = discount;
    return {...rest, kind: ticket.kind, value: ticket.value,
      ...(ticket.months ? {periodId: MONTHS_TO_PERIOD.get(ticket.months)} : {})};
  });
  return {...rawCatalog, currency: menu.currency, ingredients, discounts};
}

/** Datos de Gestión para una línea del plan (por su ref). */
export function menuItem(menu, ref) { return menu.items.find(item => item.id === ref) || null; }
