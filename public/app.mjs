import {validateCatalog,addIngredient,removeIngredient,calculatePlan,formatMoney,formatUSD,toUSD,customDiscount,buildPresetSelection,PAYMENT_PERIODS,PAYMENT_INSTRUCTIONS,selectionKey} from './core.mjs';
import {createBowlScene} from './bowl-scene.mjs';
import {createPlanPDF} from './pdf.mjs';
import {applyMenu,menuItem} from './menu.mjs';

const $ = id => document.getElementById(id);
const paths = {
  dumbbell:'M6 8v8M3 9v6M18 8v8M21 9v6M6 12h12M9 8v8M15 8v8',
  leaf:'M19 4C9 3 3 7 5 14c2 7 13 5 14-10ZM5 20 16 8M10 15l-1-5M13 12l5 1',
  heart:'M20 5c-3-3-6-1-8 1-2-2-5-4-8-1-5 5 3 12 8 16 5-4 13-11 8-16ZM3 12h5l2-4 3 8 2-4h6',
  headset:'M4 14v-3a8 8 0 0 1 16 0v3M4 12H2v7h4v-7ZM20 12h2v7h-4v-7ZM19 20c-1 2-3 2-6 2',
  coach:'M12 10a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM5 21v-3a7 7 0 0 1 14 0v3M2 16v5M22 16v5M2 18h5M17 18h5',
  moon:'M20 15A9 9 0 0 1 9 4 9 9 0 1 0 20 15ZM17 3v4M15 5h4',
  chart:'M4 3v18h17M8 15l4-5 4 3 5-7',
  ticket:'M3 5h18v5a2 2 0 0 0 0 4v5H3v-5a2 2 0 0 0 0-4ZM8 5v3M8 11v2M8 16v3M12 9l5 6M13 9h.01M16 15h.01',
  calendar:'M4 6h16v15H4ZM4 10h16M8 3v5M16 3v5M8 14h3M13 14h3M8 17h3',
  clipboard:'M8 5H6v16h12V5h-2M9 3h6v4H9ZM9 13l2 2 4-4',
  sparkles:'m12 2 2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5ZM20 2v4M18 4h4'
};
function el(tag, className, text) { const node=document.createElement(tag); if(className)node.className=className;if(text!==undefined)node.textContent=text;return node; }
function icon(name) { const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor');svg.setAttribute('stroke-width','1.6');svg.setAttribute('stroke-linecap','round');svg.setAttribute('stroke-linejoin','round');svg.setAttribute('aria-hidden','true');const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d',paths[name]||paths.sparkles);svg.append(path);return svg; }
function visual(item) { const node=el('div','ingredient-visual');node.append(icon(item.icon));return node; }
const billingLabel = billing => billing==='monthly'?'al mes':'por paquete';
let catalog,rawCatalog,menu,seller='',lastSent=null,pendingSend=null,coachChoices=new Map(),selection=[],history=[],category='base',scene,toastTimer,drag=null,discount=null,customDraft='',periodId='monthly';
let suppressClickUntil=0;
document.addEventListener('click',event=>{if(performance.now()<suppressClickUntil){event.preventDefault();event.stopImmediatePropagation();}},true);
function money(amount) {return formatMoney(catalog,amount);}
/* Los dólares nunca se convierten aquí valor por valor: el precio de cada servicio sale de toUSD (múltiplos de 5, hacia arriba) y los totales, de plan.usd. */
function usd(dollars) {return formatUSD(catalog,dollars);}
/* Dentro de una frase: «$ 149.900 (US$ 50)». */
function both(amount,dollars) {return `${money(amount)} (${usd(dollars)})`;}
/* Valor destacado: pesos y dólares en dos <span>; cada contexto decide en CSS si van en línea o apilados. */
function pair(amount,dollars,sign='') {const node=el('span','money');node.append(el('span','cop',sign+money(amount)),el('span','usd',usd(dollars)));return node;}
function toast(message) {clearTimeout(toastTimer);$('toast').textContent=message;$('toast').classList.add('visible');toastTimer=setTimeout(()=>$('toast').classList.remove('visible'),2600);}
function currentPlan(){return calculatePlan(catalog,selection,discount,periodId);}
function change(next,message,nextDiscount=discount,nextPeriod=periodId){history.push({selection:selection.map(x=>({...x})),discount,periodId});if(history.length>50)history.shift();selection=next;discount=nextDiscount;periodId=nextPeriod;render();if(message)toast(message);}
function add(id,variantId){try{const old=selection.find(x=>x.id===id);const item=catalog.ingredients.find(x=>x.id===id);if(old&&variantId===undefined){openIngredient(id);return;}change(addIngredient(catalog,selection,id,variantId),old?'Tu selección se actualizó.':`${item.name} ya está en tu bowl.`);}catch(error){toast(error.message);}}
function remove(id,variantId){const item=catalog.ingredients.find(x=>x.id===id);change(removeIngredient(selection,id,variantId),`${item?.name||'El ingrediente'} se retiró del bowl.`);}

