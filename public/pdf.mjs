/* Local PDF export. jsPDF is supplied by vendor/jspdf.umd.min.js. */
import {PAYMENT_INSTRUCTIONS,formatUSD,toUSD} from './core.mjs';
const COLORS = {
  navy: '#022530', cyan: '#32b3f2', ink: '#173740', muted: '#647C84',
  line: '#DFE9EB', pale: '#F2F8FA', white: '#FFFFFF',
};
const PAGE = { width: 210, height: 297, margin: 18, bottom: 276 };
let fontPromise;

function asText(value) {
  return String(value ?? '').normalize('NFC').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
}

function rgb(hex) {
  const safe = /^#[\da-f]{6}$/i.test(hex || '') ? hex : COLORS.cyan;
  return [1, 3, 5].map((offset) => parseInt(safe.slice(offset, offset + 2), 16));
}

function bytesToBase64(bytes) {
  let result = '';
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    result += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  }
  return btoa(result);
}

async function loadLocalFonts() {
  // Fetch only packaged files on this app's own origin. No external services.
  if (!fontPromise) {
    fontPromise = Promise.all(['Lato-Regular.ttf', 'Lato-Bold.ttf', 'Montserrat-Bold.ttf'].map(async (name) => {
      const response = await fetch(new URL(`./assets/${name}`, import.meta.url));
      if (!response.ok) throw new Error('No se pudo cargar la tipografía local.');
      return bytesToBase64(new Uint8Array(await response.arrayBuffer()));
    })).catch(() => null);
  }
  return fontPromise;
}

function makeReference(now) {
  const date = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Bogota', year: '2-digit', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const part = (type) => date.find((entry) => entry.type === type)?.value || '';
  const bytes = new Uint8Array(3);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes);
  else bytes.forEach((_, index) => { bytes[index] = Math.floor(Math.random() * 256); });
  const suffix = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('').toUpperCase();
  return `HC-${part('year')}${part('month')}${part('day')}-${suffix}`;
}

async function loadLocalLogo(path) {
  const response=await fetch(new URL(path,import.meta.url));
  if(!response.ok)throw new Error(`No se pudo cargar el logo. Comprueba el archivo ${path}.`);
  return `data:image/png;base64,${bytesToBase64(new Uint8Array(await response.arrayBuffer()))}`;
}

