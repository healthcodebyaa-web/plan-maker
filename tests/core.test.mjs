import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {validateCatalog,addIngredient,removeIngredient,calculatePlan,buildPresetSelection} from '../public/core.mjs';

const catalog = () => ({schemaVersion:1,currency:'COP',locale:'es-CO',brand:{name:'HEALTHCODE'},pricingNotice:'Precios ilustrativos',ingredients:[
  {id:'entreno',type:'base',name:'Entrenamiento',description:'Plan personal',details:['Rutina'],price:180000,billing:'monthly',color:'#32b3f2',icon:'dumbbell'},
  {id:'coach',type:'topping',name:'Clases',description:'Sesiones',price:90000,billing:'package',color:'#7ed6cf',icon:'coach',options:[{id:'virtual-4',name:'4 virtuales',price:90000,billing:'package'},{id:'presencial-4',name:'4 presenciales',price:140000,billing:'package'}]}
]});

test('el bowl inicia vacío, total cero y no permite finalizar',()=>{
  const plan=calculatePlan(validateCatalog(catalog()),[]);
  assert.equal(plan.total,0);assert.deepEqual(plan.lines,[]);assert.equal(plan.canFinalize,false);
});
test('añadir repetidamente no cobra ni crea ingredientes duplicados',()=>{
  const c=validateCatalog(catalog());const one=addIngredient(c,[],'entreno');
  assert.deepEqual(addIngredient(c,one,'entreno'),one);assert.equal(calculatePlan(c,one).total,180000);assert.equal(one.length,1);
});
test('mensualidad y paquetes se desglosan; cambiar opción sustituye el valor',()=>{
  const c=validateCatalog(catalog());let s=addIngredient(c,[],'entreno');s=addIngredient(c,s,'coach');
  let p=calculatePlan(c,s);assert.equal(p.recurringTotal,180000);assert.equal(p.packageTotal,90000);assert.equal(p.total,270000);assert.equal(p.canFinalize,true);
  s=addIngredient(c,s,'coach','presencial-4');p=calculatePlan(c,s);assert.equal(p.total,320000);assert.equal(p.lines[1].variantName,'4 presenciales');assert.equal(s.length,2);
});
test('quitar un ingrediente recalcula; toppings solos requieren una base',()=>{
  const c=validateCatalog(catalog());let s=addIngredient(c,addIngredient(c,[],'entreno'),'coach');
  s=removeIngredient(s,'entreno');assert.equal(calculatePlan(c,s).total,90000);assert.equal(calculatePlan(c,s).canFinalize,false);
  assert.deepEqual(removeIngredient(s,'coach'),[]);
});
test('una valoración se puede llevar sola o con el plan; un acompañamiento sigue necesitando una base',()=>{
  const raw=catalog();raw.ingredients.push({id:'valoracion',type:'valuation',name:'Valoración',description:'Punto de partida',price:60000,billing:'package',color:'#c9b8f5',icon:'clipboard'});
  const c=validateCatalog(raw);let s=addIngredient(c,[],'valoracion');let p=calculatePlan(c,s,null,'quarterly');
  assert.equal(p.canFinalize,true);assert.equal(p.total,60000);assert.deepEqual([p.baseCount,p.toppingCount,p.valuationCount],[0,0,1]);
  s=addIngredient(c,addIngredient(c,s,'entreno'),'coach');p=calculatePlan(c,s);
  assert.equal(p.total,330000);assert.deepEqual([p.baseCount,p.toppingCount,p.valuationCount],[1,1,1]);
  assert.equal(calculatePlan(c,addIngredient(c,[],'coach')).canFinalize,false);
});
test('una base nueva añadida al JSON funciona sin cambiar código',()=>{
  const raw=catalog();raw.ingredients.push({id:'descanso',type:'base',name:'Descanso',description:'Hábitos de sueño',details:[],price:50000,billing:'monthly',color:'#aaccee',icon:'moon'});
  const c=validateCatalog(raw);const p=calculatePlan(c,addIngredient(c,[],'descanso'));assert.equal(p.total,50000);assert.equal(p.baseCount,1);assert.equal(p.lines[0].name,'Descanso');
});
test('rechaza precios inválidos y opciones inválidas antes de cobrar',()=>{
  for(const price of [-1,NaN,Infinity,1.2,'180000',1e13]){const raw=catalog();raw.ingredients[0].price=price;assert.throws(()=>validateCatalog(raw));}
  const c=validateCatalog(catalog());assert.throws(()=>addIngredient(c,[],'no-existe'));assert.throws(()=>addIngredient(c,[],'coach','no-existe'));
});
test('rechaza IDs repetidos, colores peligrosos y categorías desconocidas',()=>{
  let raw=catalog();raw.ingredients[1].id='entreno';assert.throws(()=>validateCatalog(raw));
  raw=catalog();raw.ingredients[0].color='url(https://example.com)';assert.throws(()=>validateCatalog(raw));
  raw=catalog();raw.ingredients[0].type='otra';assert.throws(()=>validateCatalog(raw));
});
test('no acepta selecciones inconsistentes ni ingredientes desactivados',()=>{
  const raw=catalog();raw.ingredients[0].enabled=false;const c=validateCatalog(raw);
  assert.throws(()=>addIngredient(c,[],'entreno'));assert.throws(()=>calculatePlan(c,[{id:'entreno'}]));
  assert.throws(()=>calculatePlan(c,[{id:'coach',variantId:'falsa'}]));
  assert.throws(()=>calculatePlan(c,[{id:'coach',variantId:'virtual-4'},{id:'coach',variantId:'virtual-4'}]));
});
test('un servicio gratuito válido conserva el valor cero',()=>{
  const raw=catalog();raw.ingredients[0].price=0;const c=validateCatalog(raw);assert.equal(calculatePlan(c,addIngredient(c,[],'entreno')).total,0);
});
test('permite ocultar el aviso de precios al configurar un catálogo definitivo',()=>{
  const raw=catalog();raw.pricingNotice='';assert.equal(validateCatalog(raw).pricingNotice,'');
});
test('ticket porcentual y fijo restan del subtotal sin generar totales negativos',()=>{
  const raw=catalog();raw.discounts=[{id:'hola10',name:'Bienvenida',kind:'percent',value:10,minSubtotal:0},{id:'bono',name:'Bono',kind:'fixed',value:999999,minSubtotal:0}];
  const c=validateCatalog(raw),s=addIngredient(c,[],'entreno');let p=calculatePlan(c,s,'hola10');
  assert.equal(p.subtotal,180000);assert.equal(p.discountTotal,18000);assert.equal(p.total,162000);assert.equal(p.recurringTotal,180000);
  p=calculatePlan(c,s,'bono');assert.equal(p.total,0);assert.equal(p.discountTotal,180000);
});
test('ticket con mínimo pendiente se recalcula al añadir o quitar ingredientes',()=>{
  const raw=catalog();raw.discounts=[{id:'bono',name:'Bono',kind:'fixed',value:40000,minSubtotal:250000}];const c=validateCatalog(raw);let s=addIngredient(c,[],'entreno');
  let p=calculatePlan(c,s,'bono');assert.equal(p.discount.eligible,false);assert.equal(p.discountTotal,0);assert.equal(p.total,180000);
  s=addIngredient(c,s,'coach');p=calculatePlan(c,s,'bono');assert.equal(p.discount.eligible,true);assert.equal(p.total,230000);
  s=removeIngredient(s,'coach');p=calculatePlan(c,s,'bono');assert.equal(p.total,180000);
});
test('rechaza tickets desconocidos, desactivados o porcentajes inválidos',()=>{
  const raw=catalog();raw.discounts=[{id:'bono',name:'Bono',kind:'percent',value:101}];assert.throws(()=>validateCatalog(raw));
  raw.discounts[0].value=10;raw.discounts[0].enabled=false;const c=validateCatalog(raw);assert.throws(()=>calculatePlan(c,[],'bono'));assert.throws(()=>calculatePlan(c,[],'falso'));
});
test('un predeterminado selecciona sus ingredientes y modalidad configurados en JSON',()=>{
  const raw=catalog();raw.presets=[{id:'quema-grasa',name:'Quema grasa',description:'Entreno con apoyo',items:[{id:'entreno'},{id:'coach',variantId:'presencial-4'}]}];const c=validateCatalog(raw);
  const selection=buildPresetSelection(c,'quema-grasa');assert.equal(selection.length,2);assert.equal(calculatePlan(c,selection).total,320000);assert.equal(selection[1].variantId,'presencial-4');
});
test('un predeterminado con ingredientes retirados se oculta sin romper el catálogo',()=>{
  const raw=catalog();raw.presets=[{id:'full',name:'Full',description:'Plan',items:[{id:'retirado'}]}];const c=validateCatalog(raw);assert.equal(c.presets[0].available,false);assert.throws(()=>buildPresetSelection(c,'full'));
});