const CATEGORIES=[
  {id:'base',tab:'tab-bases',count:'base-available',go:'Volver a las bases',description:'Todo gran plan empieza con una buena base. Puedes combinar varias.'},
  {id:'topping',tab:'tab-toppings',count:'topping-available',go:'Explorar acompañamientos',description:'Dale tu toque con el apoyo y las sesiones que necesitas.'},
  {id:'valuation',tab:'tab-valuations',count:'valuation-available',go:'Ver la valoración',description:'El primer paso: conocer tu punto de partida. Puedes llevarla sola o junto a tu plan.'}
];
function available(type){return catalog.ingredients.filter(x=>x.enabled&&x.type===type);}
/* Las bases y los acompañamientos siempre tienen pestaña; la valoración, solo si Gestión la publica. */
function visibleCategories(){return CATEGORIES.filter(entry=>entry.id!=='valuation'||available(entry.id).length);}
function renderCatalog(){
  const tabs=visibleCategories();if(!tabs.some(entry=>entry.id===category))category='base';
  const index=tabs.findIndex(entry=>entry.id===category),current=tabs[index],next=tabs[(index+1)%tabs.length];
  CATEGORIES.forEach(entry=>{const tab=$(entry.tab);tab.hidden=!tabs.includes(entry);tab.setAttribute('aria-pressed',String(entry.id===category));$(entry.count).textContent=available(entry.id).length;});
  $('catalog-description').textContent=current.description;
  document.querySelector('.catalog-tabs').classList.toggle('three',tabs.length>2);
  const forward=tabs.indexOf(next)>index;$('next-category').replaceChildren(document.createTextNode(next.go),el('span','',forward?'→':'←'));$('next-category').dataset.next=next.id;
  const items=available(category);const fragment=document.createDocumentFragment();
  items.forEach(item=>{
    const selected=selection.some(x=>x.id===item.id);const card=el('article',`ingredient-card${selected?' selected':''}`);card.dataset.id=item.id;card.style.setProperty('--ingredient-color',item.color);card.append(visual(item));
    const body=el('div','ingredient-body');body.append(el('h3','',item.name),el('p','',item.description));
    const startingOption=item.options?.reduce((lowest,option)=>option.price<lowest.price?option:lowest);const footer=el('div','card-footer');const amount=startingOption?.price??item.price;const price=el('span','card-price',money(amount));price.append(el('span','usd',usd(toUSD(amount))),el('small','',`${item.options?'desde · ':''}${billingLabel(startingOption?.billing||item.billing)}`));
    const button=el('button',`add-button${selected?' is-selected':''}`,item.multiple?(selected?'Editar cápsulas':'+ Elegir cápsulas'):(selected?'✓ Añadido':'+ Añadir'));button.type='button';button.dataset.focusKey=`add:${item.id}`;button.setAttribute('aria-label',selected?`Editar ${item.name}`:`Añadir ${item.name}`);button.addEventListener('click',()=>selected||item.multiple?openIngredient(item.id):add(item.id));footer.append(price,button);body.append(footer);card.append(body);
    const details=el('button','details-button');details.type='button';details.dataset.focusKey=`detail:${item.id}`;details.title=`Ver qué incluye ${item.name}`;details.setAttribute('aria-label',`Ver detalle de ${item.name}`);details.addEventListener('click',()=>openIngredient(item.id));card.append(details);
    if(selected)card.append(el('span','selected-check','✓'));
    card.addEventListener('pointerdown',event=>startDrag(event,item,card));card.addEventListener('dragstart',event=>event.preventDefault());
    card.addEventListener('click',event=>{if(performance.now()<suppressClickUntil){event.preventDefault();event.stopImmediatePropagation();}},true);
    fragment.append(card);
  });
  if(!items.length)fragment.append(el('p','empty-category','Aún no hay ingredientes en esta categoría. Puedes añadirlos en el catálogo.'));
  $('ingredient-list').replaceChildren(fragment);updateMoreHint();
}
/* La lista tiene su propio scroll: si quedan tarjetas debajo, se avisa en vez de dejarlas escondidas. */
function updateMoreHint(){
  const list=$('ingredient-list'),limit=list.getBoundingClientRect().bottom+8;
  const below=[...list.querySelectorAll('.ingredient-card')].filter(card=>card.getBoundingClientRect().bottom>limit).length;
  $('more-ingredients').hidden=!below||list.scrollHeight<=list.clientHeight+8;
  $('more-ingredients-label').textContent=below===1?'Hay 1 ingrediente más abajo':`Hay ${below} ingredientes más abajo`;
}
function optionSelect(line){const select=el('select','variant-select');select.setAttribute('aria-label',`Opciones de ${line.name}`);select.dataset.variant=line.id;line.options.forEach(option=>{const node=el('option','',`${option.name} · ${money(option.price)} · ${usd(toUSD(option.price))}`);node.value=option.id;node.selected=option.id===line.variantId;select.append(node);});select.addEventListener('change',()=>{const id=line.id;add(id,select.value);document.querySelector(`[data-variant="${id}"]`)?.focus();});return select;}
function render(){
  const focusKey=document.activeElement?.dataset?.focusKey;const plan=currentPlan();renderCatalog();renderPresets();renderTickets(plan);scene.setItems(plan.lines.map(line=>({...line,id:selectionKey(line)})));renderPeriods(plan);
  $('empty-bowl-label').hidden=plan.lines.length>0;$('bowl-caption').hidden=plan.lines.length===0;updatePersonalization();
  $('composition-count').textContent=plan.lines.length?`${plan.baseCount} ${plan.baseCount===1?'base':'bases'} · ${plan.toppingCount} ${plan.toppingCount===1?'acompañamiento':'acompañamientos'}${plan.valuationCount?` · ${plan.valuationCount} ${plan.valuationCount===1?'valoración':'valoraciones'}`:''}`:'Tu bowl aún está vacío';
  const needsTopping=plan.baseCount>0&&!plan.toppingCount;
  $('step-bases').classList.toggle('active',!plan.canFinalize);$('step-toppings').classList.toggle('active',needsTopping);$('step-plan').classList.toggle('active',plan.canFinalize&&!needsTopping);
  const chips=document.createDocumentFragment(),lines=document.createDocumentFragment();
  plan.lines.forEach(line=>{
    const chip=el('button','bowl-chip');chip.type='button';chip.dataset.focusKey=`chip:${selectionKey(line)}`;chip.style.setProperty('--ingredient-color',line.color);chip.append(el('span','tiny-dot'),document.createTextNode(line.multiple?line.variantName||line.name:line.name),el('span','','↗'));chip.setAttribute('aria-label',`Editar ${line.name} dentro del bowl`);chip.addEventListener('click',()=>openIngredient(line.id));chips.append(chip);
    const row=el('div','summary-line');row.style.setProperty('--ingredient-color',line.color);row.append(icon(line.icon));const body=el('div','summary-body');const linePrice=el('p','summary-price');linePrice.append(pair(line.price,line.usdPrice),document.createTextNode(' · '),el('span','billing',billingLabel(line.billing)));body.append(el('p','summary-name',line.multiple?line.variantName||line.name:line.name),linePrice);if(line.options&&!line.multiple)body.append(optionSelect(line));const button=el('button','remove-button','×');button.type='button';button.dataset.focusKey=`remove:${selectionKey(line)}`;button.setAttribute('aria-label',`Quitar ${line.variantName||line.name}`);button.addEventListener('click',()=>remove(line.id,line.variantId));row.append(body,button);lines.append(row);
  });
  $('bowl-chips').replaceChildren(chips);$('summary-lines').replaceChildren(lines);$('summary-empty').hidden=plan.lines.length>0;
  $('price-breakdown').hidden=plan.lines.length===0;$('monthly-total').replaceChildren(pair(plan.periodTotal,plan.usd.periodTotal));$('discount-breakdown').hidden=!plan.discountTotal;$('discount-total').replaceChildren(pair(plan.discountTotal,plan.usd.discountTotal,'− '));$('package-total').replaceChildren(pair(plan.packageTotal,plan.usd.packageTotal));$('total-price').textContent=money(plan.total);$('total-usd').textContent=usd(plan.usd.total);$('mobile-total').textContent=money(plan.total);$('mobile-total-usd').textContent=usd(plan.usd.total);$('currency-label').textContent=catalog.currency;
  $('pricing-notice').textContent=catalog.pricingNotice;$('pricing-notice').hidden=!catalog.pricingNotice;
  $('checkout').disabled=!plan.canFinalize;$('clear-plan').disabled=!selection.length;$('undo').disabled=!history.length;$('base-required').hidden=plan.canFinalize;$('base-required').textContent=available('valuation').length?'Elige al menos una base o una valoración para continuar.':'Elige al menos una base para continuar.';
  if(focusKey){const replacement=document.querySelector(`[data-focus-key="${focusKey}"]`)||(focusKey.startsWith('remove:')?document.querySelector('.remove-button')||$('tab-bases'):null);replacement?.focus({preventScroll:true});}
}
function setCategory(value){category=value;renderCatalog();}