/** A self-contained payment report, ready to forward with no additional context. */
export async function createPlanPDF({catalog={},summary,customer='',notes='',reference:orderReference=null}={}) {
  const JsPDF=globalThis.window?.jspdf?.jsPDF||globalThis.jspdf?.jsPDF;
  if(!JsPDF)throw new Error('No se pudo cargar el generador PDF local. Recarga la página e intenta de nuevo.');
  if(!summary?.lines?.length)throw new Error('Añade servicios a tu bowl antes de generar el PDF.');
  const doc=new JsPDF({orientation:'portrait',unit:'mm',format:'a4',compress:true});
  const [fonts,logo,healthcodeLogo]=await Promise.all([loadLocalFonts(),loadLocalLogo('./logo_breb.png'),loadLocalLogo('./assets/healthcode.png')]);
  let family='helvetica';
  if(fonts){
    doc.addFileToVFS('Lato-Regular.ttf',fonts[0]);doc.addFont('Lato-Regular.ttf','Lato','normal');
    doc.addFileToVFS('Lato-Bold.ttf',fonts[1]);doc.addFont('Lato-Bold.ttf','Lato','bold');family='Lato';
    doc.addFileToVFS('Montserrat-Bold.ttf',fonts[2]);doc.addFont('Montserrat-Bold.ttf','Montserrat','bold');
  }
  const now=new Date(),reference=orderReference?`Código ${asText(orderReference)}`:makeReference(now),brand=asText(catalog.brand?.name||'HEALTHCODE');
  const customerName=asText(customer).trim().replace(/\s+/g,' '),currency=summary.currency||catalog.currency||'COP';
  const money=value=>new Intl.NumberFormat(catalog.locale||'es-CO',{style:'currency',currency,maximumFractionDigits:0}).format(Number(value)||0).replace(/\u00a0/g,' ');
  // Cada valor sale también en dólares cerrados. Los calcula calculatePlan (líneas y summary.usd); la tasa no se imprime.
  const usd=value=>formatUSD({locale:catalog.locale||'es-CO'},Number(value)||0).replace(/\u00a0/g,' ');
  const dollars=summary.usd||{};
  const dateLabel=new Intl.DateTimeFormat('es-CO',{timeZone:'America/Bogota',day:'numeric',month:'long',year:'numeric'}).format(now);
  const period=summary.period||{label:'Mensual',months:1};
  const monthLabel=`${period.months} ${period.months===1?'mes':'meses'}`;
  const width=PAGE.width-PAGE.margin*2,left=PAGE.margin,right=PAGE.width-PAGE.margin;
  let y=0;
  doc.setProperties({title:`Reporte de pago${customerName?' - '+customerName:''} - ${brand}`,subject:'Servicios seleccionados y datos para realizar el pago',author:brand,creator:brand});
  function font(size=10,weight='normal',color=COLORS.ink){doc.setFont(family,weight);doc.setFontSize(size);doc.setTextColor(...rgb(color));}
  function text(value,x,baseline,{size=10,weight='normal',color=COLORS.ink,align='left',heading=false}={}){font(size,weight,color);if(heading&&fonts)doc.setFont('Montserrat','bold');doc.text(asText(value),x,baseline,{align});}
  function lines(value,maxWidth,size=10,weight='normal'){font(size,weight);return doc.splitTextToSize(asText(value),maxWidth);}
  function header(compact=false){
    const height=compact?29:42,logoSize=compact?16:22,wordSize=compact?21:28;
    doc.setFillColor(...rgb(COLORS.navy));doc.rect(0,0,210,height,'F');
    font(wordSize,'bold');if(fonts)doc.setFont('Montserrat','bold');
    const healthWidth=doc.getTextWidth('HEALTH'),codeWidth=doc.getTextWidth('CODE');
    const groupWidth=logoSize+5+healthWidth+codeWidth,start=(210-groupWidth)/2,top=compact?4:7;
    doc.saveGraphicsState();doc.rect(start,top,logoSize,logoSize,null).clip().discardPath();
    doc.addImage(healthcodeLogo,'PNG',start-logoSize*.5256,top-logoSize*.4444,logoSize*2.0513,logoSize*2.0513,'healthcode-mark','FAST');doc.restoreGraphicsState();
    const baseline=top+logoSize*.72,wordX=start+logoSize+5;
    text('HEALTH',wordX,baseline,{size:wordSize,weight:'bold',color:COLORS.white,heading:true});
    text('CODE',wordX+healthWidth,baseline,{size:wordSize,weight:'bold',color:COLORS.cyan,heading:true});
    if(!compact)text('CONÓCETE. EMPIEZA A CUIDARTE.',105,35,{size:7,color:'#83B7C5',align:'center'});
    doc.setDrawColor(31,75,87);doc.line(0,height,210,height);y=height+10;
  }
  function newPage(){doc.addPage();header(true);text('Reporte de pago · Continuación',left,y,{size:12,weight:'bold'});y+=12;}
  function ensure(height){if(y+height>PAGE.bottom)newPage();}
  function paragraph(value,{size=9,color=COLORS.muted,after=3,lineHeight=4.4}={}){
    if(!asText(value).trim())return;
    for(const line of lines(value,width,size)){ensure(lineHeight+1);text(line,left,y,{size,color});y+=lineHeight;}y+=after;
  }
  function tableHeader(){
    doc.setFillColor(...rgb(COLORS.pale));doc.roundedRect(left,y,width,9,1.5,1.5,'F');
    text('SERVICIO / MODALIDAD',left+4,y+6,{size:7.5,weight:'bold',color:COLORS.muted});
    text(`IMPORTE · ${currency} / USD`,right-4,y+6,{size:7.5,weight:'bold',color:COLORS.muted,align:'right'});y+=13;
  }
  header();
  text('Reporte de pago',left,y+3,{size:24,weight:'bold',color:COLORS.navy,heading:true});y+=11;
  text('Tu plan personalizado, listo para empezar.',left,y,{size:10,color:COLORS.muted});y+=10;
  text('PREPARADO PARA',left,y,{size:7.5,weight:'bold',color:COLORS.muted});y+=6;
  for(const line of lines(customerName||'Tu plan personalizado',width,14,'bold')){text(line,left,y,{size:14,weight:'bold'});y+=6;}
  y+=2;
  text(dateLabel,left,y,{size:8.5,color:COLORS.muted});
  text(`${period.label} · ${monthLabel}`,right,y,{size:9,weight:'bold',align:'right'});y+=8;
  tableHeader();
  summary.lines.forEach(item=>{
    const nameLines=lines(item.name,width-57,10,'bold');
    const detail=[item.variantName,item.billing==='monthly'?`${monthLabel} x ${money(item.price)} (${usd(item.usdPrice??toUSD(item.price))}) / mes`:'Pago único'].filter(Boolean).join(' · ');
    const detailLines=lines(detail,width-57,8.5);
    const height=nameLines.length*4.8+detailLines.length*4.2+6;
    if(y+height>PAGE.bottom){newPage();tableHeader();}
    nameLines.forEach((line,index)=>text(line,left+4,y+index*4.8,{size:10,weight:'bold'}));
    const amount=item.lineTotal??item.price*(item.billing==='monthly'?period.months:1);
    let amountSize=10;while(lines(money(amount),47,amountSize,'bold').length>1&&amountSize>7)amountSize-=.5;
    text(money(amount),right-4,y,{size:amountSize,weight:'bold',align:'right'});
    text(usd(item.usdLineTotal??toUSD(amount)),right-4,y+4.8,{size:8.5,color:COLORS.muted,align:'right'});
    const detailY=y+nameLines.length*4.8;
    detailLines.forEach((line,index)=>text(line,left+4,detailY+index*4.2,{size:8.5,color:COLORS.muted}));
    y+=height;doc.setDrawColor(...rgb(COLORS.line));doc.line(left,y-4,right,y-4);
  });
  y+=1;
  const discountTotal=Number(summary.discountTotal)||0;
  const discountLines=discountTotal?lines(`Descuento · ${summary.discount?.name||'Ticket'}`,105,8.5):[];
  const totalsHeight=44+(discountTotal?Math.max(7,discountLines.length*4.2):0);
  ensure(totalsHeight+5);
  doc.setFillColor(...rgb(COLORS.navy));doc.roundedRect(left,y,width,totalsHeight,3,3,'F');
  // Dos columnas alineadas a la derecha: pesos y dólares.
  const copX=right-40,usdX=right-7;
  const amounts=(value,valueUSD,baseline,color,sign='')=>{
    text(sign+money(value),copX,baseline,{size:9,color,align:'right'});
    text(sign+usd(valueUSD),usdX,baseline,{size:9,color,align:'right'});
  };
  text(`Servicios recurrentes · ${monthLabel}`,left+7,y+8,{size:8.5,color:'#BCD9E3'});
  amounts(summary.periodTotal??summary.recurringTotal*period.months,dollars.periodTotal,y+8,COLORS.white);
  text('Paquetes · pago único',left+7,y+15,{size:8.5,color:'#BCD9E3'});
  amounts(summary.packageTotal,dollars.packageTotal,y+15,COLORS.white);
  if(discountTotal){
    discountLines.forEach((line,index)=>text(line,left+7,y+22+index*4.2,{size:8.5,color:'#9FE9CF'}));
    amounts(discountTotal,dollars.discountTotal,y+22,'#9FE9CF','- ');
  }
  doc.setDrawColor(61,94,105);doc.line(left+7,y+totalsHeight-23,right-7,y+totalsHeight-23);
  text('TOTAL A PAGAR',left+7,y+totalsHeight-13.5,{size:9,weight:'bold',color:'#A6E2F6'});
  const totalValue=`${money(summary.total)} ${currency}`;
  let totalSize=19;while(lines(totalValue,100,totalSize,'bold').length>1&&totalSize>9)totalSize-=.5;
  text(totalValue,right-7,y+totalsHeight-12.5,{size:totalSize,weight:'bold',color:COLORS.white,align:'right'});
  text(`${usd(dollars.total)} USD`,right-7,y+totalsHeight-5,{size:12,weight:'bold',color:'#A6E2F6',align:'right'});
  y+=totalsHeight+6;

  const keyLines=lines(asText(catalog.llave).trim().replace(/\s+/g,' ')||'Solicita la llave de pago a tu coach.',width-64,11,'bold');
  const instructionLines=lines(orderReference?`${PAYMENT_INSTRUCTIONS} Menciona el código ${asText(orderReference)}.`:PAYMENT_INSTRUCTIONS,width-14,9);
  const topHeight=Math.max(26,14+keyLines.length*5);
  const paymentHeight=topHeight+instructionLines.length*4.5+8;
  ensure(paymentHeight+3);
  const paymentY=y;
  doc.setFillColor(245,243,250);doc.roundedRect(left,paymentY,width,paymentHeight,3,3,'F');
  // A centered viewport presents the supplied portrait logo without stretching it.
  const logoX=left+7,logoY=paymentY+6,logoWidth=39,logoHeight=19;
  const props=doc.getImageProperties(logo),imageHeight=logoWidth*props.height/props.width;
  doc.saveGraphicsState();doc.rect(logoX,logoY,logoWidth,logoHeight,null).clip().discardPath();
  doc.addImage(logo,'PNG',logoX,logoY+(logoHeight-imageHeight)/2,logoWidth,imageHeight,undefined,'FAST');doc.restoreGraphicsState();
  text('PAGA CON TU LLAVE BRE-B',left+53,paymentY+10,{size:7.5,weight:'bold',color:'#67557F'});
  keyLines.forEach((line,index)=>text(line,left+53,paymentY+17+index*5,{size:11,weight:'bold',color:COLORS.navy}));
  instructionLines.forEach((line,index)=>text(line,left+7,paymentY+topHeight+4+index*4.5,{size:9,color:'#4E4761'}));
  y=paymentY+paymentHeight+6;
  paragraph(`Período ${period.label.toLowerCase()}: ${monthLabel} de servicios. Los paquetes se incluyen una sola vez.${discountTotal?' El descuento se aplica una sola vez a este pago inicial.':''}`,{size:8,after:3,lineHeight:4});
  if(summary.discount?.eligible===false)paragraph(`Ticket ${summary.discount.name}: sin aplicar. No se cumplen las condiciones de duración o compra mínima.`,{size:8});
  if(asText(notes).trim()){
    ensure(14);text('INFORMACIÓN ADICIONAL',left,y,{size:8,weight:'bold',color:COLORS.navy});y+=6;
    paragraph(asText(notes).trim(),{size:9,color:COLORS.ink});
  }
  if(catalog.pricingNotice)paragraph(catalog.pricingNotice,{size:8});
  paragraph('Este reporte indica el valor y los datos para pagar. No es un comprobante de pago.',{size:8,lineHeight:4,after:0});
  const pages=doc.getNumberOfPages();
  for(let page=1;page<=pages;page++){
    doc.setPage(page);doc.setDrawColor(...rgb(COLORS.line));doc.line(left,283,right,283);
    text(reference,left,289,{size:7,color:COLORS.muted});
    text(`${page} / ${pages}`,right,289,{size:7,color:COLORS.muted,align:'right'});
  }
  return doc;
}
