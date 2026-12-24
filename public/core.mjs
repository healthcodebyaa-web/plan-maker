// base: sostiene un plan · topping: acompaña a una base · valuation: valoración, se puede llevar sola.
const TYPES = new Set(['base', 'topping', 'valuation']);
const BILLING = new Set(['monthly', 'package']);
const ID = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const COLOR = /^#[0-9a-f]{6}$/i;
export const PAYMENT_PERIODS = Object.freeze([
  {id:'monthly',label:'Mensual',months:1},
  {id:'bimonthly',label:'Bimestral',months:2},
  {id:'quarterly',label:'Trimestral',months:3},
  {id:'semiannual',label:'Semestral',months:6}
].map(Object.freeze));
export const PAYMENT_INSTRUCTIONS = 'Estos son los datos para realizar tu pago. Una vez tengas el comprobante de pago, envíalo a tu grupo de WhatsApp etiquetando a tu coach.';
// Tasa fija asumida para todo: 1 USD = 3.000 COP. Cada precio se muestra en pesos y en dólares; la tasa no se muestra.
export const COP_PER_USD = 3000;
// Los dólares siempre son valores cerrados: múltiplos de 5, redondeados hacia arriba.
export const USD_STEP = 5;
// Cupón personalizado: un porcentaje que define quien arma el bowl. No sale del menú ni depende de la duración.
export const CUSTOM_DISCOUNT_ID = 'personalizado';
export function customDiscount(percent) {
  if (!Number.isSafeInteger(percent) || percent < 1 || percent > 100) throw new Error('El cupón personalizado debe ser un porcentaje entero entre 1 y 100.');
  return {id: CUSTOM_DISCOUNT_ID, name: `Cupón personalizado · ${percent}%`, description: '', kind: 'percent', value: percent, minSubtotal: 0, enabled: true, custom: true};
}
export function selectionKey(entry) { return `${entry.id}${entry.variantId ? ':' + entry.variantId : ''}`; }

function requireText(value, name, limit, optional = false) {
  if (optional && (value === undefined || value === '')) return '';
  if (typeof value !== 'string' || !value.trim() || value.length > limit) throw new Error(`${name}: debe ser un texto de 1 a ${limit} caracteres.`);
  return value.trim().replace(/\s+/g, ' ');
}
function price(value, name) {
  if (!Number.isSafeInteger(value) || value < 0 || value > 1000000000) throw new Error(`${name}: usa un precio entero entre 0 y 1000000000, sin puntos ni símbolos.`);
  return value;
}
function identifier(value, name) {
  if (typeof value !== 'string' || !ID.test(value)) throw new Error(`${name}: usa letras minúsculas, números, guiones o guiones bajos (máximo 64).`);
  return value;
}

