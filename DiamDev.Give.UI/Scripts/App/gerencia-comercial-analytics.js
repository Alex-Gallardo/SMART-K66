(function(){
/* Adaptación de Alex-Gallardo/analytics-agents-k66 para SMART-K66. Datos de servidor. */
'use strict';
const root=document.getElementById('k66-analytics'); if(!root)return;
const espera=window.GerenciaComercialEspera;
const $=s=>root.querySelector(s); const $$=s=>[...root.querySelectorAll(s)];
const currency = 'Q';
const money = n => currency+' ' + Number(n||0).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const shortMoney = n => currency+' '+(Math.abs(n)>=1e6?(n/1e6).toFixed(2)+'M':Math.abs(n)>=1000?(n/1000).toFixed(1)+'K':n.toFixed(0));
const number = n => Number(n||0).toLocaleString('en-US',{maximumFractionDigits:2});
const pct = n => (n===null?'N/D':(n>=0?'+':'')+n.toFixed(2)+'%');
const safe = s => String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const companies=['GRACO','FAES','BOLIK'];
const state={profileFamilies:[],profileAgent:'',view:'dashboard',company:'all',from:'',to:'',search:'',sort:null,sortDesc:true,page:1,pageSize:15,agent:'',client:'',code:'',product:''};
const months=['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'];

const liveData={general:[],agentes:[],productos:[],tendencia:[],clientes:[],"producto-agente":[],"agente-tendencia":[]};
let accessReady=false,accessAgents=[],updatedAt='';
let liveLoaded=false,requestSerial=0,detailSerial=0,profileSerial=0,counts=[],profileCounts=[];
let familyOptions=null,familyPromise=null,familyGeneration=0,profileReady=false,familyTimer,loadError='';
// La vista Agentes muestra la lista completa o, con un agente elegido, su perfil.
const inProfile=()=>state.view==='agentes'&&!!state.profileAgent;
const agentView='agentes',customerView='clientes',productView='productos';
function filtered(view){return liveData[view]||[];}
function query(extra={}){return new URLSearchParams({empresa:state.company,desde:state.from,hasta:state.to,...extra});}
// silent: consultas al escribir. La ventana quitaría el foco del campo, así que solo se marca la tabla.
async function request(kind,params={},silent=false){
 const done=silent?()=>{}:espera.iniciar();
 try{
 const response=await fetch(root.dataset[kind]+'?'+query(params),{credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json'}});
 if(response.redirected&&/login/i.test(response.url)){window.location.href=response.url;throw Error('La sesión terminó.');}
 const data=await response.json(); if(!response.ok)throw Error(data.error||'No fue posible consultar SAP.'); return data;
 }finally{done();}
}
function normalize(rows){return (rows||[]).map(r=>({...r,current:Number(r.current||0),previous:Number(r.previous||0),qtyCurrent:r.qtyCurrent==null?null:Number(r.qtyCurrent),qtyPrevious:r.qtyPrevious==null?null:Number(r.qtyPrevious),month:Number(r.month||0)}));}
async function loadSales(){
 if(!accessReady)return;
 invalidateProfile();clearTimeout(detailTimer);detailReady=false;
 const serial=++requestSerial;detailSerial++;profileSerial++;liveLoaded=false;loadError='';$('#applyBtn').disabled=true;$('#exportBtn').disabled=true;root.setAttribute('aria-busy','true');
 try{
 const data=await request('panel');if(serial!==requestSerial)return;
 ['general','agentes','productos','tendencia'].forEach(k=>liveData[k]=normalize(data[k]));counts=data.conteos||[];liveLoaded=true;clearTimeout(toast.timer);$('#message').hidden=true;
 updatedAt=data.actualizado;render();
 }catch(e){if(serial!==requestSerial)return;Object.keys(liveData).forEach(k=>liveData[k]=[]);counts=[];updatedAt='';loadError='Datos no disponibles. '+e.message;render();toast(loadError);}
 finally{if(serial===requestSerial){$('#applyBtn').disabled=false;updateDetailActions();root.setAttribute('aria-busy','false');}}
}
function metricValue(value){value=String(value);return value.startsWith(currency+' ')?'<span class="gca-kpi-currency">'+safe(currency)+'</span><span class="gca-kpi-amount">'+safe(value.slice(currency.length+1))+'</span>':safe(value);}
function metricIcon(value){const icons={'▤':'icon-file-text','▥':'icon-bar-chart','↗':'icon-bar-chart','♧':'icon-group','◇':'icon-th-large'};return '<i class="'+(icons[value]||'icon-bar-chart')+'" aria-hidden="true"></i>';}
function total(rows,key){return rows.reduce((s,r)=>s+Number(r[key]||0),0)}
function change(row){return row.current-row.previous}
function growth(row){return row.previous===0?null:100*(row.current-row.previous)/row.previous}
function getGeneral(){return liveData.general.filter(r=>state.company==='all'||r.company===state.company)}
function companyName(v){return v==='FAES'?'FAES / ESCOCESA':v}
function renderKpis(){const d=getGeneral();const a=total(d,'current'),b=total(d,'previous'),g=b?100*(a-b)/b:null;const clients=number(total(counts,'clients'));const products=number(total(counts,'products'));const cards=[['▤','Venta total año actual',money(a),pct(g)+' vs. año anterior'],['▥','Venta total año anterior',money(b),'Período comparable'],['↗','Crecimiento',money(a-b),pct(g)+' de variación'],['♧','Clientes con movimientos',clients,'Período seleccionado'],['◇','Productos vendidos',products,'Período seleccionado']];$('#kpis').innerHTML=cards.map((c,i)=>`<article class="gca-kpi"><div class="gca-kpi-head"><span class="gca-kpi-icon">${metricIcon(c[0])}</span>${c[1]}</div><div class="gca-kpi-value">${metricValue(c[2])}</div><div class="gca-kpi-foot ${i===2?(a-b>=0?'positive':'negative'):''}">${safe(c[3])}</div></article>`).join('')}
function drawTrend(target,rows){
 const periods=[],cursor=new Date(state.from+'T00:00:00');cursor.setDate(1);const finish=new Date(state.to+'T00:00:00');while(cursor<=finish){const m=cursor.getMonth(),key=cursor.getFullYear()+'-'+String(m+1).padStart(2,'0');periods.push({key,month:months[m]+(state.from.slice(0,4)!==state.to.slice(0,4)?' '+cursor.getFullYear():''),number:m+1});cursor.setMonth(cursor.getMonth()+1);}
 const data=periods.map(p=>({month:p.month,current:total(rows.filter(r=>r.monthKey?r.monthKey===p.key:r.month===p.number),'current'),previous:total(rows.filter(r=>r.monthKey?r.monthKey===p.key:r.month===p.number),'previous')}));
 const W=800,H=270,p={l:78,r:20,t:20,b:32},lo=Math.min(0,...data.flatMap(r=>[r.current,r.previous])),hi=Math.max(1,...data.flatMap(r=>[r.current,r.previous]))*1.1;
 const x=i=>p.l+(data.length===1?(W-p.l-p.r)/2:i*(W-p.l-p.r)/(data.length-1)),y=v=>p.t+(H-p.t-p.b)*(hi-v)/(hi-lo);
 const path=k=>data.map((d,i)=>(i?'L':'M')+x(i).toFixed(1)+','+y(d[k]).toFixed(1)).join(' ');
 const grid=[0,.25,.5,.75,1].map(t=>{const v=lo+(hi-lo)*t;return '<line class="gca-gridline" x1="'+p.l+'" x2="'+(W-p.r)+'" y1="'+y(v)+'" y2="'+y(v)+'"/><text class="gca-axis-label" text-anchor="end" x="'+(p.l-8)+'" y="'+(y(v)+3)+'">'+shortMoney(v)+'</text>';}).join('');
 $(target).innerHTML='<svg viewBox="0 0 '+W+' '+H+'" role="img" aria-label="Ventas mensuales actuales y anteriores">'+grid+data.map((d,i)=>'<text class="gca-axis-label" text-anchor="middle" x="'+x(i)+'" y="'+(H-4)+'">'+d.month+'</text>').join('')+'<path d="'+path('previous')+'" fill="none" stroke="#8295a9" stroke-width="2.5" stroke-dasharray="7 7"/><path d="'+path('current')+'" fill="none" stroke="var(--accent)" stroke-width="3.5"/>'+data.map((d,i)=>'<circle cx="'+x(i)+'" cy="'+y(d.current)+'" r="4" fill="var(--accent)"><title>'+safe(d.month+' · '+money(d.current)+' · anterior '+money(d.previous))+'</title></circle>').join('')+'</svg>';
}
function renderTrend(){drawTrend('#trendChart',liveData.tendencia);}
function renderCompanyBars(){const rows=companies.filter(c=>state.company==='all'||state.company===c).map(c=>{let ds=getGeneral().filter(r=>r.company===c);return {name:companyName(c),current:total(ds,'current'),previous:total(ds,'previous')}});let max=Math.max(1,...rows.map(r=>r.current));$('#companyBars').innerHTML=rows.map(r=>`<div class="gca-company-row"><div class="gca-company-info"><strong>${safe(r.name)}</strong><span class="gca-money">${shortMoney(r.current)}</span></div><div class="gca-bar-wrap"><div class="gca-bar-track"><div class="gca-bar-fill" style="width:${Math.max(0,r.current/max*100)}%"></div></div><span class="gca-pct-tag ${r.current<r.previous?'negative':''}">${pct(growth(r))}</span></div></div>`).join('')}
function renderDonut(selector,items){if(items.some(x=>x.value<0)){ $(selector).innerHTML='<p class="gca-subtle">Participación no representable con ventas netas negativas.</p>'+items.map(x=>'<p>'+safe(x.name)+' · '+money(x.value)+'</p>').join('');return;}let sum=items.reduce((s,x)=>s+Math.max(0,x.value),0);const colors=['var(--accent)','rgba(var(--accent-rgb),.70)','rgba(var(--accent-rgb),.40)','#94a3b8'];let offset=0;const stops=items.map((x,i)=>{let start=offset;offset+=sum?Math.max(0,x.value)/sum*100:0;return `${colors[i%colors.length]} ${start}% ${offset}%`}).join(',');$(selector).innerHTML=`<div class="gca-donut-content"><div class="gca-donut" style="background:conic-gradient(${stops||'#666 0% 100%'})"><div class="gca-donut-hole"><strong>${shortMoney(sum)}</strong><span>Ventas netas</span></div></div><div class="gca-donut-legend">${items.map((x,i)=>`<div class="gca-donut-row"><span class="gca-legend-name"><i style="background:${colors[i%colors.length]}"></i>${safe(x.name)}</span><b>${sum?(100*x.value/sum).toFixed(1):'0.0'}%</b></div>`).join('')}</div></div>`}
function renderDonuts(){const d=getGeneral();renderDonut('#companyDonut',companies.filter(c=>state.company==='all'||state.company===c).map(c=>({name:companyName(c),value:total(d.filter(r=>r.company===c),'current')})));renderDonut('#typeDonut',['LOCAL','EXPORTACION'].map(t=>({name:t==='LOCAL'?'Local':'Exportación',value:total(d.filter(r=>r.type===t),'current')})))}
function renderAgents(){const m=new Map();for(const a of filtered(agentView))m.set(a.agent,(m.get(a.agent)||0)+a.current);const items=[...m].map(([name,value])=>({name,value})).sort((a,b)=>b.value-a.value).slice(0,5),max=Math.max(1,...items.map(r=>r.value));$('#topAgents').innerHTML=items.map((r,i)=>`<div class="gca-agent-entry"><span class="gca-agent-name" title="${safe(r.name)}">${i+1}. ${safe(r.name)}</span><div class="gca-bar-track"><div class="gca-bar-fill" style="width:${Math.max(0,r.value/max*100)}%"></div></div><span class="gca-agent-amount">${shortMoney(r.value)}</span></div>`).join('')||'<p class="gca-subtle">Sin datos</p>'}
function renderProducts(){let list=filtered(productView).sort((a,b)=>b.current-a.current).slice(0,5);$('#topProducts').innerHTML=list.map((r,i)=>`<div class="gca-rank-item"><span class="gca-rank-num">${i+1}</span><span class="gca-rank-name" title="${safe(r.name+' · '+companyName(r.company))}">${safe(r.name)}</span><span class="gca-rank-money">${shortMoney(r.current)}</span></div>`).join('')}
function renderOverview(){
 const d=getGeneral().slice().sort((a,b)=>b.current-a.current),sum=total(d,'current'),all={current:sum,previous:total(d,'previous')};
 const amounts=r=>`<td class="number">${money(r.previous)}</td><td class="number">${money(r.current)}</td><td class="number ${change(r)>=0?'positive':'negative'}">${money(change(r))}</td><td class="number">${pct(growth(r))}</td>`;
 $('#overviewTable').innerHTML='<thead><tr>'+['Empresa','Tipo','Año anterior','Año actual','Diferencia','% Diferencia','Participación'].map((h,i)=>`<th class="${i>1?'number':''}">${h}</th>`).join('')+'</tr></thead><tbody>'+d.map(r=>`<tr><td>${safe(companyName(r.company))}</td><td>${safe(r.type)}</td>${amounts(r)}<td class="number">${sum?(r.current/sum*100).toFixed(2):'0.00'}%</td></tr>`).join('')+`<tr class="gca-total-row"><td colspan="2">TOTAL</td>${amounts(all)}<td class="number">100.00%</td></tr></tbody>`;
}
const agentColumns=[['agent','Agente'],['company','Empresa'],['previous','Venta año anterior','money'],['current','Venta año actual','money'],['diff','Diferencia','money'],['growth','% Crecimiento','pct'],['indicator','Indicador']];
const clientColumns=[['code','Código'],['name','Cliente'],['unit','Unidad'],['qtyPrevious','Unid. anterior','number'],['previous','Venta año anterior','money'],['qtyCurrent','Unid. actual','number'],['current','Venta año actual','money'],['diff','Diferencia','money'],['growth','% Diferencia','pct']];
const productColumns=[['code','Código'],['name','Producto'],['qtyPrevious','Unid. anterior','number'],['previous','Venta año anterior','money'],['qtyCurrent','Unid. actual','number'],['current','Venta año actual','money'],['diff','Diferencia','money'],['growth','% Diferencia','pct']];
const columns={
 clientes:[['company','Empresa'],['code','Cliente código'],['name','Cliente nombre'],['agent','Agente'],['unit','Unidad'],['qtyPrevious','Cantidad anterior','number'],['previous','Venta año anterior','money'],['qtyCurrent','Cantidad actual','number'],['current','Venta año actual','money'],['diff','Diferencia','money'],['growth','% Diferencia','pct'],['participation','% Participación','pct']],
 productos:[['code','Código'],['name','Nombre'],['company','Empresa'],['qtyPrevious','Cantidad anterior','number'],['previous','Venta año anterior','money'],['qtyCurrent','Cantidad actual','number'],['current','Venta año actual','money'],['diff','Diferencia','money'],['growth','% Diferencia','pct'],['participation','% Participación','pct']]
};
const info={dashboard:['Resumen comercial','Análisis de ventas por empresa, agentes, clientes y productos'],agentes:['Análisis por agente','Venta neta y crecimiento de cada agente; elige uno para ver su perfil'],clientes:['Análisis por cliente','Ventas consolidadas por cliente y empresa'],productos:['Análisis por producto','Rendimiento y participación de los productos vendidos'],'perfil-agente':['Perfil comercial del agente','Indicadores, evolución de ventas, mejores clientes y productos por agente']};

let detailTimer,detailReady=false;
function updateDetailActions(){
 const waiting=!!columns[state.view]&&!detailReady;
 $('#exportBtn').disabled=!liveLoaded||waiting;$('#printBtn').disabled=!liveLoaded||waiting;
}
function detailLoading(){
 detailReady=false;updateDetailActions();$('#prevPage').disabled=true;$('#nextPage').disabled=true;
 $('#rowCount').textContent='Consultando…';$('#detailTable').setAttribute('aria-busy','true');
 $('#detailTable').innerHTML='<tbody><tr><td><span class="gce-linea">Consultando…</span></td></tr></tbody>';
}
function scheduleDetail(delay=250){detailSerial++;clearTimeout(detailTimer);detailLoading();detailTimer=setTimeout(()=>renderDetail(true),delay);}
function detailParams(){return {vista:state.view,pagina:state.page,tamano:state.pageSize,agente:state.agent,cliente:state.client,codigo:state.code,producto:state.product,buscar:state.search,orden:state.sort||'current',descendente:String(state.sortDesc)};}
function format(v,kind){if(v==null)return '—';if(kind==='money')return money(v);if(kind==='number')return number(v);if(kind==='pct')return pct(Number(v));return safe(v);}
const isNumeric=kind=>['money','number','pct'].includes(kind);
function headCells(cols,order=state){return cols.map(([key,name,kind])=>`<th class="${isNumeric(kind)?'number':''}" data-sort="${key}" title="Ordenar por ${safe(name)}">${safe(name)} ${order.sort===key?(order.sortDesc?'↓':'↑'):'↕'}</th>`).join('');}
function dataCell(r,[key,,kind]){return `<td class="${isNumeric(kind)?'number':''} ${key==='diff'?(r.diff>=0?'positive':'negative'):''} ${key==='indicator'?indicatorClass(r.indicator):''}">${format(key==='company'?companyName(r[key]):r[key],kind)}</td>`;}
function indicatorClass(value){return value==='SUBE'?'positive':value==='BAJA'?'negative':'';}
function agentOptions(){return accessAgents.filter(a=>state.company==='all'||a.company===state.company).map(a=>liveData.agentes.find(r=>r.agentKey===a.agentKey)||a);}
function populateAdvancedFilters(){
 $('#detailFilters').open=['clientes','productos'].includes(state.view)||!!(state.agent||state.client||state.code||state.product);
 const cols=columns[state.view]||[],has=k=>cols.some(c=>c[0]===k);
 const agents=agentOptions();if(!agents.some(a=>a.agentKey===state.agent))state.agent='';
 $('#filterAgent').innerHTML='<option value="">Todos los agentes</option>'+agents.map(r=>'<option value="'+safe(r.agentKey)+'">'+safe(r.agent+' · '+r.company+' · '+r.agentCode)+'</option>').join('');
 $('#filterAgent').value=state.agent;
 $('#filterAgent').disabled=!has('agent');
 $('#filterClient').disabled=!['clientes','productos'].includes(state.view);$('#filterCode').disabled=!has('code');$('#filterProduct').disabled=state.view!=='productos';
 for(const [id,key] of [['filterAgent','agent'],['filterClient','client'],['filterCode','code'],['filterProduct','product']]){const input=$('#'+id);input.closest('label').hidden=input.disabled;if(input.disabled){state[key]='';input.value='';}}
 $('#filterCodeLabel').textContent=state.view==='clientes'?'Código de cliente':'Código de producto';$('#filterCode').placeholder=state.view==='clientes'?'Ej. CL00123':'Ej. PT00470';
 $('#sortField').innerHTML=cols.map(([key,title])=>'<option value="'+key+'">'+safe(title)+'</option>').join('');
 if(!cols.some(c=>c[0]===state.sort))state.sort='current';$('#sortField').value=state.sort;$('#sortDirection').value=state.sortDesc?'desc':'asc';
 $('#filtersHint').textContent=(state.view==='productos'?'Cliente: busca código SAP o razón social antes de agrupar los productos. ':'')+'Busca en las columnas de esta vista. Para importes usa números sin moneda ni separador de miles (ej. 1250.50). Orden y paginación en servidor. La participación se calcula sobre la venta total de las empresas visibles.';
}
async function renderDetail(silent=false){const serial=++detailSerial,v=state.view,cols=columns[v]; if(!cols||!accessReady)return;
clearTimeout(detailTimer);$('#detailTitle').textContent='Resultados';detailLoading();
try{const data=await request('detail',detailParams(),silent);if(serial!==detailSerial||v!==state.view)return;
if(Number.isInteger(Number(data.pagina))&&Number(data.pagina)>0)state.page=Number(data.pagina);
 detailReady=true;updateDetailActions();$('#detailTable').setAttribute('aria-busy','false');const subset=normalize(data.rows),count=Number(data.total||0),pages=Math.max(1,Math.ceil(count/state.pageSize));state.page=Math.min(state.page,pages);$('#detailTitle').textContent='Resultados';$('#detailDesc').textContent='Consulta, filtra y ordena los registros del período.';$('#rowCount').textContent=count+' registros';$('#detailTable').innerHTML='<thead><tr>'+headCells(cols)+'</tr></thead><tbody>'+(subset.length?subset.map(r=>'<tr>'+cols.map(col=>dataCell(r,col)).join('')+'</tr>').join(''):`<tr><td colspan="${cols.length}">No hay resultados para estos filtros.</td></tr>` )+'</tbody>';$('#tableInfo').textContent=`Mostrando ${count?((state.page-1)*state.pageSize+1):0}–${Math.min(state.page*state.pageSize,count)} de ${count}`;$('#pageIndicator').textContent=`Página ${state.page} de ${pages}`;$('#prevPage').disabled=state.page===1;$('#nextPage').disabled=state.page===pages;$$('#detailTable th[data-sort]').forEach(el=>el.onclick=()=>{let key=el.dataset.sort;state.sortDesc=state.sort===key?!state.sortDesc:true;state.sort=key;state.page=1;$('#sortField').value=key;$('#sortDirection').value=state.sortDesc?'desc':'asc';renderDetail()})}catch(e){if(serial===detailSerial){$('#detailTable').setAttribute('aria-busy','false');detailReady=false;updateDetailActions();$('#rowCount').textContent='Consulta no disponible';$('#detailTable').innerHTML='<tbody><tr><td>No fue posible cargar esta vista.</td></tr></tbody>';toast(e.message);}}}
// Lista de agentes: usa las filas del panel ya cargado, así coincide con Resumen y no vuelve a consultar SAP.
function agentRows(){
 const sum=total(liveData.agentes,'current');
 return liveData.agentes.map(r=>({...r,diff:Number(change(r).toFixed(6)),growth:growth(r),participation:sum?100*r.current/sum:null,indicator:r.current>r.previous?'SUBE':r.current<r.previous?'BAJA':'IGUAL'}));
}
// Mismos campos que AnalyticsBusqueda("agentes") en el servidor, que aplica la búsqueda al Excel.
function agentMatches(r,search){
 const text=search.trim().toUpperCase(),amount=/^[+-]?(\d+\.?\d*|\.\d+)$/.test(text)?String(Number(text)):text;
 return [companyName(r.company),r.agent,r.agentCode,r.indicator].some(v=>String(v??'').toUpperCase().includes(text))||[r.previous,r.current,r.diff,r.growth,r.participation].some(v=>v!=null&&String(v).includes(amount));
}
function renderAgentList(){
 const all=agentRows(),key=state.sort||'current',dir=state.sortDesc?-1:1,openable=new Set(agentOptions().map(r=>r.agentKey));
 const rows=all.filter(r=>agentMatches(r,state.search)).sort((a,b)=>dir*(typeof a[key]==='string'||typeof b[key]==='string'?String(a[key]??'').localeCompare(String(b[key]??''),'es'):(a[key]??-Infinity)-(b[key]??-Infinity))||b.current-a.current);
 const empty=!liveLoaded?(loadError?'No fue posible cargar los agentes.':'Consultando…'):all.length?'No hay resultados para esta búsqueda.':'Ningún agente tiene movimientos en estos períodos.';
 const name=r=>openable.has(r.agentKey)?`<button type="button" class="gca-agent-link" data-agent="${safe(r.agentKey)}" title="Ver el perfil de ${safe(r.agent)}">${safe(r.agent)}</button>`:safe(r.agent)+(r.agentKey?'':' <small class="gca-subtle">Varios códigos SAP: elige uno en el selector</small>');
 $('#agentCount').textContent=!liveLoaded?'':(rows.length===all.length?'':rows.length+' de ')+all.length+(all.length===1?' agente':' agentes');
 $('#agentHint').textContent='Busca por agente, código, empresa, indicador o importe sin moneda ni separador de miles (ej. 1250.50).'+(state.company==='BOLIK'?' En BOLIK, el perfil suma solo las familias PT elegidas y esta lista suma toda la venta, por lo que pueden no coincidir.':'');
 $('#agentTable').innerHTML='<thead><tr>'+headCells(agentColumns)+'</tr></thead><tbody>'+(liveLoaded&&rows.length?rows.map(r=>'<tr><td>'+name(r)+'</td>'+agentColumns.slice(1).map(col=>dataCell(r,col)).join('')+'</tr>').join(''):`<tr><td colspan="${agentColumns.length}">${empty}</td></tr>`)+'</tbody>';
}
function renderProfilePosition(agent){
 const rows=agentRows(),row=rows.find(r=>r.agentKey===agent.agentKey),target=$('#profilePosition');
 $('#profilePositionScope').textContent='Por venta actual, entre los agentes visibles de '+(state.company==='all'?'todas las empresas':companyName(state.company));
 if(!row){
   const shared=rows.some(r=>!r.agentKey&&r.company===agent.company&&r.agent===agent.agent);
   target.innerHTML='<p class="gca-subtle">'+(shared?'No disponible: la lista suma en una sola fila los distintos códigos SAP de este nombre.':'Sin movimientos en los períodos comparados.')+'</p>';return;
 }
 const position=rows.filter(r=>r.current>row.current).length+1,share=row.participation;
 target.innerHTML=`<div class="gca-company-row"><div class="gca-company-info"><strong>Posición</strong><span class="gca-money">${position} de ${rows.length}</span></div></div>`+
  `<div class="gca-company-row"><div class="gca-company-info"><strong>Participación en la venta</strong><span class="gca-money">${share===null?'N/D':share.toFixed(2)+'%'}</span></div><div class="gca-bar-wrap"><div class="gca-bar-track"><div class="gca-bar-fill" style="width:${Math.min(100,Math.max(0,share||0))}%"></div></div></div></div>`+
  `<div class="gca-company-row"><div class="gca-company-info"><strong>Indicador</strong><span class="${indicatorClass(row.indicator)}">${row.indicator}</span></div></div>`+
  (state.company==='BOLIK'?'<p class="gca-subtle">Considera toda la venta del agente en BOLIK, no solo las familias PT elegidas.</p>':'');
}
function openAgent(key){state.profileAgent=key;render();$('#profileBack').focus();}
function closeAgent(){
 const key=state.profileAgent;state.profileAgent='';render();
 ($$('#agentTable [data-agent]').find(b=>b.dataset.agent===key)||$('#profileAgent')).focus();
}
function profileItems(kind){
  return liveData[kind].filter(r=>r.agentKey===state.profileAgent&&(state.company==='all'||r.company===state.company));
}
function profileFamilyParams(){return state.company==='BOLIK'?{familias:state.profileFamilies.join(',')}:{};}
// Detalles de clientes y productos del agente: la primera página llega con el perfil; buscar, filtrar, ordenar o paginar consulta SAP.
const profilePageSize=10;
function profileTable({id,table,view,items,cols,filter,noun}){
 const list={agent:''},el=part=>$('#'+id+part),target=$(table),wrap=target.parentElement;
 let timer,serial=0,ready=false;
 function reset(agent){Object.assign(list,{agent,search:'',filter:'',sort:'current',sortDesc:true,page:1});el('Search').value='';el('Filter').value='';}
 function params(){return {vista:view,pagina:list.page,tamano:profilePageSize,agente:state.profileAgent,buscar:list.search,[filter]:list.filter,orden:list.sort,descendente:String(list.sortDesc),...profileFamilyParams()};}
 function cancel(){serial++;clearTimeout(timer);ready=false;for(const part of ['Export','Prev','Next'])el(part).disabled=true;}
 function draw(body){target.innerHTML='<thead><tr>'+headCells(cols,list)+'</tr></thead><tbody>'+body+'</tbody>';}
 function message(text){draw('<tr><td colspan="'+cols.length+'">'+text+'</td></tr>');}
 function loading(){
   // Conserva la altura para que la página no salte mientras responde SAP.
   wrap.style.minHeight=wrap.offsetHeight+'px';cancel();message('<span class="gce-linea">Consultando…</span>');el('Info').textContent='Consultando…';target.setAttribute('aria-busy','true');
 }
 function loaded(){wrap.style.minHeight='';target.setAttribute('aria-busy','false');}
 function show(rows,count){
   const pages=Math.max(1,Math.ceil(count/profilePageSize)),page=list.page=Math.min(list.page,pages);
   loaded();ready=true;el('Export').disabled=false;
   if(rows.length)draw(rows.map(r=>'<tr>'+cols.map(col=>dataCell(r,col)).join('')+'</tr>').join(''));
   else message(list.search.trim()||list.filter.trim()?'No hay '+noun+' para estos filtros.':'Sin '+noun+' con movimientos en estos períodos.');
   el('Info').textContent=`Mostrando ${count?(page-1)*profilePageSize+1:0}–${Math.min(page*profilePageSize,count)} de ${count}`;
   el('Page').textContent=`Página ${page} de ${pages}`;el('Prev').disabled=page===1;el('Next').disabled=page===pages;
 }
 async function refresh(silent=false){
   if(!list.search.trim()&&!list.filter.trim()&&list.sort==='current'&&list.sortDesc&&list.page===1){
     const rows=profileItems(items);cancel();return show(rows,rows.length?Number(rows[0].total||rows.length):0);
   }
   loading();const current=serial;
   try{
     const data=await request('detail',params(),silent);if(current!==serial)return;
     if(Number(data.pagina)>0)list.page=Number(data.pagina);
     show(normalize(data.rows),Number(data.total||0));
   }catch(e){
     if(current!==serial)return;
     loaded();message('No fue posible cargar los '+noun+'.');el('Info').textContent='Consulta no disponible';toast(e.message);
   }
 }
 function type(key,delay){return e=>{list[key]=e.target.value;list.page=1;loading();timer=setTimeout(()=>refresh(true),delay);};}
 el('Search').oninput=type('search',250);el('Filter').oninput=type('filter',400);
 el('Clear').onclick=()=>{reset(state.profileAgent);refresh();};
 el('Prev').onclick=()=>{list.page--;refresh();};el('Next').onclick=()=>{list.page++;refresh();};
 el('Export').onclick=()=>ready?downloadExcel(params()):toast('Espere a que termine correctamente la consulta.');
 target.onclick=e=>{
   const head=e.target.closest('th[data-sort]');if(!head)return;
   list.sortDesc=list.sort===head.dataset.sort?!list.sortDesc:true;list.sort=head.dataset.sort;list.page=1;refresh();
 };
 reset('');
 // Los filtros se conservan al cambiar fechas o familias, no al cambiar de agente.
 return {list,cancel,refresh,isReady:()=>ready,open(agent){if(list.agent!==agent)reset(agent);list.page=1;}};
}
const clientTable=profileTable({id:'client',table:'#profileClientsTable',view:'clientes',items:'clientes',cols:clientColumns,filter:'producto',noun:'clientes'});
const productTable=profileTable({id:'product',table:'#profileProductsTable',view:'producto-agente',items:'producto-agente',cols:productColumns,filter:'cliente',noun:'productos'});
const profileTables=[clientTable,productTable];
function renderProfileTrend(){drawTrend('#profileTrend',liveData['agente-tendencia']);}
// Mayor y menor venta del perfil; el color se acompaña de título, ícono y signo para que también se entienda impreso.
function rankChange(r){
 const g=growth(r),chip=(tone,text,title)=>'<span class="gca-rank-chip '+tone+'" title="'+title+'">'+text+'</span>';
 if(g===null)return chip('','Sin ant.','Sin venta en el período comparable');
 if(r.previous<0)return chip('','N/D','El período comparable cerró en negativo');
 if(Math.abs(g)<.05)return chip('','0.0%',pct(g));
 return chip(g>0?'positive':'negative',g>=1e4?'&gt;9,999%':(g>0?'+':'')+g.toLocaleString('en-US',{minimumFractionDigits:1,maximumFractionDigits:1})+'%',pct(g));
}
function renderProfileRank(selector,items,low,noun,sales,empty){
 // Los centavos se muestran en toda la lista o en ninguna fila, para comparar importes de un vistazo.
 const cents=low||items.some(r=>r.current<1000),plain=n=>cents?money(n).slice(currency.length+1):(Math.round(n)||0).toLocaleString('en-US');
 const sum=total(items,'current'),share=sales>0?100*sum/sales:null;
 $(selector+'Sum').textContent=items.length?items.length+' '+(items.length===1?noun.slice(0,-1):noun)+' · '+shortMoney(sum)+(share===null||share>100.05?'':' · '+(share<.1?'<0.1':share.toFixed(1))+'% de la venta'):'';
 $(selector).innerHTML=items.length?'<table class="gca-rank-table"><thead><tr><th scope="col">#</th><th scope="col">'+(noun==='clientes'?'Cliente':'Producto')+'</th><th scope="col" class="number">Venta</th><th scope="col" class="number">Cambio</th></tr></thead><tbody>'+items.map((r,i)=>`<tr class="gca-profile-rank"><td class="gca-rank-num">${i+1}</td><td><strong title="${safe(r.name)}">${safe(r.name)}</strong><small>${safe(r.detail)}</small></td><td class="number"><b title="${money(r.current)}">${currency} ${plain(r.current)}</b><small title="Año anterior: ${money(r.previous)}">Ant. ${plain(r.previous)}</small></td><td class="number">${rankChange(r)}</td></tr>`).join('')+'</tbody></table>':'<p class="gca-subtle">'+empty+'</p>';
}
function renderProfileRanks(selector,top,low,noun,sales,detail){
 const add=r=>({...r,detail:detail(r)}),none='Sin ventas en este período.',high=top.filter(r=>r.current>0).map(add);
 renderProfileRank(selector,high,false,noun,sales,none);
 renderProfileRank(selector+'Low',low.map(add),true,noun,sales,high.length?'Todos los '+noun+' con venta'+(noun==='productos'?', sin contar bonificaciones,':'')+' ya aparecen en Mayor venta.':none);
}
function renderProfileHeading(agent){
 $('#profileToolbar').classList.toggle('has-agent',!!agent);
 $('#profileName').textContent=agent?agent.agent||agent.agentKey:'Elige un agente';
 $('#profilePeriod').textContent=agent?`${companyName(agent.company)} · código ${agent.agentCode} · ${state.from} al ${state.to}${state.company==='BOLIK'&&familyOptions?' · Familias PT: '+familyDescription(state.profileFamilies):''}`:'Consulta sus ventas, clientes y productos del período.';
}
function invalidateProfile(){
 profileSerial++;profileReady=false;$('#profileExport').disabled=true;profileTables.forEach(t=>t.cancel());
 $('#profileContent').hidden=true;profileStatus(state.profileAgent?'Consultando el perfil del agente…':'');
}
function profileStatus(text){const e=$('#profileStatus');e.textContent=text;e.hidden=!text;}
function familyDescription(codes){return (familyOptions||[]).filter(r=>codes.includes(String(r.code))).map(r=>r.name+' ('+r.code+')').join('; ');}
function renderFamilyOptions(){
 if(!$('#profileFamilyOptions').children.length)$('#profileFamilyOptions').innerHTML=(familyOptions||[]).map(r=>'<label><input type="checkbox" value="'+safe(r.code)+'"> <span>'+safe(r.name)+' <small>('+safe(r.code)+')</small></span></label>').join('');
 $$('#profileFamilyOptions input').forEach(input=>input.checked=state.profileFamilies.includes(input.value));
 $('#profileFamilyAll').disabled=false;
 $('#profileFamilyToggle').textContent=state.profileFamilies.length===(familyOptions||[]).length?'Todas las familias PT ('+state.profileFamilies.length+')':'Familias PT: '+state.profileFamilies.length+' seleccionadas';
}
async function ensureProfileFamilies(){
 $('#profileFamilyWrap').hidden=state.company!=='BOLIK';
 if(state.company!=='BOLIK')return true;
 if(familyOptions){renderFamilyOptions();return true;}
 $('#profileFamilyToggle').disabled=true;$('#profileFamilyAll').disabled=true;$('#profileFamilyRetry').hidden=true;
 $('#profileFamilyStatus').textContent='Consultando familias PT de BOLIK…';
 if(!familyPromise){
   const generation=familyGeneration;
   familyPromise=request('families').then(data=>{
     if(generation!==familyGeneration)return false;
     const rows=data.rows||[];
     if(!rows.length)throw Error('No hay familias PT con artículos en BOLIK.');
     if(rows.length>100||rows.some(r=>!/^\d{1,9}$/.test(String(r.code))))throw Error('El catálogo de familias no es válido.');
     familyOptions=rows;state.profileFamilies=rows.map(r=>String(r.code));return true;
   }).catch(e=>{
     if(generation===familyGeneration){$('#profileFamilyStatus').textContent=e.message;$('#profileFamilyRetry').hidden=false;}
     return false;
   }).finally(()=>{if(generation===familyGeneration)familyPromise=null;});
 }
 const ready=await familyPromise;
 if(ready&&state.company==='BOLIK'){
   renderFamilyOptions();$('#profileFamilyToggle').disabled=false;
   $('#profileFamilyStatus').textContent='Selecciona una o varias familias. Se usa la clasificación actual de artículos SAP en ambos períodos.';
 }
 return ready;
}
// Descarta un agente que ya no aplica a la empresa; quien solo tiene un agente entra directo a su perfil.
function syncProfileAgent(){
 const options=agentOptions();
 if(!options.some(r=>r.agentKey===state.profileAgent))state.profileAgent=accessAgents.length===1&&options.length?options[0].agentKey:'';
}
async function renderAgentProfile(){
 invalidateProfile();
 const serial=profileSerial;
 const select=$('#profileAgent');
 select.innerHTML='<option value="">Todos los agentes</option>'+agentOptions().map(r=>'<option value="'+safe(r.agentKey)+'">'+safe(r.agent+' · '+r.company+' · '+r.agentCode)+'</option>').join('');
 const key=state.profileAgent;
 const agent=agentOptions().find(r=>r.agentKey===key);
 profileTables.forEach(t=>t.open(key));renderProfileHeading(agent);
 select.value=key;$('#agentList').hidden=!!key;$('#profileActions').hidden=!key;$('#profileBack').hidden=accessAgents.length===1;
 if(!key)renderAgentList();
 if(!key||!liveLoaded){$('#profileFamilyWrap').hidden=true;if(key&&loadError)profileStatus('No fue posible cargar este perfil.');return;}
 const ready=await ensureProfileFamilies();
 if(serial!==profileSerial||key!==state.profileAgent||!inProfile())return;
 if(!ready)return profileStatus('');
 renderProfileHeading(agent);
 try{
 const data=await request('profile',{agente:key,...profileFamilyParams()});if(serial!==profileSerial||key!==state.profileAgent||!inProfile())return;
 liveData['agente-tendencia']=normalize(data.tendencia).map(r=>({...r,agentKey:key}));
 liveData.clientes=normalize(data.clientes).map(r=>({...r,agentKey:key}));liveData['producto-agente']=normalize(data.productos);profileCounts=data.conteos||[];$('#profileContent').hidden=false;profileStatus('');
 const sales=normalize(data.ventas);const current=total(sales,'current'),previous=total(sales,'previous');

 const metrics=[['▤','Venta actual',money(current),'Período seleccionado'],['▥','Venta anterior',money(previous),'Período comparable'],['↗','Crecimiento',pct(growth({current,previous})),money(current-previous)+' de diferencia'],['♧','Clientes con compras',number(total(profileCounts,'clients')),'Distintos por empresa'],['◇','Productos vendidos',number(total(profileCounts,'products')),'Distintos por empresa']];
 $('#profileKpis').innerHTML=metrics.map(([ico,label,value,sub])=>`<article class="gca-kpi"><div class="gca-kpi-head"><span class="gca-kpi-icon">${metricIcon(ico)}</span>${label}</div><div class="gca-kpi-value">${metricValue(value)}</div><div class="gca-kpi-foot">${sub}</div></article>`).join('');
 renderProfileTrend();
 renderProfilePosition(agent);
 renderProfileRanks('#profileCustomers',profileItems('clientes'),normalize(data.clientesMenor),'clientes',current,r=>r.code);
 renderProfileRanks('#profileProducts',profileItems('producto-agente'),normalize(data.productosMenor),'productos',current,r=>r.code+' · '+number(r.qtyCurrent)+(r.qtyCurrent===1?' unidad':' unidades'));
 profileTables.forEach(t=>t.refresh());
 profileReady=true;$('#profileExport').disabled=false;
}catch(e){if(serial===profileSerial){invalidateProfile();profileStatus('No fue posible cargar este perfil.');toast(e.message);}}
}
function render(){if(state.view==='agentes')syncProfileAgent();const heading=info[inProfile()?'perfil-agente':state.view];updateDetailActions();$('#exportBtn').hidden=inProfile();root.dataset.theme=state.company;$$('.gca-company-tabs button').forEach(b=>b.classList.toggle('selected',b.dataset.company===state.company));$$('.gca-nav-link').forEach(b=>{const active=b.dataset.view===state.view;b.classList.toggle('active',active);b.setAttribute('aria-current',active?'page':'false');if(active){const n=b.parentElement,r=b.getBoundingClientRect(),p=n.getBoundingClientRect();if(r.left<p.left)n.scrollLeft-=p.left-r.left;if(r.right>p.right)n.scrollLeft+=r.right-p.right;}});$('#pageTitle').textContent=heading[0];$('#pageSubtitle').textContent=heading[1];$('#dashboardView').classList.toggle('active',state.view==='dashboard');$('#agentProfileView').classList.toggle('active',state.view==='agentes');$('#detailView').classList.toggle('active',!!columns[state.view]);$('#updatedAt').textContent=updatedAt?'Actualizado: '+updatedAt:'';if(state.view==='dashboard'){renderKpis();renderTrend();renderCompanyBars();renderDonuts();renderAgents();renderProducts();renderOverview()}else if(state.view==='agentes'){renderAgentProfile()}else{populateAdvancedFilters();renderDetail()}}
// Un fallo del panel queda visible hasta que la consulta funcione; los demás avisos se retiran solos.
function toast(message){const e=$('#message');e.textContent=message;e.hidden=false;clearTimeout(toast.timer);if(message!==loadError)toast.timer=setTimeout(()=>{e.textContent=loadError;e.hidden=!loadError;},5000);}
function detailContext(){
 if(state.view==='dashboard')return '';
 return (inProfile()?[['Clientes del producto',clientTable.list.filter],['Búsqueda de clientes',clientTable.list.search],['Productos del cliente',productTable.list.filter],['Búsqueda de productos',productTable.list.search]]:[['Agente',state.agent],['Cliente',state.client],[state.view==='clientes'?'Código de cliente':'Código de producto',state.code],['Producto',state.product],['Búsqueda',state.search]])
   .filter(([,value])=>value.trim()).map(([label,value])=>label+': '+value.trim()).join(' · ');
}
function exportExcel(){
 if(!liveLoaded)return toast('Cargue los datos antes de exportar.');
 if(columns[state.view]&&!detailReady)return toast('Espere a que termine correctamente la consulta.');
 const params=detailParams();params.vista=state.view;
 if(state.view==='dashboard'){params.agente='';params.buscar='';params.cliente='';params.codigo='';params.producto='';}
 if(inProfile()){if(!profileReady)return toast('Espere a que se cargue el perfil.');Object.assign(params,{vista:'perfil-agente',agente:state.profileAgent,buscar:'',cliente:'',codigo:'',producto:'',orden:'current',descendente:'true',...profileFamilyParams()});}
 downloadExcel(params);
}
async function downloadExcel(params){try{await espera.descargar(root.dataset.excel+'?'+query(params),'K66-Analytics.xlsx');}catch(e){toast(e.message);}}
function resetDetailFilters(){clearTimeout(detailTimer);detailSerial++;detailReady=false;state.search='';state.agent='';state.client='';state.code='';state.product='';state.sort='current';state.sortDesc=true;state.page=1;for(const id of ['searchInput','agentSearch','filterClient','filterCode','filterProduct'])$('#'+id).value='';}
$$('.gca-nav-link[data-view]').forEach(b=>b.addEventListener('click',()=>{detailSerial++;state.view=b.dataset.view;state.profileAgent='';invalidateProfile();resetDetailFilters();render()}));$$('.gca-company-tabs button').forEach(b=>b.onclick=()=>{if(state.company!==b.dataset.company){familyGeneration++;familyOptions=null;familyPromise=null;state.profileFamilies=[];$('#profileFamilyWrap').hidden=true;$('#profileFamilyOptions').innerHTML='';$('#profileFamilyOptions').hidden=true;$('#profileFamilyToggle').setAttribute('aria-expanded','false');}state.company=b.dataset.company;state.page=1;loadSales()});$$('[data-goto]').forEach(b=>b.onclick=()=>{$(`.gca-nav-link[data-view="${b.dataset.goto}"]`).click()});$('#applyBtn').onclick=()=>{const from=$('#startDate').value,to=$('#endDate').value;if(!from||!to||from>to)return toast('Revisá el rango: la fecha inicial debe ser anterior o igual a la final.');state.from=from;state.to=to;state.page=1;loadSales()};$('#searchInput').oninput=e=>{state.search=e.target.value;state.page=1;scheduleDetail()};$('#prevPage').onclick=()=>{state.page--;renderDetail()};$('#nextPage').onclick=()=>{state.page++;renderDetail()};$('#exportBtn').onclick=exportExcel;$('#profileExport').onclick=exportExcel;$('#profileAgent').onchange=e=>{state.profileAgent=e.target.value;render()};$('#profileBack').onclick=closeAgent;$('#agentSearch').oninput=e=>{state.search=e.target.value;renderAgentList()};
$('#agentTable').onclick=e=>{
 const link=e.target.closest('[data-agent]'),head=e.target.closest('th[data-sort]');
 if(link)return openAgent(link.dataset.agent);
 if(head){state.sortDesc=state.sort===head.dataset.sort?!state.sortDesc:true;state.sort=head.dataset.sort;renderAgentList();}
};
for(const [id,key] of [['filterClient','client'],['filterCode','code'],['filterProduct','product']]){
 $('#'+id).addEventListener('input',e=>{state[key]=e.target.value;state.page=1;scheduleDetail(id==='filterClient'&&state.view==='productos'?400:250)});
}
$('#filterAgent').addEventListener('change',e=>{state.agent=e.target.value;state.page=1;renderDetail()});
$('#sortField').addEventListener('change',e=>{state.sort=e.target.value;state.page=1;renderDetail()});
$('#sortDirection').addEventListener('change',e=>{state.sortDesc=e.target.value==='desc';state.page=1;renderDetail()});
$('#clearFilters').onclick=()=>{resetDetailFilters();populateAdvancedFilters();renderDetail()};

const now=new Date(),date=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
state.from=date(new Date(now.getFullYear(),0,1));state.to=date(now);$('#startDate').value=state.from;$('#endDate').value=state.to;
$('#printBtn').onclick=()=>{if(!liveLoaded)return toast('Cargue los datos antes de imprimir.');if(columns[state.view]&&!detailReady)return toast('Espere a que termine correctamente la consulta.');if(inProfile()&&!profileReady)return toast('Espere a que se cargue el perfil.');if(inProfile()&&!profileTables.every(t=>t.isReady()))return toast('Espere a que termine correctamente la consulta.');$('#printContext').textContent=(state.company==='all'?'Todas las empresas':state.company)+' · '+state.from+' al '+state.to+' · Ventas netas en Q sin IVA · Excluye CL0149, OTROS y EMPLEADOS'+(inProfile()?' · Agente: '+($('#profileName').textContent||state.profileAgent):'')+(inProfile()&&state.company==='BOLIK'?' · Familias PT: '+familyDescription(state.profileFamilies):'')+(detailContext()?' · '+detailContext():'')+' · Impresión de la vista actual; las tablas muestran su página visible. Excel incluye el detalle filtrado completo.';window.print();};
$('#profileFamilyToggle').onclick=()=>{const open=$('#profileFamilyOptions').hidden;$('#profileFamilyOptions').hidden=!open;$('#profileFamilyToggle').setAttribute('aria-expanded',String(open));};
$('#profileFamilyRetry').onclick=()=>renderAgentProfile();
$('#profileFamilyAll').onclick=()=>{if(!familyOptions||state.company!=='BOLIK')return;state.profileFamilies=familyOptions.map(r=>String(r.code));clearTimeout(familyTimer);renderAgentProfile();};
$('#profileFamilyOptions').onchange=e=>{
 const input=e.target;if(input.type!=='checkbox')return;
 if(!input.checked&&state.profileFamilies.length===1){input.checked=true;toast('Mantén al menos una familia seleccionada.');return;}
 state.profileFamilies=$$('#profileFamilyOptions input:checked').map(i=>i.value);
 invalidateProfile();$('#profileFamilyToggle').textContent='Familias PT: '+state.profileFamilies.length+' seleccionadas';
 clearTimeout(familyTimer);familyTimer=setTimeout(()=>{if(state.company==='BOLIK'&&inProfile())renderAgentProfile();},150);
};
async function initializeAccess(){
 ['dashboardView','detailView','agentProfileView'].forEach(id=>$('#'+id).hidden=true);
 $('#applyBtn').disabled=true;$('#exportBtn').disabled=true;$('#profileExport').disabled=true;
 try{
   const scope=await request('scope');
   accessAgents=scope.agentes||[];
   const allowed=scope.empresas||[];
   $$('.gca-company-tabs button').forEach(b=>b.hidden=b.dataset.company!=='all'&&!allowed.includes(b.dataset.company));
   if(!scope.puedeConsultar||!accessAgents.length){
     $('#accessScope').textContent='Sin agentes válidos asignados en Usuario_Empresa. Solicite la revisión de sus vínculos.';return;
   }
   state.company=allowed.length===1?allowed[0]:'all';
   $('#accessScope').textContent=scope.alcanceTotal?'Alcance: todas las empresas y todos los agentes.':'Alcance: '+accessAgents.length+' agente(s) vinculado(s) a su usuario. “Todos” incluye únicamente sus asignaciones.'+(scope.advertencia?' '+scope.advertencia:'');
   accessReady=true;['dashboardView','detailView','agentProfileView'].forEach(id=>$('#'+id).hidden=false);render();await loadSales();
 }catch(e){$('#accessScope').textContent=e.message;toast(e.message);}
}
render();initializeAccess();

})();