function renderPresets(){
  const presets=catalog.presets.filter(preset=>preset.enabled&&preset.available);$('presets-section').hidden=!presets.length;
  const selectedSignature=JSON.stringify([...selection].sort((a,b)=>a.id.localeCompare(b.id)));
  const fragment=document.createDocumentFragment();
  presets.forEach(preset=>{
    const items=buildPresetSelection(catalog,preset.id);const active=JSON.stringify([...items].sort((a,b)=>a.id.localeCompare(b.id)))===selectedSignature;
    const button=el('button',`preset-card${active?' active':''}`);button.type='button';button.dataset.focusKey=`preset:${preset.id}`;button.setAttribute('aria-label',`Elegir bowl ${preset.name}`);button.setAttribute('aria-pressed',String(active));
    const miniature=el('span','mini-bowl');miniature.setAttribute('aria-hidden','true');
    const body=el('span'),title=el('strong','preset-name');
    const brandParts=preset.name.match(/^(.*?\bHC)(.+)$/);
    if(brandParts)title.append(document.createTextNode(brandParts[1]),el('span','cyan',brandParts[2]));
    else title.textContent=preset.name;
    body.append(title,el('small','',preset.description));button.append(miniature,body,el('span','preset-arrow',active?'✓':'↗'));
    button.addEventListener('click',()=>change(buildPresetSelection(catalog,preset.id),`Bowl ${preset.name} listo. Dale tu toque personal.`));fragment.append(button);
  });$('presets-list').replaceChildren(fragment);
}
const isCustom=value=>value!==null&&typeof value==='object';
/* «Ticket Trimestre · 10%» o «Cupón personalizado · 12%»: el cupón ya trae su nombre completo. */
function discountTitle(applied){return applied.custom?applied.name:`Ticket ${applied.name}`;}
function applyDiscount(id){const ticket=catalog.discounts.find(ticket=>ticket.id===id&&ticket.enabled);if(!ticket)return;change(selection,`Ticket ${ticket.name} añadido al resumen.`,id);}
/* El cupón personalizado no sale del menú: quien arma el bowl escribe el porcentaje. */
function applyCustomDiscount(){
  const percent=Number(customDraft.trim());
  let ticket;try{if(!customDraft.trim())throw new Error();ticket=customDiscount(percent);}catch{toast('Escribe un porcentaje entero entre 1 y 100 para el cupón.');document.getElementById('custom-percent')?.focus();return;}
  if(isCustom(discount)&&discount.percent===percent)return;
  change(selection,`${ticket.name} añadido al resumen.`,{percent});
}
function discountPendingMessage(applied){
  if(applied.periodEligible===false)return `Elige la duración ${PAYMENT_PERIODS.find(period=>period.id===applied.periodId).label.toLowerCase()} para usar este ticket.`;
  return applied.minSubtotal?`Se activa desde ${both(applied.minSubtotal,toUSD(applied.minSubtotal))}.`:'Se activará al añadir ingredientes.';
}
function customTicketCard(){
  const selected=isCustom(discount);if(selected)customDraft=String(discount.percent);
  const card=el('article',`discount-ticket custom-ticket${selected?' selected':''}`);card.dataset.ticket='personalizado';card.style.setProperty('--ingredient-color','#8de5ce');
  const value=el('label','ticket-value ticket-percent'),input=el('input');
  input.id='custom-percent';input.type='number';input.min='1';input.max='100';input.step='1';input.inputMode='numeric';input.placeholder='0';input.value=customDraft;input.dataset.focusKey='ticket:custom-percent';input.setAttribute('aria-label','Porcentaje del cupón personalizado');
  value.append(document.createTextNode('−'),input,document.createTextNode('%'));
  const body=el('div');body.append(el('span','ticket-name','Cupón personalizado'),el('span','ticket-condition','Tú defines el %. Vale con cualquier duración.'));
  const button=el('button','add-button ticket-apply',selected?'✓ Listo':'Aplicar');button.type='button';button.dataset.focusKey='ticket:custom';button.setAttribute('aria-label','Aplicar cupón personalizado');
  const pending=()=>!selected||customDraft.trim()!==String(discount.percent);
  input.addEventListener('input',()=>{customDraft=input.value;button.textContent=pending()?(selected?'Actualizar':'Aplicar'):'✓ Listo';});
  input.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();customDraft=input.value;applyCustomDiscount();}});
  button.addEventListener('click',()=>{if(pending())applyCustomDiscount();});
  card.append(value,body,button);
  card.addEventListener('pointerdown',event=>startDrag(event,{id:'personalizado',name:'Cupón personalizado',type:'discount',custom:true,color:'#8de5ce',icon:'ticket'},card));card.addEventListener('dragstart',event=>event.preventDefault());
  return card;
}
function renderTickets(plan){
  /* Siempre hay al menos un ticket: el cupón personalizado. */
  const tickets=catalog.discounts.filter(ticket=>ticket.enabled);$('discount-tray').hidden=false;$('discount-dropzone').hidden=false;
  const fragment=document.createDocumentFragment();tickets.forEach(ticket=>{
    const selected=discount===ticket.id;const card=el('article',`discount-ticket${selected?' selected':''}`);card.dataset.ticket=ticket.id;card.style.setProperty('--ingredient-color','#8de5ce');
    const value=el('span','ticket-value',ticket.kind==='percent'?`−${ticket.value}%`:`−${new Intl.NumberFormat(catalog.locale,{style:'currency',currency:catalog.currency,notation:'compact',maximumFractionDigits:0}).format(ticket.value)}`);value.title=ticket.kind==='percent'?`${ticket.value}% de descuento`:`${both(ticket.value,toUSD(ticket.value,{discount:true}))} de descuento`;if(ticket.kind==='fixed')value.append(el('span','usd',`−${usd(toUSD(ticket.value,{discount:true}))}`));const body=el('div');body.append(el('span','ticket-name',ticket.name),el('span','ticket-condition',ticket.periodId?`Solo ${PAYMENT_PERIODS.find(period=>period.id===ticket.periodId).label.toLowerCase()}`:ticket.minSubtotal?`Desde ${both(ticket.minSubtotal,toUSD(ticket.minSubtotal))}`:'En el pago inicial'));
    const button=el('button','add-button ticket-apply',selected?'✓ Listo':'Aplicar');button.type='button';button.dataset.focusKey=`ticket:${ticket.id}`;button.setAttribute('aria-label',`Aplicar ticket ${ticket.name}`);button.addEventListener('click',()=>{if(!selected)applyDiscount(ticket.id);});card.append(value,body,button);
    card.addEventListener('pointerdown',event=>startDrag(event,{...ticket,type:'discount',color:'#8de5ce',icon:'ticket'},card));card.addEventListener('dragstart',event=>event.preventDefault());fragment.append(card);
  });fragment.append(customTicketCard());$('discount-tickets').replaceChildren(fragment);
  const dropzone=$('discount-dropzone');dropzone.querySelector('.ticket-symbol').replaceChildren(icon('ticket'));dropzone.classList.toggle('applied',Boolean(plan.discount?.eligible));dropzone.classList.toggle('pending',Boolean(plan.discount&&!plan.discount.eligible));$('remove-discount').hidden=!plan.discount;
  if(plan.discount){$('discount-label').textContent=plan.discount.name;$('discount-detail').textContent=plan.discount.eligible?`Ahorras ${both(plan.discountTotal,plan.usd.discountTotal)} en el pago inicial.`:discountPendingMessage(plan.discount);}
  else{$('discount-label').textContent='Un ticket para tu bowl';$('discount-detail').textContent='Arrástralo aquí y dale un impulso a tu plan.';}
}
$('remove-discount').addEventListener('click',()=>change(selection,isCustom(discount)?'Cupón retirado del resumen.':'Ticket retirado del resumen.',null));