export function validateCatalog(raw) {
  if (!raw || raw.schemaVersion !== 1) throw new Error('El catálogo debe tener schemaVersion: 1.');
  if (!Array.isArray(raw.ingredients) || !raw.ingredients.length || raw.ingredients.length > 100) throw new Error('El catálogo debe contener entre 1 y 100 ingredientes.');
  const currency = requireText(raw.currency, 'currency', 3);
  if (!/^[A-Z]{3}$/.test(currency)) throw new Error('currency debe ser un código como COP.');
  const locale = requireText(raw.locale || 'es-CO', 'locale', 32);
  try { new Intl.NumberFormat(locale, {style: 'currency', currency}).format(0); } catch { throw new Error('Moneda o configuración regional no válida.'); }
  const seen = new Set();
  const ingredients = raw.ingredients.map((item, index) => {
    const prefix = `Ingrediente ${index + 1}`;
    if (!item || typeof item !== 'object') throw new Error(`${prefix}: formato no válido.`);
    const id = identifier(item.id, `${prefix}.id`);
    if (seen.has(id)) throw new Error(`El id "${id}" está repetido.`);
    seen.add(id);
    if (!TYPES.has(item.type)) throw new Error(`${id}: type debe ser base, topping o valuation.`);
    if (!BILLING.has(item.billing)) throw new Error(`${id}: billing debe ser monthly o package.`);
    if (!COLOR.test(item.color)) throw new Error(`${id}: color debe tener formato #32b3f2.`);
    if (item.enabled !== undefined && typeof item.enabled !== 'boolean') throw new Error(`${id}: enabled debe ser true o false.`);
    if (item.multiple !== undefined && typeof item.multiple !== 'boolean') throw new Error(`${id}: multiple debe ser true o false.`);
    const details = item.details === undefined ? [] : item.details;
    if (!Array.isArray(details) || details.length > 6) throw new Error(`${id}: details admite hasta 6 textos.`);
    let options;
    if (item.options !== undefined) {
      if (!Array.isArray(item.options) || !item.options.length || item.options.length > 20) throw new Error(`${id}: options admite entre 1 y 20 opciones.`);
      const optionIDs = new Set();
      options = item.options.map(option => {
        const optionID = identifier(option?.id, `${id}.options.id`);
        if (optionIDs.has(optionID)) throw new Error(`${id}: opción "${optionID}" repetida.`);
        optionIDs.add(optionID);
        const billing = option.billing || item.billing;
        if (!BILLING.has(billing)) throw new Error(`${id}: billing de opción no válido.`);
        return {id: optionID, name: requireText(option.name, `${id}.options.name`, 100), price: price(option.price, `${id}.options.price`), billing,
          ...(option.ref !== undefined ? {ref: identifier(option.ref, `${id}.options.ref`)} : {})};
      });
    }
    return {
      id, type: item.type, name: requireText(item.name, `${id}.name`, 80),
      description: requireText(item.description, `${id}.description`, 240),
      details: details.map(detail => requireText(detail, `${id}.details`, 240)),
      price: price(item.price, `${id}.price`), billing: item.billing,
      color: item.color, icon: requireText(item.icon || 'sparkles', `${id}.icon`, 32),
      enabled: item.enabled !== false, multiple: item.multiple === true, ...(options ? {options} : {}),
      ...(item.ref !== undefined ? {ref: identifier(item.ref, `${id}.ref`)} : {})
    };
  });
  const discounts = validateList(raw.discounts, 'discounts', 20, discount => {
    if (!['percent','fixed'].includes(discount.kind)) throw new Error('El descuento debe ser percent o fixed.');
    const value = price(discount.value, 'discount.value');
    if (discount.kind === 'percent' && value > 100) throw new Error('El porcentaje debe estar entre 0 y 100.');
    if(discount.periodId!==undefined&&!PAYMENT_PERIODS.some(period=>period.id===discount.periodId))throw new Error('discount.periodId debe ser monthly, bimonthly, quarterly o semiannual.');
    return {id: identifier(discount.id,'discount.id'), name: requireText(discount.name,'discount.name',60),
      description: requireText(discount.description,'discount.description',200,true), kind: discount.kind, value,
      minSubtotal: price(discount.minSubtotal ?? 0,'discount.minSubtotal'), enabled: discount.enabled !== false,
      ...(discount.periodId!==undefined?{periodId:discount.periodId}:{})};
  });
  const presets = validateList(raw.presets, 'presets', 20, preset => {
    if (!Array.isArray(preset.items) || !preset.items.length || preset.items.length > 100) throw new Error('Cada predeterminado necesita entre 1 y 100 ingredientes.');
    const ids = new Set();
    const items = preset.items.map(entry => {
      const id = identifier(entry?.id,'preset.items.id');
      const value={id,...(entry.variantId !== undefined ? {variantId:identifier(entry.variantId,'preset.items.variantId')} : {})};
      const item=ingredients.find(item=>item.id===id);
      const key=item?.multiple ? selectionKey({id,variantId:value.variantId??item.options?.[0].id}) : id;
      if (ids.has(key)) throw new Error('Un predeterminado no puede repetir la misma selección.');
      ids.add(key);
      return value;
    });
    const available = items.every(entry => {const item=ingredients.find(item=>item.id===entry.id&&item.enabled);return item && (item.options ? !entry.variantId||item.options.some(option=>option.id===entry.variantId) : !entry.variantId);})
      && items.some(entry=>ingredients.some(item=>item.id===entry.id&&item.type==='base'));
    return {id:identifier(preset.id,'preset.id'),name:requireText(preset.name,'preset.name',60),
      description:requireText(preset.description,'preset.description',180,true),items,enabled:preset.enabled!==false,available};
  });
  return {schemaVersion: 1, currency, locale, brand: {name: requireText(raw.brand?.name || 'HEALTHCODE', 'brand.name', 60)},
    llave: requireText(raw.llave, 'llave', 160, true),
    pricingNotice: requireText(raw.pricingNotice, 'pricingNotice', 400, true), ingredients, discounts, presets};
}

