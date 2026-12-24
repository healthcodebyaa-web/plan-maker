import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {validateCatalog,addIngredient,calculatePlan,PAYMENT_INSTRUCTIONS} from '../public/core.mjs';
import {createPlanPDF} from '../public/pdf.mjs';

// package.json declara "type": "module"; el UMD de jsPDF se evalúa como CommonJS para las pruebas.
const umd={exports:{}};
new Function('module','exports','require',await readFile(new URL('../public/vendor/jspdf.umd.min.js',import.meta.url),'utf8'))(umd,umd.exports,createRequire(import.meta.url));
const {jsPDF}=umd.exports;

async function generate(input){
  const previousFetch=globalThis.fetch,previousPDF=globalThis.jspdf,drawn=[];
  globalThis.fetch=async url=>{
    assert.equal(url.protocol,'file:');
    const bytes=await readFile(url);
    return {ok:true,arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)};
  };
  globalThis.jspdf={jsPDF:function(options){
    const doc=new jsPDF(options),draw=doc.text.bind(doc);
    doc.text=(value,x,y,options)=>{drawn.push({value,x,y});return draw(value,x,y,options);};return doc;
  }};
  try{return {doc:await createPlanPDF(input),drawn};}
  finally{globalThis.fetch=previousFetch;globalThis.jspdf=previousPDF;}
}

const catalog=async()=>JSON.parse(await readFile(new URL('../public/ingredientes.json',import.meta.url),'utf8'));

test('PDF personalizado contiene servicios, período, total, llave e instrucciones para reenviar',async()=>{
  const raw=await catalog();raw.llave='@LLAVE-DE-PRUEBA';const c=validateCatalog(raw);
  let selection=addIngredient(c,[],'entrenamiento');
  selection=addIngredient(c,selection,'capsulas','fisiologia');selection=addIngredient(c,selection,'capsulas','mentalidad');
  const {doc,drawn}=await generate({catalog:c,summary:calculatePlan(c,selection,'bimestre5','bimonthly'),customer:'María López'});
  const text=drawn.map(entry=>entry.value).join(' ');
  for(const value of ['María López','Bimestral','fisiología','mentalidad','@LLAVE-DE-PRUEBA','341.810','Bimestre'])assert.ok(text.includes(value),value);
  // Cada valor sale también en dólares cerrados: 2 × US$ 50 + 2 cápsulas de US$ 10 = 120; el 5% (6) baja a 5 y el total queda en 115.
  for(const value of ['IMPORTE · COP / USD','$ 149.900 (US$ 50) / mes','US$ 100','US$ 20','- US$ 5','US$ 115 USD'])assert.ok(text.includes(value),value);
  assert.ok(!/US\$ \d+,\d/.test(text),'sin centavos en dólares');
  assert.ok(text.includes(PAYMENT_INSTRUCTIONS));assert.equal(doc.getNumberOfPages(),1);
  assert.equal(doc.output().slice(0,5),'%PDF-');
  assert.ok(drawn.every(entry=>entry.y>=0&&entry.y<=289));
});

test('reporte extenso pagina notas y datos largos sin texto fuera del A4',async()=>{
  const raw=await catalog();raw.llave='a\n'.repeat(79).trim();
  for(let i=0;i<20;i++)raw.ingredients.push({...raw.ingredients[0],id:`extra-${i}`,name:`Servicio ${i+1} de entrenamiento y hábitos saludables`});
  const c=validateCatalog(raw);let selection=[];
  for(const item of c.ingredients)selection=addIngredient(c,selection,item.id);
  const {doc,drawn}=await generate({catalog:c,summary:calculatePlan(c,selection,null,'semiannual'),customer:'Nombre largo '.repeat(7),notes:'Información adicional del pago. '.repeat(35)});
  assert.ok(doc.getNumberOfPages()>1);assert.ok(drawn.every(entry=>entry.y>=0&&entry.y<=289));
  assert.ok(drawn.some(entry=>entry.value==='Este reporte indica el valor y los datos para pagar. No es un comprobante de pago.'));
});

test('con código de orden, el PDF lo muestra en las instrucciones de pago y en el pie',async()=>{
  const c=validateCatalog(await catalog());
  const selection=addIngredient(c,[],'entrenamiento');
  const {drawn}=await generate({catalog:c,summary:calculatePlan(c,selection),customer:'Ana',reference:'HC-7F3K2Q'});
  const text=drawn.map(entry=>Array.isArray(entry.value)?entry.value.join(' '):entry.value).join(' ');
  assert.ok(text.includes('Menciona el código HC-7F3K2Q'));
  assert.ok(text.includes('Código HC-7F3K2Q'));
});

test('el cupón personalizado sale en el PDF con su porcentaje, en pesos y en dólares',async()=>{
  const c=validateCatalog(await catalog());
  const selection=addIngredient(c,addIngredient(c,[],'entrenamiento'),'nutricion');
  const summary=calculatePlan(c,selection,{percent:12},'quarterly');
  const {doc,drawn}=await generate({catalog:c,summary,customer:'Ana'});
  const text=drawn.map(entry=>Array.isArray(entry.value)?entry.value.join(' '):entry.value).join(' ');
  // En pesos: 989.400 − 12% (118.728) = 870.672. En dólares: 3 × 50 + 3 × 60 = 330; el 12% (39,6) baja a 35 y el total queda en 295.
  for(const value of ['Descuento · Cupón personalizado · 12%','- $ 118.728','- US$ 35','$ 870.672 COP','US$ 295 USD'])assert.ok(text.includes(value),value);
  assert.equal(doc.getNumberOfPages(),1);assert.ok(drawn.every(entry=>entry.y>=0&&entry.y<=289));
});