function startDrag(event,item,card){
  if(event.button!==0||event.target.closest('.add-button,.ticket-percent')||drag)return;
  drag={id:item.id,item,card,pointerId:event.pointerId,startX:event.clientX,startY:event.clientY,x:event.clientX,y:event.clientY,active:false,touch:event.pointerType==='touch'};
}
function isInBowl(x,y){const rect=$(drag?.item.type==='discount'?'discount-dropzone':'bowl-dropzone').getBoundingClientRect();return x>=rect.left&&x<=rect.right&&y>=rect.top&&y<=rect.bottom;}
function endDrag(event){
  if(!drag||event.pointerId!==drag.pointerId)return;const current=drag;
  if(current.active){const inside=isInBowl(event.clientX,event.clientY);suppressClickUntil=performance.now()+300;finishDrag();if(inside){if(current.item.custom)applyCustomDiscount();else if(current.item.type==='discount')applyDiscount(current.id);else add(current.id);}}
  else finishDrag();
}
function finishDrag(){if(!drag)return;try{if(drag.card.hasPointerCapture(drag.pointerId))drag.card.releasePointerCapture(drag.pointerId);}catch{}drag=null;$('drag-ghost').hidden=true;document.body.classList.remove('dragging');$('bowl-dropzone').classList.remove('drag-over');$('discount-dropzone').classList.remove('drag-over');scene?.setDropActive(false);}
document.addEventListener('pointermove',event=>{
  if(!drag||event.pointerId!==drag.pointerId)return;const dx=event.clientX-drag.startX,dy=event.clientY-drag.startY;
  if(!drag.active){if(drag.touch&&Math.abs(dy)>10){finishDrag();return;}if(Math.hypot(dx,dy)<8)return;drag.active=true;try{drag.card.setPointerCapture(event.pointerId);}catch{}const ghost=$('drag-ghost');ghost.replaceChildren(icon(drag.item.icon),document.createTextNode(drag.item.name));ghost.style.setProperty('--ingredient-color',drag.item.color);ghost.hidden=false;document.body.classList.add('dragging');}
  event.preventDefault();$('drag-ghost').style.left=`${event.clientX+16}px`;$('drag-ghost').style.top=`${event.clientY-24}px`;const inside=isInBowl(event.clientX,event.clientY);const isTicket=drag.item.type==='discount';$('bowl-dropzone').classList.toggle('drag-over',inside&&!isTicket);$('discount-dropzone').classList.toggle('drag-over',inside&&isTicket);scene.setDropActive(inside&&!isTicket);
},{passive:false});
document.addEventListener('pointerup',endDrag);document.addEventListener('pointercancel',finishDrag);window.addEventListener('blur',finishDrag);document.addEventListener('keydown',event=>{if(event.key==='Escape')finishDrag();});