function validateList(input, name, limit, transform) {
  if (input === undefined) return [];
  if (!Array.isArray(input) || input.length > limit) throw new Error(`${name}: admite hasta ${limit} elementos.`);
  const seen=new Set();
  return input.map(entry=>{
    if (!entry||typeof entry!=='object') throw new Error(`${name}: elemento no válido.`);
    if (entry.enabled!==undefined&&typeof entry.enabled!=='boolean') throw new Error(`${name}: enabled debe ser true o false.`);
    const value=transform(entry);if(seen.has(value.id))throw new Error(`${name}: id repetido "${value.id}".`);seen.add(value.id);return value;
  });
}

export function buildPresetSelection(catalog, id) {
  const preset=catalog.presets?.find(preset=>preset.id===id&&preset.enabled&&preset.available);
  if(!preset)throw new Error('Este bowl predeterminado no está disponible. Revisa sus ingredientes en el catálogo.');
  return preset.items.reduce((selection,item)=>addIngredient(catalog,selection,item.id,item.variantId),[]);
}

export function addIngredient(catalog, selection, id, variantId) {
  const item = catalog.ingredients.find(item => item.id === id && item.enabled);
  if (!item) throw new Error('Este ingrediente no está disponible.');
  const existing = selection.find(entry => entry.id === id && (!item.multiple || entry.variantId === (variantId ?? item.options?.[0].id)));
  if (existing && variantId === undefined) return selection.map(entry => ({...entry}));
  const variant = variantId ?? item.options?.[0].id;
  if (item.options && !item.options.some(option => option.id === variant)) throw new Error('La opción elegida no existe.');
  if (!item.options && variant !== undefined) throw new Error('Este ingrediente no tiene opciones.');
  const entry = {id, ...(variant ? {variantId: variant} : {})};
  return existing ? selection.map(current => current === existing ? entry : {...current}) : [...selection.map(current => ({...current})), entry];
}

export function removeIngredient(selection, id, variantId) { return selection.filter(entry => entry.id !== id || (variantId !== undefined && entry.variantId !== variantId)).map(entry => ({...entry})); }