test('varias cápsulas conviven, se cobran una vez y se retiran individualmente',()=>{
  const raw=catalog();raw.ingredients[1].multiple=true;
  const c=validateCatalog(raw);let s=addIngredient(c,[],'coach','virtual-4');
  s=addIngredient(c,s,'coach','presencial-4');
  assert.equal(s.length,2);assert.equal(calculatePlan(c,s).total,230000);
  assert.deepEqual(addIngredient(c,s,'coach','virtual-4'),s);
  const remaining=removeIngredient(s,'coach','virtual-4');
  assert.equal(remaining.length,1);assert.equal(remaining[0].variantId,'presencial-4');
  assert.equal(calculatePlan(c,remaining).total,140000);
  assert.throws(()=>calculatePlan(c,[...s,s[0]]),/duplicados/);
});

test('mensual, bimestral, trimestral y semestral multiplican mensualidades sin repetir paquetes',()=>{
  const c=validateCatalog(catalog());const s=addIngredient(c,addIngredient(c,[],'entreno'),'coach');
  for(const [id,months] of [['monthly',1],['bimonthly',2],['quarterly',3],['semiannual',6]]){
    const p=calculatePlan(c,s,null,id);
    assert.equal(p.period.months,months);assert.equal(p.recurringTotal,180000);
    assert.equal(p.periodTotal,180000*months);assert.equal(p.packageTotal,90000);
    assert.equal(p.total,180000*months+90000);assert.equal(p.lines[0].lineTotal,180000*months);
  }
  assert.throws(()=>calculatePlan(c,s,null,'invalid'));
});