function openIngredient(id){
  const item=catalog.ingredients.find(x=>x.id===id&&x.enabled);if(!item)return;
  const selected=selection.find(x=>x.id===id);const detail=$('ingredient-detail');detail.replaceChildren();detail.style.setProperty('--ingredient-color',item.color);
  const hero=el('div','detail-hero'),title=el('h2','',item.name);title.id='ingredient-dialog-title';hero.append(visual(item),title);detail.append(hero,el('p','detail-description',item.description));
  const list=el('ul','detail-includes');item.details.forEach(text=>list.append(el('li','',text)));detail.append(list);
  if(item.multiple&&item.options){
    const fieldset=el('fieldset','capsule-options');fieldset.append(el('legend','','Elige una o varias cápsulas'));
    const checked=new Set(selection.filter(entry=>entry.id===id).map(entry=>entry.variantId));
    const price=el('div','detail-price');
    const updatePrice=()=>{const chosen=item.options.filter(option=>checked.has(option.id));price.replaceChildren(pair(chosen.reduce((sum,option)=>sum+option.price,0),chosen.reduce((sum,option)=>sum+toUSD(option.price),0)),el('span','detail-price-note','por las cápsulas elegidas'));};
    item.options.forEach(option=>{
      const label=el('label','capsule-option'),input=el('input');input.type='checkbox';input.value=option.id;input.checked=checked.has(option.id);
      input.addEventListener('change',()=>{if(input.checked)checked.add(option.id);else checked.delete(option.id);updatePrice();});
      const optionPrice=el('strong');optionPrice.append(pair(option.price,toUSD(option.price)));label.append(input,el('span','',option.name),optionPrice);fieldset.append(label);
    });
    const action=el('button','primary-button','Guardar cápsulas');action.type='button';
    action.addEventListener('click',()=>{
      let next=removeIngredient(selection,id);
      item.options.filter(option=>checked.has(option.id)).forEach(option=>{next=addIngredient(catalog,next,id,option.id);});
      change(next,'Tus cápsulas se actualizaron.');$('ingredient-dialog').close();
    });
    updatePrice();detail.append(fieldset,price,action);
  }else{
    let chosen=item.options?.find(option=>option.id===selected?.variantId)||item.options?.[0];
    const price=el('div','detail-price');const updatePrice=()=>{const amount=chosen?.price??item.price;price.replaceChildren(pair(amount,toUSD(amount)),el('span','detail-price-note',billingLabel(chosen?.billing||item.billing)));};
    if(item.options){const label=el('label','','Elige tu modalidad y sesiones');label.htmlFor='detail-variant';const select=el('select','variant-select detail-options');select.id='detail-variant';item.options.forEach(option=>{const node=el('option','',option.name);node.value=option.id;node.selected=option.id===chosen.id;select.append(node);});select.addEventListener('change',()=>{chosen=item.options.find(option=>option.id===select.value);updatePrice();});detail.append(label,select);}
    updatePrice();detail.append(price);const action=el('button','primary-button');action.type='button';action.append(el('span','',selected?'Guardar selección':'Añadir a mi bowl'),el('span','','＋'));action.addEventListener('click',()=>{if(selected&&!item.options){$('ingredient-dialog').close();return;}add(id,chosen?.id);$('ingredient-dialog').close();});detail.append(action);
    if(selected){const button=el('button','text-button detail-remove','Quitar de mi bowl');button.type='button';button.addEventListener('click',()=>{remove(id);$('ingredient-dialog').close();});detail.append(button);}
  }
  if(!$('ingredient-dialog').open)$('ingredient-dialog').showModal();
}