/** discountChoice: null, el id de un ticket del catálogo o {percent} para un cupón personalizado. */
export function calculatePlan(catalog, selection, discountChoice = null, periodId = 'monthly') {
  const period=PAYMENT_PERIODS.find(period=>period.id===periodId);
  if(!period)throw new Error('El período de pago no es válido.');
  if (!Array.isArray(selection) || selection.length > 100) throw new Error('Selección no válida.');
  const seen = new Set();
  const lines = selection.map(entry => {
    if (!entry) throw new Error('La selección contiene ingredientes duplicados o inválidos.');
    const item = catalog.ingredients.find(item => item.id === entry.id && item.enabled);
    if (!item) throw new Error('La selección contiene un ingrediente no disponible.');
    const key=item.multiple ? selectionKey(entry) : entry.id;
    if(seen.has(key))throw new Error('La selección contiene ingredientes duplicados o inválidos.');
    seen.add(key);
    const variant = item.options?.find(option => option.id === entry.variantId);
    if ((item.options && !variant) || (!item.options && entry.variantId !== undefined)) throw new Error('La selección contiene una opción no válida.');
    const unitPrice=variant ? variant.price : item.price, billing=variant ? variant.billing : item.billing;
    const times=billing==='monthly'?period.months:1, unitUSD=toUSD(unitPrice);
    return {...item, price: unitPrice, billing, lineTotal:unitPrice*times, usdPrice: unitUSD, usdLineTotal: unitUSD*times,
      variantId: variant?.id, variantName: variant?.name, ref: variant ? variant.ref : item.ref};
  });
  const recurringTotal = lines.filter(line => line.billing === 'monthly').reduce((sum, line) => sum + line.price, 0);
  const packageTotal = lines.filter(line => line.billing === 'package').reduce((sum, line) => sum + line.price, 0);
  const baseCount = lines.filter(line => line.type === 'base').length;
  const valuationCount = lines.filter(line => line.type === 'valuation').length;
  const periodTotal = recurringTotal * period.months;
  const subtotal = periodTotal + packageTotal;
  let discount = null, discountTotal = 0;
  if (discountChoice !== null) {
    const ticket=typeof discountChoice==='object'?customDiscount(discountChoice.percent):catalog.discounts?.find(ticket=>ticket.id===discountChoice&&ticket.enabled);
    if(!ticket)throw new Error('Este ticket de descuento no está disponible.');
    const periodEligible=!ticket.periodId||ticket.periodId===period.id;
    discount={...ticket,periodEligible,eligible:periodEligible&&subtotal>=ticket.minSubtotal&&subtotal>0};
    if(discount.eligible)discountTotal=Math.min(subtotal,ticket.kind==='percent'?Math.round(subtotal*ticket.value/100):ticket.value);
  }
  const total = subtotal - discountTotal;
  // Los dólares se suman desde el precio en dólares de cada servicio, así el reporte siempre cuadra: líneas, subtotales y total.
  const usdOf = billing => lines.filter(line => line.billing === billing).reduce((sum, line) => sum + line.usdLineTotal, 0);
  const usdPeriodTotal = usdOf('monthly'), usdPackageTotal = usdOf('package'), usdSubtotal = usdPeriodTotal + usdPackageTotal;
  let usdDiscount = 0;
  if (discountTotal) {
    // El descuento resta: se redondea hacia abajo al múltiplo de USD_STEP, para que el total suba y siga siendo un valor cerrado.
    const steps = discount.kind === 'percent' ? usdSubtotal * discount.value / (100 * USD_STEP) : discount.value / (COP_PER_USD * USD_STEP);
    usdDiscount = total === 0 ? usdSubtotal : Math.min(usdSubtotal, Math.floor(steps) * USD_STEP);
  }
  const usd = {periodTotal: usdPeriodTotal, packageTotal: usdPackageTotal, subtotal: usdSubtotal, discountTotal: usdDiscount, total: usdSubtotal - usdDiscount};
  return {lines, recurringTotal, periodTotal, period, packageTotal, subtotal, discount, discountTotal, total, usd,
    baseCount, valuationCount, toppingCount: lines.length - baseCount - valuationCount,
    // Un acompañamiento necesita una base; una valoración se puede enviar sola.
    canFinalize: baseCount > 0 || valuationCount > 0, currency: catalog.currency};
}

export function formatMoney(catalog, amount) {
  return new Intl.NumberFormat(catalog.locale, {style: 'currency', currency: catalog.currency, maximumFractionDigits: 0}).format(amount);
}

/**
 * Pesos a dólares: tasa fija y siempre hacia arriba, hasta el siguiente múltiplo de USD_STEP (179.900 → 59,97 → 60; 199.900 → 66,63 → 70).
 * Un descuento es un valor que resta, así que se redondea hacia abajo (40.000 de descuento → 13,33 → 10): el precio nunca baja por el redondeo.
 */
export function toUSD(amount, {discount = false} = {}) {
  const steps = amount / (COP_PER_USD * USD_STEP);
  return (discount ? Math.floor(steps) : Math.ceil(steps)) * USD_STEP;
}

/** Da formato a un valor que ya está en dólares (ver toUSD y plan.usd). */
export function formatUSD(catalog, amount) {
  return new Intl.NumberFormat(catalog.locale, {style: 'currency', currency: 'USD', maximumFractionDigits: 0}).format(amount);
}