test('descuento se aplica una vez al pago inicial del período elegido',()=>{
  const raw=catalog();raw.discounts=[{id:'bono',name:'Bono',kind:'fixed',value:40000}];
  const c=validateCatalog(raw),s=addIngredient(c,addIngredient(c,[],'entreno'),'coach');
  const p=calculatePlan(c,s,'bono','quarterly');
  assert.equal(p.subtotal,630000);assert.equal(p.discountTotal,40000);assert.equal(p.total,590000);
});

test('conserva la llave como texto y permite dejarla vacía sin inventar datos de pago',()=>{
  const raw=catalog();raw.llave='  @HEALTHCODE  ';assert.equal(validateCatalog(raw).llave,'@HEALTHCODE');
  raw.llave='';assert.equal(validateCatalog(raw).llave,'');
  raw.llave='@HEALTH\nCODE';assert.equal(validateCatalog(raw).llave,'@HEALTH CODE');
  delete raw.llave;assert.equal(validateCatalog(raw).llave,'');
  for(const llave of [123,{},'x'.repeat(161)])assert.throws(()=>validateCatalog({...raw,llave}));
});

test('valida selección múltiple y admite dos cápsulas distintas en un predeterminado',()=>{
  const raw=catalog();raw.ingredients[1].multiple='true';assert.throws(()=>validateCatalog(raw));
  raw.ingredients[1].multiple=true;raw.presets=[{id:'full',name:'Full',items:[{id:'entreno'},{id:'coach',variantId:'virtual-4'},{id:'coach',variantId:'presencial-4'}]}];
  const c=validateCatalog(raw);assert.equal(buildPresetSelection(c,'full').length,3);
});

test('tickets por duración solo se activan para el período correspondiente',()=>{
  const raw=catalog();raw.discounts=[{id:'bimestre5',name:'Bimestre 5%',kind:'percent',value:5,periodId:'bimonthly'}];
  const c=validateCatalog(raw),s=addIngredient(c,[],'entreno');
  assert.equal(calculatePlan(c,s,'bimestre5').discount.eligible,false);
  const p=calculatePlan(c,s,'bimestre5','bimonthly');
  assert.equal(p.discountTotal,18000);assert.equal(p.total,342000);
  assert.equal(calculatePlan(c,s,'bimestre5','quarterly').discountTotal,0);
  raw.discounts[0].periodId='invalid';assert.throws(()=>validateCatalog(raw));
});

test('los cinco tickets del catálogo producen los descuentos solicitados',async()=>{
  const c=validateCatalog(JSON.parse(await readFile(new URL('../public/ingredientes.json',import.meta.url),'utf8')));
  const s=addIngredient(c,[],'entrenamiento');
  for(const [ticket,period,total] of [
    ['bimestre5','bimonthly',284810],['trimestre10','quarterly',404730],
    ['semestre15','semiannual',764490],['valoracion-inicial','monthly',119900],['objetivo5','monthly',142405]
  ])assert.equal(calculatePlan(c,s,ticket,period).total,total);
});