function renderPeriods(plan){
  const fragment=document.createDocumentFragment();
  PAYMENT_PERIODS.forEach(period=>{
    const button=el('button','period-button');button.append(el('strong','',period.label),el('small','',`${period.months} ${period.months===1?'mes':'meses'}`));button.type='button';button.dataset.focusKey=`period:${period.id}`;
    button.setAttribute('aria-pressed',String(period.id===periodId));
    button.addEventListener('click',()=>{if(periodId!==period.id)change(selection,`Período: ${period.label.toLowerCase()}.`,discount,period.id);});fragment.append(button);
  });
  $('payment-periods').replaceChildren(fragment);
  $('recurring-period-label').textContent=`Servicios · ${plan.period.months} ${plan.period.months===1?'mes':'meses'}`;
  $('total-explanation').textContent=`Incluye ${plan.period.months} ${plan.period.months===1?'mes':'meses'} de servicios. Los paquetes se cobran una sola vez.`;
}
function updatePersonalization(){
  const name=$('customer-name').value.trim();
  $('bowl-caption').textContent=name?`El bowl de ${name}`:'Un plan que se siente tuyo.';
  $('bowl-title').textContent=name?`${name}, todo empieza contigo.`:'Todo empieza contigo.';
}
$('customer-name').addEventListener('input',()=>{$('checkout-customer-name').value=$('customer-name').value;updatePersonalization();});
$('checkout-customer-name').addEventListener('input',()=>{$('customer-name').value=$('checkout-customer-name').value;updatePersonalization();});
function showCheckout(){
  $('checkout-customer-name').value=$('customer-name').value;
  const plan=currentPlan();if(!plan.canFinalize)return;
  const fragment=document.createDocumentFragment();
  plan.lines.forEach(line=>{const row=el('div','checkout-line');const body=el('div','',line.name);body.append(el('span','',`${line.variantName?line.variantName+' · ':''}${line.billing==='monthly'?`${plan.period.months} ${plan.period.months===1?'mes':'meses'} × ${both(line.price,line.usdPrice)}`:'Pago único'}`));const lineTotal=el('strong');lineTotal.append(pair(line.lineTotal,line.usdLineTotal));row.append(body,lineTotal);fragment.append(row);});
  $('checkout-lines').replaceChildren(fragment);$('checkout-total').replaceChildren(el('span','cop',`${money(plan.total)} ${catalog.currency}`),el('span','usd',usd(plan.usd.total)));
  $('checkout-period').textContent=`${plan.period.label} · ${plan.period.months} ${plan.period.months===1?'mes':'meses'}`;
  $('checkout-discount').hidden=!plan.discount;$('checkout-discount').textContent=plan.discount?(plan.discount.eligible?`${discountTitle(plan.discount)} · − ${both(plan.discountTotal,plan.usd.discountTotal)}`:`${discountTitle(plan.discount)} sin aplicar. ${discountPendingMessage(plan.discount)}`):'';
  $('payment-key').textContent=catalog.llave||'Solicita la llave de pago a tu coach.';
  $('payment-instructions').textContent=PAYMENT_INSTRUCTIONS;
  renderCoachAssignments(plan);
  $('pdf-error').hidden=true;$('send-result').hidden=true;if(!$('checkout-dialog').open)$('checkout-dialog').showModal();
}
function renderCoachAssignments(plan){
  const fragment=document.createDocumentFragment();
  if(!menu.coaches.length)fragment.append(el('p','form-error','Gestión aún no ha publicado coaches. Puedes descargar el PDF, pero no enviar el plan.'));
  plan.lines.forEach(line=>{
    const key=selectionKey(line),required=Boolean(menuItem(menu,line.ref)?.requires_coach),row=el('div','coach-row');
    const id=`coach-${key.replace(/[^a-z0-9_-]/gi,'-')}`,label=el('label','',line.variantName||line.name);label.htmlFor=id;
    label.append(el('span',required?'required':'optional',required?' *':' (opcional)'));
    const select=el('select','variant-select coach-select');select.id=id;select.dataset.key=key;select.required=required;
    const empty=el('option','',required?'Elige un coach':'Sin coach');empty.value='';select.append(empty);
    menu.coaches.forEach(coach=>{const option=el('option','',coach.name);option.value=coach.id;option.selected=coachChoices.get(key)===coach.id;select.append(option);});
    select.addEventListener('change',()=>{if(select.value)coachChoices.set(key,select.value);else coachChoices.delete(key);select.classList.remove('invalid');});
    row.append(label,select);fragment.append(row);
  });
  $('coach-assignments').replaceChildren(fragment);
}
function slug(text){return text.normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[^a-z0-9]+/gi,'-').replace(/^-|-$/g,'').slice(0,60)||'personalizado';}
function fullName(){return [$('customer-name').value.trim(),$('person-last-name').value.trim()].filter(Boolean).join(' ');}
function orderPayload(summary){
  const missing=[];const name=$('customer-name').value.trim(),phone=$('person-phone').value.trim();
  if(!name)missing.push($('checkout-customer-name'));if(phone.replace(/\D/g,'').length<7)missing.push($('person-phone'));
  if(!menu.coaches.length)throw new Error('Gestión aún no ha publicado coaches: no se puede enviar el plan.');
  document.querySelectorAll('.coach-select').forEach(select=>{if(select.required&&!select.value)missing.push(select);});
  document.querySelectorAll('#checkout-form .invalid').forEach(node=>node.classList.remove('invalid'));
  if(missing.length){missing.forEach(node=>node.classList.add('invalid'));missing[0].focus();throw new Error('Completa los campos marcados: nombre, celular y el coach de cada servicio que lo requiere.');}
  if(summary.discount&&!summary.discount.eligible)throw new Error(`${discountTitle(summary.discount)} no aplica a este plan. Quítalo o cambia la duración antes de enviar.`);
  return {menu_revision:menu.revision,
    person:{name,last_name:$('person-last-name').value.trim(),phone,email:$('person-email').value.trim(),instagram:$('person-instagram').value.trim(),age:$('person-age').value.trim()},
    plan:{months:summary.period.months,start:$('plan-start').value||null,ticket_id:summary.discount&&!summary.discount.custom?summary.discount.id:null,coupon_percent:summary.discount?.custom?summary.discount.value:null,notes:$('internal-notes').value.trim()},
    selection:summary.lines.map(line=>({id:line.id,...(line.variantId?{variantId:line.variantId}:{}),coach_id:coachChoices.get(selectionKey(line))||null})),
    quoted:{subtotal:summary.subtotal,discount:summary.discountTotal,total:summary.total}};
}
async function sendOrder(payload){
  const signature=JSON.stringify(payload);
  if(lastSent?.signature===signature)return {id:lastSent.id,repeated:true};
  if(pendingSend?.signature!==signature)pendingSend={signature,requestId:crypto.randomUUID()};
  const result=await api('orders',{method:'POST',body:{client_request_id:pendingSend.requestId,...payload}});
  lastSent={signature,id:result.id};pendingSend=null;return result;
}
async function downloadPDF(summary,reference){
  const customer=fullName();const doc=await createPlanPDF({catalog,summary,customer,notes:$('plan-notes').value.trim(),reference});
  doc.save(`HealthCode-reporte-pago-${slug(customer)}${reference?'-'+reference:''}.pdf`);
}
$('checkout-form').addEventListener('submit',async event=>{
  event.preventDefault();const action=event.submitter?.value==='pdf'?'pdf':'send';const buttons=[$('send-plan'),$('download-pdf')];
  if(buttons.some(button=>button.disabled))return;buttons.forEach(button=>{button.disabled=true;});$('pdf-error').hidden=true;$('send-result').hidden=true;
  const busy=action==='send'?$('send-plan'):$('download-pdf'),original=[...busy.childNodes].map(node=>node.cloneNode(true));busy.textContent=action==='send'?'Enviando a Gestión…':'Preparando tu PDF…';
  try{
    const summary=currentPlan();if(!summary.canFinalize)throw new Error('Elige al menos una base o una valoración.');
    if(action==='pdf'){await downloadPDF(summary,null);toast('Tu reporte de pago se ha descargado.');return;}
    const result=await sendOrder(orderPayload(summary));
    $('send-result').textContent=result.repeated?`Este plan ya estaba enviado con el código ${result.id}. Se descargó de nuevo el PDF.`:`Plan enviado a Gestión con el código ${result.id}. El código va en el PDF.`;$('send-result').hidden=false;
    await downloadPDF(summary,result.id);toast(`Plan ${result.id} enviado.`);
  }catch(error){
    if(error.code==='menu_changed'){await refreshMenu();const plan=currentPlan();showCheckout();error.message=`Los precios o coaches se actualizaron en Gestión. Revisa el nuevo total (${money(plan.total)} · ${usd(plan.usd.total)}) y vuelve a enviar.`;}
    $('pdf-error').textContent=error.message||'No se pudo completar. Intenta de nuevo.';$('pdf-error').hidden=false;
  }finally{buttons.forEach(button=>{button.disabled=false;});busy.replaceChildren(...original);}
});

