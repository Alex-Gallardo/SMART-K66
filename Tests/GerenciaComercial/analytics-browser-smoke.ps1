$ErrorActionPreference = 'Stop'
$project = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$edge = 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
if (-not (Test-Path -LiteralPath $edge)) { throw 'Se requiere Microsoft Edge para la prueba visual.' }
$taskDir = Join-Path $env:TEMP ('K66AnalyticsSmoke-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $taskDir | Out-Null
$view = Get-Content -LiteralPath (Join-Path $project 'DiamDev.Give.UI\Views\GerenciaComercial\Index.cshtml') -Raw -Encoding UTF8
$markup = $view.Substring($view.IndexOf('<div class="gca"'))
$markup = $markup.Substring(0, $markup.IndexOf('@section scripts'))
$markup = [regex]::Replace($markup, '@Url.Action\("(\w+)"\)', '/$1')
$css = ([uri](Join-Path $project 'DiamDev.Give.UI\Content\gerencia-comercial-analytics.css')).AbsoluteUri
$esperaCss = ([uri](Join-Path $project 'DiamDev.Give.UI\Content\gerencia-comercial-espera.css')).AbsoluteUri
$esperaSource = Get-Content -LiteralPath (Join-Path $project 'DiamDev.Give.UI\Scripts\App\gerencia-comercial-espera.js') -Raw -Encoding UTF8
$appSource = Get-Content -LiteralPath (Join-Path $project 'DiamDev.Give.UI\Scripts\App\gerencia-comercial-analytics.js') -Raw -Encoding UTF8
$mock = @'
<script>
window.calls=[];window.excelCalls=[];window.downloads=[];
HTMLAnchorElement.prototype.click=function(){window.downloads.push(this.download);};
window.addEventListener('error',e=>document.body.dataset.jsError=e.message);
window.addEventListener('unhandledrejection',e=>document.body.dataset.jsError=String(e.reason));
const agents=[{company:'FAES',agent:'Nombre repetido',agentKey:'FAES|1',agentCode:'1',current:150000000.25,previous:100000000.50},{company:'BOLIK',agent:'Nombre repetido',agentKey:'BOLIK|2',agentCode:'2',current:40000000,previous:80000000}];
const product={company:'FAES',agent:'Nombre repetido',agentKey:'FAES|1',code:'P1',name:'Producto <seguro>',unit:'CAJA',current:150000000.25,previous:100000000.50,qtyCurrent:3,qtyPrevious:2,participation:100,diff:50,growth:50,total:51};
window.fetch=async function(address){
 const u=new URL(address,'http://local'),isExcel=u.pathname.includes('Excel');(isExcel?window.excelCalls:window.calls).push(u);
 if(window.holdNext){window.holdNext=false;await new Promise(resolve=>window.releaseNext=resolve);}
 const counts=[{clients:11,products:13}],trend=[{company:'FAES',month:1,current:150000000.25,previous:100000000.50}];
 if(window.failNext){window.failNext=false;return {ok:false,redirected:false,json:async()=>({error:'Error de prueba'})};}
 if(isExcel)return {ok:true,redirected:false,headers:{get:()=>'attachment; filename=K66-Analytics-prueba.xlsx'},blob:async()=>new Blob(['x'])};
 let data;
 if(window.emptyNext&&u.pathname.includes('Detalle')){window.emptyNext=false;return {ok:true,redirected:false,json:async()=>({rows:[],total:0})};}
 if(u.pathname.includes('Alcance')){
   if(window.accessCase==='error')return {ok:false,redirected:false,json:async()=>({error:'No se pudieron validar los vínculos'})};
   const assigned=window.accessCase==='none'?[]:String(window.accessCase).startsWith('single')?[agents[0]]:agents;
   data={puedeConsultar:assigned.length>0,alcanceTotal:window.accessCase==='total',empresas:[...new Set(assigned.map(a=>a.company))],agentes:assigned};
 }
 else if(u.pathname.includes('Panel'))data={general:[{company:'FAES',type:'LOCAL',current:150000000.25,previous:100000000.50},{company:'BOLIK',type:'EXPORTACION',current:40000000,previous:80000000}],agentes:agents.concat(window.extraAgents||[]).filter(a=>['all',a.company].includes(u.searchParams.get('empresa'))),productos:[product],tendencia:trend,conteos:counts,actualizado:'Prueba local'};
 else if(u.pathname.includes('Familias')){
   if(window.familyFailure){window.familyFailure=false;return {ok:false,redirected:false,json:async()=>({error:'Catálogo no disponible'})};}
   data={rows:window.emptyFamilies?[]:[{code:105,name:'PT Empaques'},{code:106,name:'PT Bolsas <seguras>'}]};
 }
 else if(u.pathname.includes('Perfil')){
   if(u.searchParams.get('empresa')==='BOLIK'){
     const codes=(u.searchParams.get('familias')||'105,106').split(',');
     const products=codes.map(code=>({...product,company:'BOLIK',agentKey:'BOLIK|2',code:'P'+code,name:code==='105'?'Empaque':'Bolsa',current:code==='105'?1000:2000,previous:code==='105'?800:1500}));
     const sales={...agents[1],current:products.reduce((a,r)=>a+r.current,0),previous:products.reduce((a,r)=>a+r.previous,0)};
     data={ventas:[sales],tendencia:[{...sales,month:1}],clientes:products.map(r=>({...r,agentKey:undefined,total:products.length})),productos:products.map(r=>({...r,total:products.length})),clientesMenor:codes.map(c=>({code:'M'+c,name:'Menor '+c,current:90,previous:100})),productosMenor:codes.map(c=>({code:'N'+c,name:'Menor '+c,current:80,previous:40,qtyCurrent:1})),conteos:[{clients:codes.length+1,products:codes.length+2}]};
   }else data={ventas:[agents[0]],tendencia:trend,clientes:[{...product,code:'C1',name:'Cliente <seguro>',agentKey:undefined,total:51}],productos:[{...product,total:51}],clientesMenor:[{code:'C8',name:'Cliente menor',current:95.5,previous:382},{code:'C9',name:'Cliente <nuevo>',current:1210,previous:0},{code:'C10',name:'Cliente estable',current:2000.1,previous:2000},{code:'C11',name:'Cliente con nota',current:2500,previous:-50}],productosMenor:[],conteos:counts};
   if(window.holdProfile){window.holdProfile=false;await new Promise(resolve=>window.releaseProfile=resolve);}
 }
 else if(u.pathname.includes('Detalle')){
   const bought=(u.searchParams.get('producto')||'').trim().toUpperCase();
   if(u.searchParams.get('vista')==='clientes'&&bought)data=bought==='NO EXISTE'?{rows:[],total:0}:{rows:[{...product,code:bought==='P2'?'C2':'C1',name:'Cliente',agentKey:undefined,unit:'UN',qtyCurrent:5,qtyPrevious:2,current:50,previous:20,diff:30,growth:150}],total:31};
   else if(u.searchParams.get('vista')==='clientes')data={rows:[
     {...product,code:'C1',agent:'VARIOS AGENTES',agentKey:null,unit:'UNIDADES MIXTAS',qtyCurrent:null,qtyPrevious:null,current:160,previous:80},
     {...product,code:'C2',name:'Cliente con cero real',unit:'UN',qtyCurrent:0,qtyPrevious:0,current:0,previous:0}
   ],total:51};
   else{
     const term=(u.searchParams.get('cliente')||'').trim().toUpperCase();
     const c2=term==='C2',empty=term==='NO EXISTE';
     data=term?{rows:empty?[]:[{...product,code:c2?'P2':'P1',current:c2?50:120,qtyCurrent:c2?5:12}],total:empty?0:31}:{rows:[product],total:51};
   }
   if(u.searchParams.get('buscar')==='UNIDADES MIXTAS')data={rows:data.rows.filter(r=>r.unit==='UNIDADES MIXTAS'),total:1,pagina:1};
   if(window.shrinkPage&&Number(u.searchParams.get('pagina'))>1){window.shrinkPage=false;data={rows:[product],total:1,pagina:1};}
   if(window.holdDetail){window.holdDetail=false;await new Promise(resolve=>window.releaseDetail=resolve);}
 }
 else data={rows:[product],total:51};
 return {ok:true,redirected:false,json:async()=>data};
};
window.print=()=>{window.printCalled=true;};
</script>
'@
$smoke = @'
<script>
(async function(){
 const wait=()=>new Promise(resolve=>setTimeout(resolve,350));
 const check=(ok,message)=>{if(!ok)throw Error(message);};
 try{
 await wait();
 if(window.accessCase){
   if(window.accessCase==='none'||window.accessCase==='error'){
     check(document.querySelector('#applyBtn').disabled&&document.querySelector('#exportBtn').disabled&&document.querySelector('#dashboardView').hidden,'Sin vínculos no habilita consultas ni muestra ceros como resultados');
     check(!window.calls.some(u=>/Panel|Detalle|Perfil/.test(u.pathname)),'Sin vínculos o error no consulta fuentes');
     check(document.querySelector('#accessScope').textContent.includes(window.accessCase==='none'?'Sin agentes':'validar'),'Estado de alcance claro');
   }else if(window.accessCase==='total'){
     check(document.querySelector('#accessScope').textContent==='Alcance: todas las empresas y todos los agentes.','VerTodo identifica el alcance total');
     check(document.querySelector('#kpis').textContent.includes('190,000,000.25'),'VerTodo carga el Resumen');
     document.querySelector('[data-view="agentes"]').click();await wait();
     check(document.querySelector('#profileAgent').options.length===3&&document.querySelectorAll('#agentTable [data-agent]').length===2,'VerTodo permite elegir cualquier agente');
   }else{
     check(document.querySelector('[data-company="BOLIK"]').hidden&&document.querySelector('[data-company="GRACO"]').hidden,'Empresas ajenas ocultas');
     check(document.querySelector('[data-company="FAES"]').classList.contains('selected'),'Única empresa seleccionada');
     document.querySelector('[data-view="agentes"]').click();await wait();
     check(document.querySelector('#agentList').hidden&&document.querySelector('#profileBack').hidden&&!document.querySelector('#profileContent').hidden,'Un único agente entra directo a su perfil');
     check(document.querySelector('#profileAgent').value==='FAES|1'&&document.querySelector('#profileAgent').options.length===2,'Único agente seleccionado automáticamente');
     check(window.calls.filter(u=>u.pathname.includes('Perfil')).every(u=>u.searchParams.get('agente')==='FAES|1'&&u.searchParams.get('empresa')==='FAES'),'El perfil usa la asignación individual');
   }
   document.body.setAttribute('data-smoke','PASS');return;
 }
 check(document.querySelector('#trendChart svg'),'Gráfica inicial');
 check(getComputedStyle(document.querySelector('.gca')).color==='rgb(15, 23, 42)','Texto del tema claro');
 check(getComputedStyle(document.querySelector('.gca-kpi')).backgroundColor==='rgb(255, 255, 255)','KPI blanco');
 check(!document.querySelector('.gca .main-content,.gca .sidebar,.gca .app-shell,.gca .btn,.gca .panel,.gca .search-box'),'Clases sin colisión con el layout');
 const geometry=()=>{
 const root=document.querySelector('.gca'),main=document.querySelector('.gca-main-content'),outer=document.querySelector('#main-content');
 for(const amount of document.querySelectorAll('.gca-kpi-amount'))check(amount.scrollWidth<=amount.clientWidth+1,'Importe completo dentro del KPI');
 const a=root.getBoundingClientRect(),b=main.getBoundingClientRect(),container=document.querySelector('.app-content-container').getBoundingClientRect();
 check(getComputedStyle(main).marginLeft==='0px','Sin segundo margen de menú');
 check(Math.abs(a.left-b.left)<2,'Contenido alineado con el módulo');
 check(a.left>=container.left-1&&a.right<=container.right+1,'Módulo dentro del contenedor');
 check(document.documentElement.scrollWidth<=document.documentElement.clientWidth+1,'Sin desbordamiento de la página');
 check(parseFloat(getComputedStyle(outer).marginLeft)===(window.innerWidth<=1024?0:window.layoutCase.compact?72:248),'Menú global conserva su margen');
 const visible=[...document.querySelectorAll('.gca input:not([disabled]),.gca select:not([disabled]),.gca .gca-btn')].filter(e=>e.getClientRects().length);
 check(visible.every(e=>e.getBoundingClientRect().right<=a.right+1),'Controles dentro de su componente');
 };
 geometry();
 const decline=document.querySelector('.gca-pct-tag.negative');
 check(decline&&getComputedStyle(decline).color==='rgb(184, 62, 73)','Caídas con color rojo');
 document.querySelector('[data-view="dashboard"]').focus();check(document.activeElement.dataset.view==='dashboard','Navegación por teclado');
 check(document.querySelector('#kpis').textContent.includes('11'),'Conteos completos del servidor');
 const kpiAmounts=[...document.querySelectorAll('#kpis .gca-kpi-amount')].map(e=>e.textContent);
 check(kpiAmounts.join('|')==='190,000,000.25|180,000,000.50|9,999,999.75'&&document.querySelector('#kpis .gca-kpi-currency').textContent==='Q','Venta actual, anterior y crecimiento en Q');
 const top=document.querySelectorAll('#topAgents .gca-agent-entry');
 check(top.length===1&&top[0].textContent.includes('Q 190.00M')&&top[0].textContent.includes('1. Nombre repetido'),'Top de agentes suma por nombre entre empresas');
 check(document.querySelector('#topProducts .gca-rank-name').textContent==='Producto <seguro>','Top de productos muestra el nombre, como el original');
 check(document.querySelectorAll('.gca-nav-link').length===4&&!document.querySelector('[data-view="general"],[data-goto="general"],[data-view="perfil-agente"],[data-view="producto-agente"]'),'Venta general solo se muestra en Resumen; el perfil y sus productos, dentro de Agentes');
 const overview=[...document.querySelectorAll('#overviewTable tr')].map(tr=>[...tr.cells].map(c=>c.textContent).join('|'));
 check(overview[0]==='Empresa|Tipo|Año anterior|Año actual|Diferencia|% Diferencia|Participación','Columnas de venta general por empresa y tipo');
 check(overview[1]==='FAES / ESCOCESA|LOCAL|Q 100,000,000.50|Q 150,000,000.25|Q 49,999,999.75|+50.00%|78.95%'&&overview[2]==='BOLIK|EXPORTACION|Q 80,000,000.00|Q 40,000,000.00|Q -40,000,000.00|-50.00%|21.05%','Variación por empresa y tipo');
 check(overview[3]==='TOTAL|Q 180,000,000.50|Q 190,000,000.25|Q 9,999,999.75|+5.56%|100.00%','Variación del total');
 const overviewTable=document.querySelector('#overviewTable');
 check(window.innerWidth<1024||overviewTable.scrollWidth<=overviewTable.parentElement.clientWidth+1,'Venta general por empresa y tipo cabe completa en escritorio');
 check([...document.querySelectorAll('#overviewTable td.positive')].every(c=>getComputedStyle(c).color==='rgb(22, 114, 71)')&&getComputedStyle(document.querySelector('#overviewTable td.negative')).color==='rgb(184, 62, 73)'&&document.querySelector('.gca-total-row td.positive'),'Diferencias en verde o rojo, incluido el total');
 check(document.querySelector('.gca-page-footer #updatedAt').textContent==='Actualizado: Prueba local'&&/sin IVA.*notas de crédito.*dólares.*CL0149/.test(document.querySelector('.gca-page-footer').textContent),'Hora de actualización y criterios en el pie');
 const bar=document.querySelector('.gca-toolbar').getBoundingClientRect(),[from,to,applyBox,printBox]=['#startDate','#endDate','#applyBtn','#printBtn'].map(s=>document.querySelector(s).getBoundingClientRect()),room=document.querySelector('.gca').clientWidth;
 check(document.querySelectorAll('.gca-toolbar > *').length===4,'La barra solo contiene las fechas y los dos botones');
 check(room<=740||[from,to,applyBox,printBox].every(r=>Math.abs(r.top+r.height/2-bar.top-bar.height/2)<2),'Fechas y botones en una sola línea');
 check(room<900||(from.width+to.width)/bar.width>=.55,'Las fechas ocupan al menos el 55% de la barra');
 check(bar.right-printBox.right<24&&applyBox.right<printBox.left&&printBox.left-applyBox.right<24,'Botones juntos a la derecha');
 const waiting=()=>!!document.querySelector('.gce-espera[open]'),pause=ms=>new Promise(r=>setTimeout(r,ms));
 check(!document.querySelector('.gce-espera'),'Una respuesta rápida no muestra la ventana de carga');
 if(window.layoutCase.compact||window.innerWidth<=390){
   const applyBtn=document.querySelector('#applyBtn'),center=b=>{const r=b.getBoundingClientRect();return document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);};
   window.holdNext=true;applyBtn.focus();applyBtn.click();await pause(100);check(!waiting(),'La ventana espera un momento antes de aparecer');
   await pause(300);check(waiting(),'Aplicar filtros muestra la ventana de carga');
   const modal=document.querySelector('.gce-espera'),box=modal.getBoundingClientRect();
   check(modal.querySelector('strong').textContent==='Cargando…'&&modal.querySelector('p').textContent==='Consultando información de SAP'&&modal.querySelector('button').hidden,'Texto de la ventana de carga');
   check(getComputedStyle(modal.querySelector('.gce-spinner')).animationName==='gce-gira','Spinner en movimiento');
   check(Math.abs(box.left+box.width/2-document.documentElement.clientWidth/2)<2&&box.left>=0&&box.right<=window.innerWidth,'Ventana centrada y dentro de la pantalla');
   check(center(document.querySelector('[data-view="clientes"]'))===modal,'La ventana bloquea la pantalla mientras consulta');
   window.releaseNext();await pause(700);check(!waiting()&&document.activeElement===applyBtn,'La ventana se cierra y devuelve el foco');
   window.holdNext=window.failNext=true;applyBtn.click();await pause(400);check(waiting(),'Ventana abierta antes del error');
   const delays=[],timer=window.setTimeout;window.setTimeout=(f,ms,...rest)=>{delays.push(ms);return timer(f,ms===10000?60:ms,...rest);};
   window.releaseNext();await pause(700);
   check(!waiting()&&document.querySelector('#message').textContent==='Datos no disponibles. Error de prueba'&&!document.querySelector('#message').hidden&&!delays.includes(5000),'Un error cierra la ventana y su aviso queda fijo');
   check(document.querySelector('#updatedAt').textContent==='','Sin datos no muestra hora de actualización');
   const first=GerenciaComercialEspera.iniciar(),second=GerenciaComercialEspera.iniciar();await pause(350);
   check(waiting(),'Una sola ventana para consultas simultáneas');first();first();await pause(600);check(waiting(),'Sigue abierta hasta la última consulta');second();await pause(300);check(!waiting(),'Se cierra con la última consulta');
   window.holdNext=true;applyBtn.click();await pause(450);
   check(waiting()&&modal.querySelector('p').textContent.includes('tardando')&&!modal.querySelector('button').hidden,'Una espera larga avisa y permite continuar');
   modal.querySelector('button').click();check(!waiting(),'Continuar sin esperar cierra la ventana');
   window.releaseNext();await wait();check(!waiting()&&document.querySelector('#message').hidden&&document.querySelector('#kpis').textContent.includes('190,000,000.25'),'La consulta descartada termina y muestra sus datos');
   window.setTimeout=timer;
   window.holdNext=true;document.querySelector('#exportBtn').click();await pause(400);check(waiting()&&modal.querySelector('p').textContent==='Preparando el archivo','Excel muestra la ventana de carga');
   window.releaseNext();await pause(700);check(!waiting()&&window.downloads.at(-1)==='K66-Analytics-prueba.xlsx','Excel cierra la ventana al descargar, con el nombre del servidor');
   const saved=window.downloads.length;window.failNext=true;document.querySelector('#exportBtn').click();await wait();
   check(window.downloads.length===saved&&document.querySelector('#message').textContent==='Error de prueba'&&document.querySelector('#kpis').textContent.includes('190,000,000.25'),'Un error de Excel se avisa sin salir de la pantalla');
   document.querySelector('[data-view="clientes"]').click();await wait();
   const typed=document.querySelector('#searchInput');window.holdNext=true;typed.focus();typed.value='C';typed.dispatchEvent(new Event('input'));await pause(700);
   check(!waiting()&&document.activeElement===typed&&getComputedStyle(document.querySelector('#detailTable .gce-linea'),'::before').animationName==='gce-gira','Al escribir, el spinner va en la tabla y el campo conserva el foco');
   window.releaseNext();await wait();
   window.holdNext=true;document.querySelector('#clearFilters').click();await pause(400);check(waiting(),'Limpiar filtros muestra la ventana de carga');window.releaseNext();await pause(700);check(!waiting(),'Ventana cerrada al limpiar');
   document.querySelector('[data-view="dashboard"]').click();await wait();
 }
 const nav=v=>{document.querySelector('[data-view="'+v+'"]').click();geometry();};
 nav('clientes');await wait();document.querySelector('#detailFilters').open=true;geometry();check(document.querySelector('#filterProduct').closest('label').hidden,'Filtros no aplicables ocultos');document.querySelector('#detailFilters').open=false;
 check(document.querySelector('#detailTable').textContent.includes('Producto <seguro>'),'Texto seguro en tabla');
 check(!document.querySelector('#detailTable seguro'),'No se inyecta HTML de SAP');
 const mixed=document.querySelector('#detailTable tbody tr');
 check(mixed.cells[4].textContent==='UNIDADES MIXTAS'&&mixed.cells[3].textContent==='VARIOS AGENTES'&&mixed.cells[0].textContent==='FAES / ESCOCESA','Cliente consolidado conserva sus etiquetas');
 check(mixed.cells[5].textContent==='—'&&mixed.cells[7].textContent==='—','Cantidades nulas se muestran sin sumar unidades');
 check(document.querySelectorAll('#detailTable tbody tr')[1].cells[7].textContent==='0','Cero real se conserva como cero');
 document.querySelector('#nextPage').click();await wait();
 check(window.calls.at(-1).searchParams.get('pagina')==='2','Paginación servidor');
 const search=document.querySelector('#searchInput');search.value='CLIENTE';search.dispatchEvent(new Event('input'));await wait();
 check(window.calls.at(-1).searchParams.get('buscar')==='CLIENTE','Búsqueda servidor');
 const beforeList=window.calls.length;nav('agentes');await wait();
 const select=document.querySelector('#profileAgent'),agentList=document.querySelector('#agentList'),agentSearch=document.querySelector('#agentSearch');
 const agentTable=()=>[...document.querySelectorAll('#agentTable tr')].map(tr=>[...tr.cells].map(c=>c.textContent.replace(/ [↕↑↓]$/,'')).join('|'));
 const findAgent=text=>{agentSearch.value=text;agentSearch.dispatchEvent(new Event('input'));return agentTable().slice(1);};
 check(window.calls.length===beforeList,'La lista de agentes usa los datos ya cargados');
 check(!agentList.hidden&&document.querySelector('#profileContent').hidden&&document.querySelector('#profileActions').hidden&&!document.querySelector('#exportBtn').hidden,'Agentes abre con la lista completa');
 check(document.querySelector('#profileName').textContent==='Elige un agente'&&document.querySelector('#pageTitle').textContent==='Análisis por agente'&&document.querySelector('#agentCount').textContent==='2 agentes','Título y conteo de la lista');
 check(agentTable()[0]==='Agente|Empresa|Venta año anterior|Venta año actual|Diferencia|% Crecimiento|Indicador','Columnas de la lista de agentes');
 check(agentTable()[1]==='Nombre repetido|FAES / ESCOCESA|Q 100,000,000.50|Q 150,000,000.25|Q 49,999,999.75|+50.00%|SUBE'&&agentTable()[2]==='Nombre repetido|BOLIK|Q 80,000,000.00|Q 40,000,000.00|Q -40,000,000.00|-50.00%|BAJA','Comparación de todos los agentes');
 check(getComputedStyle(document.querySelector('#agentTable tbody td.positive')).color==='rgb(22, 114, 71)'&&getComputedStyle(document.querySelector('#agentTable tbody td.negative')).color==='rgb(184, 62, 73)','Diferencias e indicadores en verde o rojo');
 document.querySelector('#agentTable [data-sort="diff"]').click();check(agentTable()[1].includes('SUBE'),'Orden descendente por diferencia');
 document.querySelector('#agentTable [data-sort="diff"]').click();check(agentTable()[1].includes('BAJA'),'Orden ascendente por diferencia');
 check(findAgent('faes / esc').length===1&&findAgent('sube')[0].includes('FAES')&&findAgent('80000000.00')[0].includes('BOLIK')&&findAgent('no existe')[0]==='No hay resultados para esta búsqueda.','Búsqueda por empresa, indicador, importe y sin resultados');
 check(findAgent('baja').length===1&&document.querySelector('#agentCount').textContent==='1 de 2 agentes','Conteo de la búsqueda');
 const excel=id=>{document.querySelector(id).click();return window.excelCalls.at(-1).searchParams;};
 let exported=excel('#exportBtn');check(exported.get('vista')==='agentes'&&exported.get('buscar')==='baja'&&exported.get('orden')==='diff'&&exported.get('descendente')==='false'&&exported.get('agente')==='','Excel de la lista conserva búsqueda y orden');
 document.querySelector('#printBtn').click();check(document.querySelector('#printContext').textContent.includes('Búsqueda: baja'),'Impresión de la lista identifica la búsqueda');
 document.querySelector('#agentTable [data-agent="BOLIK|2"]').click();
 check(!document.querySelector('#profileStatus').hidden&&agentList.hidden,'Aviso mientras se consulta el perfil');await wait();geometry();
 check(window.calls.at(-1).searchParams.get('agente')==='BOLIK|2'&&select.value==='BOLIK|2'&&!document.querySelector('#profileContent').hidden&&document.querySelector('#profileStatus').hidden&&document.querySelector('#exportBtn').hidden&&!document.querySelector('#profileActions').hidden&&!document.querySelector('#profileBack').hidden,'La lista abre el perfil del agente');
 check(document.activeElement.id==='profileBack'&&document.querySelector('#pageTitle').textContent==='Perfil comercial del agente','El foco pasa al perfil');
 check(document.querySelector('#profilePeriod').textContent.startsWith('BOLIK · código 2 · '),'El perfil identifica empresa y código');
 const position=document.querySelector('#profilePosition').textContent;
 check(position.includes('2 de 2')&&position.includes('21.05%')&&position.includes('BAJA')&&document.querySelector('#profilePositionScope').textContent.includes('todas las empresas'),'Posición, participación e indicador del agente');
 exported=excel('#profileExport');check(exported.get('vista')==='perfil-agente'&&exported.get('agente')==='BOLIK|2'&&exported.get('buscar')===''&&exported.get('orden')==='current'&&exported.get('descendente')==='true','Excel del perfil no hereda la búsqueda ni el orden de la lista');
 document.querySelector('#profileBack').click();
 check(!agentList.hidden&&select.value===''&&agentSearch.value==='baja'&&agentTable().length===2&&document.activeElement.dataset.agent==='BOLIK|2','Volver conserva la búsqueda y el foco de la lista');
 window.extraAgents=[{company:'GRACO',agent:'Varios <códigos>',agentKey:null,agentCode:null,current:10,previous:0}];document.querySelector('#applyBtn').click();await wait();
 const sharedRow=findAgent('varios')[0];check(sharedRow.includes('Varios <códigos> Varios códigos SAP')&&sharedRow.endsWith('|Q 10.00|—|SUBE')&&document.querySelectorAll('#agentTable [data-agent]').length===0&&!document.querySelector('#agentTable códigos'),'Un nombre con varios códigos no abre un perfil');
 window.extraAgents=null;document.querySelector('#applyBtn').click();await wait();
 window.failNext=true;document.querySelector('#applyBtn').click();await wait();check(agentTable()[1]==='No fue posible cargar los agentes.'&&document.querySelector('#exportBtn').disabled,'Error de carga visible en la lista');
 document.querySelector('#applyBtn').click();await wait();
 nav('agentes');await wait();check(agentSearch.value===''&&agentTable().length===3,'La pestaña muestra otra vez la lista completa');
 check(select.options.length===3,'Agentes con mismo nombre conservan identidad');
 select.value='FAES|1';select.dispatchEvent(new Event('change'));await wait();
 check(window.calls.at(-1).searchParams.get('agente')==='FAES|1','Perfil por código y empresa');
 check(document.querySelector('#profileKpis').textContent.includes('13'),'Perfil con conteos completos');geometry();
 check(document.querySelector('#profilePosition').textContent.includes('1 de 2')&&document.querySelector('#profilePosition').textContent.includes('78.95%'),'Posición del agente elegido en el selector');
 const productTable=()=>[...document.querySelectorAll('#profileProductsTable tr')].map(tr=>[...tr.cells].map(c=>c.textContent.replace(/ [↕↑↓]$/,'')).join('|'));
 const productCalls=()=>window.calls.filter(u=>u.pathname.includes('Detalle')&&u.searchParams.get('vista')==='producto-agente');
 const profileCalls=()=>window.calls.filter(u=>u.pathname.includes('Perfil')).length,lastProduct=k=>productCalls().at(-1).searchParams.get(k);
 const typeProduct=(id,text)=>{const input=document.querySelector(id);input.value=text;input.dispatchEvent(new Event('input'));},debounce=()=>new Promise(r=>setTimeout(r,550));
 const productInfo=()=>document.querySelector('#productInfo').textContent,productPage=()=>document.querySelector('#productPage').textContent,productExport=document.querySelector('#productExport');
 check(productCalls().length===0,'Abrir el perfil no agrega consultas de productos');
 check(productTable()[0]==='Código|Producto|Unid. anterior|Venta año anterior|Unid. actual|Venta año actual|Diferencia|% Diferencia','Columnas del detalle de productos');
 check(productTable()[1]==='P1|Producto <seguro>|2|Q 100,000,000.50|3|Q 150,000,000.25|Q 50.00|+50.00%'&&!document.querySelector('#profileProductsTable seguro'),'Primera página de productos con texto seguro');
 check(productInfo()==='Mostrando 1–10 de 51'&&productPage()==='Página 1 de 6'&&document.querySelector('#productPrev').disabled&&!document.querySelector('#productNext').disabled&&!productExport.disabled,'Conteo y paginador de productos');
 const ranking=id=>[...document.querySelectorAll(id+' .gca-profile-rank')].map(r=>[r.querySelector('.gca-rank-num'),r.querySelector('strong'),r.querySelector('small'),r.querySelector('b'),r.querySelector('b+small'),r.querySelector('.gca-rank-chip')].map(e=>e.textContent).join('|'));
 const rankSum=id=>document.querySelector(id+'Sum').textContent;
 const colorOf=id=>getComputedStyle(document.querySelector(id)).color;
 check(ranking('#profileCustomers').join()==='1|Cliente <seguro>|C1|Q 150,000,000|Ant. 100,000,001|+50.0%'&&ranking('#profileProducts').join()==='1|Producto <seguro>|P1 · 3 unidades|Q 150,000,000|Ant. 100,000,001|+50.0%','Mayor venta de clientes y productos');
 check(ranking('#profileCustomersLow').join(';')==='1|Cliente menor|C8|Q 95.50|Ant. 382.00|-75.0%;2|Cliente <nuevo>|C9|Q 1,210.00|Ant. 0.00|Sin ant.;3|Cliente estable|C10|Q 2,000.10|Ant. 2,000.00|0.0%;4|Cliente con nota|C11|Q 2,500.00|Ant. -50.00|N/D'&&!document.querySelector('#profileCustomersLow nuevo'),'Menor venta de clientes con texto seguro y sin variación inventada');
 check(rankSum('#profileCustomers')==='1 cliente · Q 150.00M · 100.0% de la venta'&&rankSum('#profileProducts')==='1 producto · Q 150.00M · 100.0% de la venta'&&rankSum('#profileCustomersLow')==='4 clientes · Q 5.8K · <0.1% de la venta'&&rankSum('#profileProductsLow')==='','Suma de cada lista y su parte de la venta del agente');
 check(document.querySelector('#profileProductsLow').textContent==='Todos los productos con venta, sin contar bonificaciones, ya aparecen en Mayor venta.','Menor venta sin repetir los de mayor venta');
 check(colorOf('#profileCustomers .gca-rank-num')==='rgb(22, 114, 71)'&&colorOf('#profileCustomersLow .gca-rank-num')==='rgb(138, 87, 0)'&&colorOf('#profileCustomersLow .gca-rank-chip.negative')==='rgb(184, 62, 73)'&&colorOf('#profileCustomers .gca-rank-chip.positive')==='rgb(22, 114, 71)'&&[...document.querySelectorAll('#profileCustomersLow .gca-rank-chip')].slice(1).every(e=>getComputedStyle(e).color==='rgb(82, 102, 122)'),'Colores de mayor venta, menor venta y variación');
 check(document.querySelector('#profileCustomers').getBoundingClientRect().top===document.querySelector('#profileCustomersLow').getBoundingClientRect().top||window.innerWidth<700||window.layoutCase.zoom>100,'Mayor y menor venta alineadas');
 const edges=[...document.querySelectorAll('#profileCustomersLow .gca-profile-rank')].map(r=>[r.querySelector('b').getBoundingClientRect().right,r.querySelector('.gca-rank-chip').getBoundingClientRect().right,r.getBoundingClientRect().height]);
 check(edges.every(e=>e.every((v,i)=>Math.abs(v-edges[0][i])<1)),'Importes y cambios alineados en filas iguales');
 check([...document.querySelectorAll('.gca-profile-rank :is(b,b+small)')].every(e=>e.scrollWidth<=e.clientWidth+1),'Importes completos en los rankings');
 const box=e=>{const s=getComputedStyle(e);return [s.backgroundColor,s.borderTopWidth,s.borderTopColor,s.borderRadius,s.boxShadow,s.padding].join('|');},sections=[...document.querySelectorAll('.gca-profile-section')];
 check(sections.length===2&&sections.every(s=>{const t=document.getElementById(s.getAttribute('aria-labelledby')),a=s.getBoundingClientRect(),b=t.getBoundingClientRect();return box(s)===box(document.querySelector('.gca-profile-position'))&&s.contains(t)&&b.left>a.left+10&&b.top>a.top+10;}),'Clientes y Productos dentro de su caja, con el estilo de las demás');
 check(sections.every(s=>{const c=getComputedStyle(s);return Math.abs(s.querySelector('.gca-profile-detail .gca-table-scroll').offsetWidth-(s.clientWidth-parseFloat(c.paddingLeft)-parseFloat(c.paddingRight)))<=1;}),'Tablas de detalle con todo el ancho de la caja');
 const desktop=window.innerWidth>=1024&&window.layoutCase.zoom===100,middle=e=>{const r=e.getBoundingClientRect();return (r.top+r.bottom)/2;};
 check(!desktop||['client','product'].every(id=>['Filter','Clear','Export'].every(k=>Math.abs(middle(document.querySelector('#'+id+k))-middle(document.querySelector('#'+id+'Search')))<2)),'Filtros y Excel de cada detalle en una sola línea');
 const positionCard=document.querySelector('.gca-profile-position').getBoundingClientRect(),positionRow=document.querySelector('#profilePosition .gca-company-row:last-child').getBoundingClientRect();
 check(positionCard.bottom-positionRow.bottom<20,'Posición ocupa toda su tarjeta');
 const profileOrder=['#profileKpis','#profileTrend','#profileCustomers','#profileCustomersLow','#profileClientsTable','#profileProducts','#profileProductsLow','#profileProductsTable'].map(id=>document.querySelector(id));
 check(profileOrder.every((e,i)=>!i||profileOrder[i-1].compareDocumentPosition(e)&Node.DOCUMENT_POSITION_FOLLOWING),'Perfil ordenado por clientes y productos');
 const kpiGrid=document.querySelector('#profileKpis').getBoundingClientRect(),kpiCards=[...document.querySelectorAll('#profileKpis .gca-kpi')].map(e=>e.getBoundingClientRect());
 check(Math.abs(kpiCards[4].right-kpiGrid.right)<2&&(!desktop||kpiCards.every(r=>Math.abs(r.top-kpiCards[0].top)<2)),'Indicadores sin huecos y en una fila en escritorio');
 check(document.querySelector('#profileName').textContent==='Nombre repetido'&&document.querySelector('#profilePeriod').textContent.startsWith('FAES / ESCOCESA · código 1 · '),'Encabezado único con el agente elegido');
 const profilesBefore=profileCalls(),ranksBefore=document.querySelector('#profileCustomersLow').innerHTML+document.querySelector('#profileProducts').innerHTML;
 document.querySelector('#productNext').click();await wait();
 check(lastProduct('pagina')==='2'&&lastProduct('tamano')==='10'&&lastProduct('agente')==='FAES|1'&&lastProduct('orden')==='current'&&!productCalls().at(-1).searchParams.has('familias')&&productInfo()==='Mostrando 11–20 de 51','Página siguiente del agente');
 document.querySelector('#profileProductsTable [data-sort="qtyCurrent"]').click();await wait();
 check(lastProduct('orden')==='qtyCurrent'&&lastProduct('descendente')==='true'&&lastProduct('pagina')==='1','Ordenar abarca todos los productos y vuelve a la primera página');
 document.querySelector('#profileProductsTable [data-sort="qtyCurrent"]').click();await wait();check(lastProduct('descendente')==='false','Segundo clic invierte el orden');
 typeProduct('#productSearch','P1');check(productExport.disabled&&productTable()[1]==='Consultando…','Acciones bloqueadas durante la búsqueda de productos');await wait();
 check(lastProduct('buscar')==='P1'&&lastProduct('orden')==='qtyCurrent'&&!productExport.disabled,'Búsqueda de productos en servidor');
 const beforeTyping=productCalls().length;typeProduct('#productFilter','C');await new Promise(r=>setTimeout(r,100));typeProduct('#productFilter','C2');await debounce();
 check(productCalls().length===beforeTyping+1&&lastProduct('cliente')==='C2'&&lastProduct('buscar')==='P1'&&productTable()[1].startsWith('P2|')&&productInfo()==='Mostrando 1–10 de 31','Cliente y búsqueda se combinan en una consulta');
 check(profileCalls()===profilesBefore,'La tabla de productos no vuelve a consultar el perfil');geometry();
 exported=excel('#productExport');check(exported.get('vista')==='producto-agente'&&exported.get('agente')==='FAES|1'&&exported.get('cliente')==='C2'&&exported.get('buscar')==='P1'&&exported.get('orden')==='qtyCurrent'&&exported.get('descendente')==='false','Excel de productos conserva filtros y orden');
 exported=excel('#profileExport');check(exported.get('vista')==='perfil-agente'&&exported.get('cliente')===''&&exported.get('buscar')==='','Excel del perfil no hereda los filtros de productos');
 document.querySelector('#printBtn').click();check(document.querySelector('#printContext').textContent.includes('Productos del cliente: C2 · Búsqueda de productos: P1'),'Impresión identifica los filtros de productos');
 window.holdDetail=true;typeProduct('#productFilter','C1');await debounce();check(productExport.disabled,'Consulta pendiente bloquea el Excel de productos');
 typeProduct('#productFilter','C2');await debounce();window.releaseDetail();await wait();check(productTable()[1].startsWith('P2|'),'Respuesta atrasada no reemplaza los productos recientes');
 window.failNext=true;typeProduct('#productFilter','ERROR');await debounce();
 check(productTable()[1]==='No fue posible cargar los productos.'&&productExport.disabled&&productInfo()==='Consulta no disponible'&&!document.querySelector('#profileContent').hidden,'Error de productos no oculta el perfil');
 typeProduct('#productFilter','NO EXISTE');await debounce();check(productTable()[1]==='No hay productos para estos filtros.'&&document.querySelector('#productNext').disabled&&productInfo()==='Mostrando 0–0 de 0','Filtro sin productos');
 const beforeClear=productCalls().length;document.querySelector('#productClear').click();
 check(document.querySelector('#productSearch').value===''&&document.querySelector('#productFilter').value===''&&productInfo()==='Mostrando 1–10 de 51'&&productCalls().length===beforeClear,'Limpiar restaura la primera página sin otra consulta');
 window.shrinkPage=true;document.querySelector('#productNext').click();await wait();check(productPage()==='Página 1 de 1'&&productInfo()==='Mostrando 1–1 de 1','Paginador de productos adopta la página corregida por servidor');
 typeProduct('#productFilter','PENDIENTE');nav('dashboard');await debounce();check(productCalls().every(u=>u.searchParams.get('cliente')!=='PENDIENTE'),'Cambiar vista cancela la consulta diferida de productos');
 nav('agentes');select.value='FAES|1';select.dispatchEvent(new Event('change'));await wait();check(document.querySelector('#productFilter').value===''&&productInfo()==='Mostrando 1–10 de 51','Volver a un agente empieza sin filtros de productos');
 const clientTable=()=>[...document.querySelectorAll('#profileClientsTable tr')].map(tr=>[...tr.cells].map(c=>c.textContent.replace(/ [↕↑↓]$/,'')).join('|'));
 const clientCalls=()=>window.calls.filter(u=>u.pathname.includes('Detalle')&&u.searchParams.get('vista')==='clientes'&&u.searchParams.get('agente')),lastClient=k=>clientCalls().at(-1).searchParams.get(k);
 const clientInfo=()=>document.querySelector('#clientInfo').textContent,clientExport=document.querySelector('#clientExport');
 check(clientCalls().length===0,'Abrir el perfil no agrega consultas de clientes');
 check(clientTable()[0]==='Código|Cliente|Unidad|Unid. anterior|Venta año anterior|Unid. actual|Venta año actual|Diferencia|% Diferencia','Columnas del detalle de clientes');
 check(clientTable()[1]==='C1|Cliente <seguro>|CAJA|2|Q 100,000,000.50|3|Q 150,000,000.25|Q 50.00|+50.00%'&&!document.querySelector('#profileClientsTable seguro')&&document.querySelectorAll('#profileCustomers .gca-profile-rank').length===1,'Primera página y Top 10 de clientes con texto seguro');
 check(clientInfo()==='Mostrando 1–10 de 51'&&document.querySelector('#clientPage').textContent==='Página 1 de 6'&&document.querySelector('#clientPrev').disabled&&!document.querySelector('#clientNext').disabled&&!clientExport.disabled,'Conteo y paginador de clientes');
 const productsBefore=productCalls().length,profilesForClients=profileCalls();
 document.querySelector('#clientNext').click();await wait();
 check(lastClient('pagina')==='2'&&lastClient('tamano')==='10'&&lastClient('agente')==='FAES|1'&&!clientCalls().at(-1).searchParams.has('familias'),'Página siguiente de clientes del agente');
 document.querySelector('#profileClientsTable [data-sort="diff"]').click();document.querySelector('#profileClientsTable [data-sort="diff"]').click();await wait();
 check(lastClient('orden')==='diff'&&lastClient('descendente')==='false'&&lastClient('pagina')==='1','Orden de clientes por la mayor caída');
 typeProduct('#clientSearch','UNIDADES MIXTAS');check(clientExport.disabled&&!productExport.disabled,'Buscar clientes solo bloquea su propio Excel');await wait();
 check(lastClient('buscar')==='UNIDADES MIXTAS'&&clientTable()[1].includes('|UNIDADES MIXTAS|—|Q 80.00|—|Q 160.00|'),'Unidades mixtas del agente sin cantidades sumadas');
 const beforeProduct=clientCalls().length;typeProduct('#clientSearch','C2');typeProduct('#clientFilter','P');await new Promise(r=>setTimeout(r,100));typeProduct('#clientFilter','P2');await debounce();
 check(clientCalls().length===beforeProduct+1&&lastClient('producto')==='P2'&&lastClient('buscar')==='C2'&&clientTable()[1].startsWith('C2|Cliente|UN|2|')&&clientInfo()==='Mostrando 1–10 de 31','Producto comprado y búsqueda se combinan en una consulta');
 check(productCalls().length===productsBefore&&profileCalls()===profilesForClients&&productInfo()==='Mostrando 1–10 de 51','La tabla de clientes no consulta ni altera productos y perfil');geometry();
 exported=excel('#clientExport');check(exported.get('vista')==='clientes'&&exported.get('agente')==='FAES|1'&&exported.get('producto')==='P2'&&exported.get('buscar')==='C2'&&exported.get('orden')==='diff'&&exported.get('descendente')==='false','Excel de clientes conserva filtros y orden');
 exported=excel('#profileExport');check(exported.get('vista')==='perfil-agente'&&exported.get('producto')===''&&exported.get('buscar')==='','Excel del perfil no hereda los filtros de clientes');
 document.querySelector('#printBtn').click();check(document.querySelector('#printContext').textContent.includes('Clientes del producto: P2 · Búsqueda de clientes: C2')&&!document.querySelector('#printContext').textContent.includes('Productos del cliente'),'Impresión identifica los filtros de clientes');
 window.failNext=true;typeProduct('#clientFilter','ERROR');await debounce();window.printCalled=false;document.querySelector('#printBtn').click();
 check(clientTable()[1]==='No fue posible cargar los clientes.'&&clientExport.disabled&&!productExport.disabled&&!window.printCalled&&productTable()[1].startsWith('P1|'),'Error de clientes no afecta a productos y bloquea la impresión');
 typeProduct('#clientFilter','NO EXISTE');await debounce();check(clientTable()[1]==='No hay clientes para estos filtros.'&&clientInfo()==='Mostrando 0–0 de 0','Filtro sin clientes');
 const beforeClientClear=clientCalls().length;document.querySelector('#clientClear').click();
 check(document.querySelector('#clientSearch').value===''&&document.querySelector('#clientFilter').value===''&&clientInfo()==='Mostrando 1–10 de 51'&&clientCalls().length===beforeClientClear,'Limpiar restaura los clientes sin otra consulta');
 check(document.querySelector('#profileCustomersLow').innerHTML+document.querySelector('#profileProducts').innerHTML===ranksBefore,'Los filtros de las tablas no cambian los rankings');
 check(document.querySelector('#profileFamilyWrap').hidden,'FAES no presenta familias');
 document.querySelector('[data-company="BOLIK"]').click();await wait();nav('agentes');await wait();
 check(agentTable().length===2&&document.querySelector('#profileFamilyWrap').hidden&&document.querySelector('#agentHint').textContent.includes('familias PT'),'La lista de BOLIK advierte la diferencia por familias PT');
 select.value='BOLIK|2';select.dispatchEvent(new Event('change'));await wait();
 check(!document.querySelector('#profileFamilyWrap').hidden,'Familias solo en perfil BOLIK');
 check(document.querySelectorAll('#profileFamilyOptions input:checked').length===2,'Todas las PT seleccionadas inicialmente');
 check(document.querySelector('#profilePosition').textContent.includes('no solo las familias PT'),'La posición aclara que no depende de las familias');
 check(!document.querySelector('#profileFamilyOptions seguras'),'Nombres de familia se muestran como texto seguro');
 check(window.calls.at(-1).searchParams.get('familias')==='105,106','Perfil consulta todas las PT');
 check(document.querySelector('#profileKpis .gca-kpi-amount').textContent==='3,000.00','KPI usa ventas filtradas del perfil y no resumen global');
 document.querySelector('#profileFamilyToggle').click();geometry();
 const family=code=>document.querySelector('#profileFamilyOptions input[value="'+code+'"]');
 family('106').click();await wait();
 check(window.calls.at(-1).searchParams.get('familias')==='105','Cambio de familia enviado');
 check(document.querySelector('#profileKpis .gca-kpi-amount').textContent==='1,000.00','Ventas recalculadas');
 check(productTable().length===2&&productTable()[1].startsWith('P105|')&&productInfo()==='Mostrando 1–1 de 1'&&clientTable().length===2&&clientTable()[1].startsWith('P105|'),'Detalles filtrados por familia');
 check(document.querySelector('#profileTrend svg').textContent.includes('1,000'),'Tendencia filtrada');
 check(document.querySelectorAll('#profileCustomers .gca-profile-rank').length===1,'Ranking de clientes filtrado');
 check(ranking('#profileCustomersLow').join()==='1|Menor 105|M105|Q 90.00|Ant. 100.00|-10.0%'&&ranking('#profileProductsLow').join()==='1|Menor 105|N105 · 1 unidad|Q 80.00|Ant. 40.00|+100.0%','Menor venta filtrada por familia');
 check(document.querySelectorAll('#profileKpis .gca-kpi-value')[3].textContent==='2','Conteo de clientes filtrado');
 family('105').click();await wait();check(family('105').checked,'No permite desmarcar última familia');
 document.querySelector('#printBtn').click();check(document.querySelector('#printContext').textContent.includes('PT Empaques (105)')&&!document.querySelector('#printContext').textContent.includes('PT Bolsas'),'Impresión identifica familias seleccionadas');
 window.holdProfile=true;family('106').click();await wait();
 check(document.querySelector('#profileExport').disabled,'Exportación bloqueada durante consulta');
 family('106').click();await wait();window.releaseProfile();await wait();
 check(document.querySelector('#profileKpis .gca-kpi-amount').textContent==='1,000.00','Respuesta anterior no reemplaza última selección');
 document.querySelector('#profileFamilyAll').click();await wait();check(document.querySelectorAll('#profileFamilyOptions input:checked').length===2,'Seleccionar todas restaura familias');
 family('106').click();await wait();geometry();
 typeProduct('#productFilter','C1');await debounce();
 check(lastProduct('cliente')==='C1'&&lastProduct('familias')==='105','Cliente y familias PT se combinan');
 document.querySelector('#productNext').click();await wait();check(lastProduct('familias')==='105'&&lastProduct('pagina')==='2','Página conserva familias');
 exported=excel('#productExport');check(exported.get('familias')==='105'&&exported.get('cliente')==='C1','Excel de productos conserva familias');
 typeProduct('#clientFilter','P2');await debounce();exported=excel('#clientExport');
 check(lastClient('producto')==='P2'&&lastClient('familias')==='105'&&exported.get('familias')==='105'&&exported.get('producto')==='P2','Clientes y su Excel conservan familias');
 family('106').click();await debounce();await wait();check(lastProduct('familias')==='105,106'&&lastProduct('cliente')==='C1'&&lastProduct('pagina')==='1'&&lastClient('familias')==='105,106'&&lastClient('producto')==='P2','Cambiar familias conserva los filtros y vuelve a la primera página');
 document.querySelector('#productClear').click();document.querySelector('#clientClear').click();check(productInfo()==='Mostrando 1–2 de 2'&&clientInfo()==='Mostrando 1–2 de 2','Limpiar filtros conserva las familias elegidas');
 document.querySelector('[data-company="FAES"]').click();await wait();nav('agentes');await wait();
 check(document.querySelector('#profileFamilyWrap').hidden,'Cambio de empresa elimina familias');
 document.querySelector('[data-company="BOLIK"]').click();await wait();
 document.querySelector('[data-company="FAES"]').click();await wait();
 window.familyFailure=true;document.querySelector('[data-company="BOLIK"]').click();await wait();
 window.familyFailure=true;select.value='BOLIK|2';select.dispatchEvent(new Event('change'));await wait();
 check(document.querySelector('#profileExport').disabled&&document.querySelector('#profileContent').hidden,'Error de catálogo bloquea perfil');
 check(document.querySelector('#profileFamilyStatus').textContent==='Catálogo no disponible'&&document.querySelector('#profileStatus').hidden,'Error persistente en familias');
 window.familyFailure=false;window.emptyFamilies=true;document.querySelector('#profileFamilyRetry').click();await wait();
 check(document.querySelector('#profileFamilyStatus').textContent.includes('No hay familias')&&document.querySelector('#profileExport').disabled,'Catálogo vacío no produce resultados completos');
 window.emptyFamilies=false;document.querySelector('#profileFamilyRetry').click();await wait();
 check(!document.querySelector('#profileExport').disabled,'Reintentar recupera catálogo y perfil');
 document.querySelector('[data-company="all"]').click();await wait();check(document.querySelector('#profileFamilyWrap').hidden,'Todas no usa filtro PT');
 check(window.calls.filter(u=>u.pathname.includes('Perfil')&&u.searchParams.get('empresa')==='BOLIK').every(u=>u.searchParams.get('familias')),'Ningún perfil BOLIK se consulta sin selección de familias');
 check(!document.querySelector('#currency,#coverage')&&window.calls.every(u=>!u.searchParams.has('moneda')&&!u.searchParams.has('origen')),'Sin filtros de moneda ni cobertura, como el original');
 const apply=document.querySelector('#applyBtn');
 window.emptyNext=true;nav('productos');await wait();check(document.querySelector('#detailTable').textContent.includes('No hay resultados'),'Estado vacío claro');check(document.querySelector('#nextPage').disabled,'Paginación vacía deshabilitada');
 window.failNext=true;apply.click();await wait();check(document.querySelector('#exportBtn').disabled,'Exportación deshabilitada si falla la consulta');check(document.querySelector('#message').textContent.startsWith('Datos no disponibles')&&!document.querySelector('#message').hidden,'Error persistente visible');
 apply.click();await wait();
 check(document.querySelector('#message').hidden,'Aviso anterior se limpia al recuperar datos');
 nav('clientes');await wait();
 check(document.querySelector('#detailFilters').open,'Clientes abre los filtros aplicables');
 check(document.querySelector('#filterCodeLabel').textContent==='Código de cliente','Código tiene etiqueta contextual');
 const broadSearch=document.querySelector('#searchInput');broadSearch.value='UNIDADES MIXTAS';broadSearch.dispatchEvent(new Event('input'));await wait();
 check(window.calls.at(-1).searchParams.get('buscar')==='UNIDADES MIXTAS'&&document.querySelector('#rowCount').textContent==='1 registros','Búsqueda de columnas viaja al servidor');
 document.querySelector('#printBtn').click();check(document.querySelector('#printContext').textContent.includes('Búsqueda: UNIDADES MIXTAS'),'Impresión identifica la búsqueda');
 const clientCode=document.querySelector('#filterCode');clientCode.value='C1';clientCode.dispatchEvent(new Event('input'));await wait();
 check(window.calls.at(-1).searchParams.get('codigo')==='C1'&&window.calls.at(-1).searchParams.get('buscar')==='UNIDADES MIXTAS','Código y búsqueda se combinan');
 document.querySelector('#clearFilters').click();await wait();check(window.calls.at(-1).searchParams.get('buscar')===''&&window.calls.at(-1).searchParams.get('codigo')==='','Limpiar elimina todos los criterios');
 nav('productos');await wait();
 check(document.querySelector('#detailFilters').open&&document.querySelector('#filterCodeLabel').textContent==='Código de producto','Productos conserva filtros abiertos y etiqueta propia');
 window.shrinkPage=true;document.querySelector('#nextPage').click();await wait();
 check(document.querySelector('#pageIndicator').textContent==='Página 1 de 1'&&document.querySelector('#tableInfo').textContent==='Mostrando 1–1 de 1','Paginador adopta la página corregida por servidor');
 nav('clientes');await wait();document.querySelector('#filterAgent').value='FAES|1';document.querySelector('#filterAgent').dispatchEvent(new Event('change'));await wait();
 document.querySelector('[data-company="BOLIK"]').click();await wait();
 check(window.calls.at(-1).searchParams.get('empresa')==='BOLIK'&&window.calls.at(-1).searchParams.get('agente')===''&&document.querySelector('#filterAgent').value==='','Cambio de empresa limpia agente no aplicable');
 document.querySelector('[data-company="all"]').click();await wait();
 nav('dashboard');await wait();const dashboardBefore=document.querySelector('#kpis').textContent;
 nav('productos');await wait();
 const clientFilter=document.querySelector('#filterClient');
 check(!clientFilter.disabled&&!clientFilter.closest('label').hidden,'Productos habilita código o razón social');
 const detailCount=()=>window.calls.filter(u=>u.pathname.includes('Detalle')).length;
 const beforeClient=detailCount();
 clientFilter.value='C1';clientFilter.dispatchEvent(new Event('input'));
 check(document.querySelector('#exportBtn').disabled&&document.querySelector('#printBtn').disabled,'Acciones bloqueadas durante debounce');
 await new Promise(r=>setTimeout(r,100));clientFilter.value='Cliente Alfa';clientFilter.dispatchEvent(new Event('input'));
 await new Promise(r=>setTimeout(r,550));
 check(detailCount()===beforeClient+1,'Una consulta después de la pausa de escritura');
 check(window.calls.at(-1).searchParams.get('cliente')==='Cliente Alfa','Razón social enviada a SAP');
 check(document.querySelector('#detailTable').textContent.includes('120.00'),'Resultado de cliente visible');
 document.querySelector('#printBtn').click();check(document.querySelector('#printContext').textContent.includes('Cliente: Cliente Alfa'),'Impresión identifica filtro de cliente');
 window.holdDetail=true;clientFilter.value='C1';clientFilter.dispatchEvent(new Event('input'));await new Promise(r=>setTimeout(r,550));
 check(!waiting(),'Filtrar por cliente al escribir no muestra la ventana de carga');
 check(document.querySelector('#exportBtn').disabled,'Consulta pendiente bloquea Excel');
 clientFilter.value='C2';clientFilter.dispatchEvent(new Event('input'));await new Promise(r=>setTimeout(r,550));
 window.releaseDetail();await wait();
 check(window.calls.at(-1).searchParams.get('cliente')==='C2'&&document.querySelector('#detailTable').textContent.includes('50.00'),'Respuesta atrasada no reemplaza el cliente más reciente');
 document.querySelector('#nextPage').click();await wait();
 check(window.calls.at(-1).searchParams.get('cliente')==='C2'&&window.calls.at(-1).searchParams.get('pagina')==='2','Paginación conserva filtro de cliente');
 window.failNext=true;clientFilter.value='ERROR';clientFilter.dispatchEvent(new Event('input'));await new Promise(r=>setTimeout(r,550));
 check(document.querySelector('#rowCount').textContent==='Consulta no disponible'&&document.querySelector('#exportBtn').disabled&&document.querySelector('#printBtn').disabled,'Error no recupera productos sin filtrar');
 clientFilter.value='NO EXISTE';clientFilter.dispatchEvent(new Event('input'));await new Promise(r=>setTimeout(r,550));
 check(document.querySelector('#detailTable').textContent.includes('No hay resultados'),'Cliente sin productos muestra estado vacío');
 document.querySelector('#clearFilters').click();await wait();
 check(window.calls.at(-1).searchParams.get('cliente')==='','Limpiar filtros restaura conjunto');
 const beforeNavigation=detailCount();clientFilter.value='PENDIENTE';clientFilter.dispatchEvent(new Event('input'));nav('dashboard');await new Promise(r=>setTimeout(r,550));
 check(detailCount()===beforeNavigation,'Cambiar vista cancela consulta diferida');
 check(document.querySelector('#kpis').textContent===dashboardBefore,'Dashboard conserva los totales independientes del cliente');
 for(const v of ['agentes','productos','dashboard']){nav(v);await wait();}
 geometry();document.querySelector('#printBtn').click();check(window.printCalled,'Impresión habilitada');
 document.body.setAttribute('data-smoke','PASS');
 }catch(e){document.body.setAttribute('data-smoke','FAIL: '+e.message+' · '+document.body.dataset.jsError);}
})();
</script>
'@
$layout = Get-Content -LiteralPath (Join-Path $project 'DiamDev.Give.UI\Views\Shared\_Layout.cshtml') -Raw -Encoding UTF8
$links = ''
foreach ($match in [regex]::Matches($layout.Substring(0, $layout.IndexOf('    @if')), '<link[^>]*href="(~/Content/[^"?]+)(?:\?[^"]*)?"[^>]*>')) {
    $relative = $match.Groups[1].Value.Substring(2).Replace('/', '\')
    $asset = Join-Path (Join-Path $project 'DiamDev.Give.UI') $relative
    if (Test-Path -LiteralPath $asset) { $links += '<link rel="stylesheet" href="'+([uri]$asset).AbsoluteUri+'">' }
}
$shell = @'
<div class="navbar navbar-inverse navbar-fixed-top app-navbar"><div class="container app-navbar-container"><div class="navbar-header"><a class="app-brand" href="#"><strong class="app-brand-name">Smart K66</strong><span class="app-brand-context">APP WEB</span></a></div></div></div>
<div class="main-container"><aside id="app-sidebar" class="main-navigation app-sidebar"><ul class="main-navigation-menu"><li><a href="#"><i class="icon-home"></i> Inicio</a></li><li class="active"><a href="#">Gerencia Comercial</a></li><li><a href="#">Clientes</a></li></ul></aside><main class="main-content" id="main-content"><div class="container app-content-container"><div class="app-page-heading"><ol class="breadcrumb app-breadcrumb"><li>Inicio</li><li class="active">Gerencia Comercial</li></ol><div class="page-header app-page-header"><h1>Gerencia Comercial <small>Panel de consulta</small></h1></div></div>
'@
$setup = @'
<script>document.body.classList.toggle('navigation-small',!!window.layoutCase?.compact);if(window.layoutCase?.zoom===125)document.documentElement.style.zoom='1.25';</script>
'@
$html = '<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+$links+'<link rel="stylesheet" href="'+$css+'"><link rel="stylesheet" href="'+$esperaCss+'"></head><body class="app-shell">'+$setup+$shell+$markup+'</div></main></div>'+$mock+'<script>'+$esperaSource+'</script><script>'+$appSource+'</script>'+$smoke+'</body></html>'
$fixture = Join-Path $taskDir 'analytics.html'
Set-Content -LiteralPath $fixture -Value $html -Encoding UTF8
$node = Get-Command node -ErrorAction Stop
& $node.Source (Join-Path $PSScriptRoot 'analytics-layout-browser.test.js') $fixture $taskDir
if ($LASTEXITCODE -ne 0) { throw 'Falló la integración visual con el layout SMART-K66.' }
Write-Output ("Fixture y capturas: " + $taskDir)