/* Sesión, menú y API */
class ApiError extends Error{constructor(message,status,code){super(message);this.status=status;this.code=code;}}
let loginWaiters=[];
async function api(path,{method='GET',body}={}){
  for(let attempt=0;attempt<2;attempt++){
    const response=await fetch(`/api/${path}`,{method,headers:body===undefined?{}:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body),credentials:'same-origin',cache:'no-store'});
    let data={};try{data=await response.json();}catch{}
    if(response.status===401&&path!=='login'&&path!=='session'&&attempt===0){await requireLogin('Tu sesión terminó. Vuelve a entrar para continuar.');continue;}
    if(!response.ok)throw new ApiError(data.error||`Error ${response.status}.`,response.status,data.code);
    return data;
  }
  throw new ApiError('No fue posible continuar. Recarga la página.',401,'unauthenticated');
}
function requireLogin(message=''){
  $('login-screen').hidden=false;$('login-error').hidden=!message;$('login-error').textContent=message;
  $('login-name').value=$('login-name').value||localStorage.getItem('hc-seller')||'';
  setTimeout(()=>($('login-name').value?$('login-password'):$('login-name')).focus(),0);
  return new Promise(resolve=>loginWaiters.push(resolve));
}
$('login-form').addEventListener('submit',async event=>{
  event.preventDefault();const button=$('login-submit');if(button.disabled)return;button.disabled=true;$('login-error').hidden=true;
  try{
    const result=await api('login',{method:'POST',body:{name:$('login-name').value,password:$('login-password').value}});
    localStorage.setItem('hc-seller',result.name);setSeller(result.name);$('login-password').value='';$('login-screen').hidden=true;
    const waiting=loginWaiters;loginWaiters=[];waiting.forEach(resolve=>resolve());
  }catch(error){$('login-error').textContent=error.message;$('login-error').hidden=false;}
  finally{button.disabled=false;}
});
function setSeller(name){seller=name;$('seller-name').textContent=name;$('session-bar').hidden=!name;}
$('logout').addEventListener('click',async()=>{try{await api('logout',{method:'POST',body:{}});}finally{location.reload();}});
async function loadMenu(){
  menu=await api('menu');
  catalog=validateCatalog(applyMenu(rawCatalog,menu));
}
async function refreshMenu(){
  await loadMenu();
  const keep=[];selection.forEach(entry=>{try{calculatePlan(catalog,[...keep,entry],null,periodId);keep.push(entry);}catch{}});
  selection=keep;if(typeof discount==='string'&&!catalog.discounts.some(ticket=>ticket.id===discount))discount=null;
  const coachIds=new Set(menu.coaches.map(coach=>coach.id));for(const [key,value] of coachChoices)if(!coachIds.has(value))coachChoices.delete(key);
  history=[];render();
}

/* Mis envíos */
const STATUS_LABELS={pending:'Enviado',received:'Recibido en Gestión',ingested:'Ingresado',discarded:'Descartado',withdrawn:'Retirado'};
async function showOrders(){
  $('orders-error').hidden=true;$('orders-list').replaceChildren(el('p','muted','Cargando…'));if(!$('orders-dialog').open)$('orders-dialog').showModal();
  try{
    const {orders}=await api('orders');const fragment=document.createDocumentFragment();
    if(!orders.length)fragment.append(el('p','muted','Aún no has enviado planes en los últimos 30 días.'));
    orders.forEach(order=>{
      const row=el('article',`order-row status-${order.status}`),head=el('div','order-head');
      head.append(el('strong','order-code',order.id),el('span','order-status',STATUS_LABELS[order.status]||order.status));
      const when=new Intl.DateTimeFormat('es-CO',{timeZone:'America/Bogota',day:'numeric',month:'short',hour:'numeric',minute:'2-digit'}).format(new Date(order.created_at));
      row.append(head,el('p','order-person',order.person_name||'Datos personales ya borrados'),el('p','order-meta',`${when} · ${order.months} ${order.months===1?'mes':'meses'} · ${Number.isSafeInteger(order.total_usd)?both(order.total,order.total_usd):money(order.total)}`),el('p','order-items',order.items.join(' · ')));
      if(order.reason&&order.status!=='pending')row.append(el('p','order-reason',order.reason));
      if(order.status==='pending'||order.status==='received'){
        const button=el('button','text-button order-withdraw','Retirar envío');button.type='button';
        button.addEventListener('click',async()=>{
          if(button.dataset.confirm!=='1'){button.dataset.confirm='1';button.textContent='¿Retirar? Pulsa de nuevo para confirmar';return;}
          button.disabled=true;try{await api(`orders/${order.id}/withdraw`,{method:'POST',body:{}});toast(`Envío ${order.id} retirado.`);if(lastSent?.id===order.id)lastSent=null;await showOrders();}
          catch(error){$('orders-error').textContent=error.message;$('orders-error').hidden=false;button.disabled=false;}
        });row.append(button);
      }
      fragment.append(row);
    });
    $('orders-list').replaceChildren(fragment);
  }catch(error){$('orders-list').replaceChildren();$('orders-error').textContent=error.message;$('orders-error').hidden=false;}
}
$('my-orders').addEventListener('click',showOrders);

document.querySelectorAll('.close-dialog').forEach(button=>button.addEventListener('click',()=>button.closest('dialog').close()));
document.querySelectorAll('dialog').forEach(dialog=>dialog.addEventListener('click',event=>{if(event.target!==dialog)return;const rect=dialog.getBoundingClientRect();if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)dialog.close();}));
CATEGORIES.forEach(entry=>$(entry.tab).addEventListener('click',()=>setCategory(entry.id)));$('next-category').addEventListener('click',()=>setCategory($('next-category').dataset.next||'base'));
$('ingredient-list').addEventListener('scroll',updateMoreHint,{passive:true});window.addEventListener('resize',()=>{if(catalog)updateMoreHint();});
$('more-ingredients').addEventListener('click',()=>{const list=$('ingredient-list');list.scrollBy({top:list.clientHeight*.8,behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});});
$('undo').addEventListener('click',()=>{if(!history.length)return;const previous=history.pop();selection=previous.selection;discount=previous.discount;periodId=previous.periodId;render();toast('Último cambio deshecho.');});$('clear-plan').addEventListener('click',()=>{if(selection.length)change([],'Tu bowl vuelve a empezar. Puedes deshacer este cambio.',null);});
$('reset-view').addEventListener('click',()=>scene?.resetView());$('checkout').addEventListener('click',showCheckout);$('mobile-review').addEventListener('click',()=>$('summary').scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth',block:'start'}));

async function init(){try{
  scene=createBowlScene($('bowl-canvas'),{onSelect:key=>openIngredient(key.split(':')[0])});
  try{setSeller((await api('session')).name);}catch(error){if(error.status!==401)throw error;await requireLogin();}
  const response=await fetch('./ingredientes.json',{cache:'no-store'});if(!response.ok)throw new Error('No se pudo leer ingredientes.json.');rawCatalog=await response.json();
  try{await loadMenu();}catch(error){if(error.code==='menu_missing')throw new Error('El menú aún no está publicado desde Gestión. Pide que lo publiquen y recarga la página.');throw error;}
  render();$('workspace').setAttribute('aria-busy','false');
}catch(error){$('fatal-error').textContent=error.message;$('fatal-error').hidden=false;$('workspace').hidden=true;}}
init();
window.addEventListener('pagehide',()=>scene?.dispose());
