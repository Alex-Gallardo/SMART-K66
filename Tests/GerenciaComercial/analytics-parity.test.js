// Compara el SQL real emitido por C# con el SQL original de K66-Analytics-Agentes-03, sin copiar sus reglas.
// La referencia se conserva íntegra en Fixtures y solo se usa en pruebas.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {pathToFileURL}=require('node:url');
const {DatabaseSync}=require('node:sqlite');
(async()=>{
 const referencePath=path.join(__dirname,'Fixtures/analytics-reference-sql.mjs');
 assert.equal(createHash('sha256').update(fs.readFileSync(referencePath,'utf8').replace(/\r\n/g,'\n')).digest('hex'),'d5066b35356f99cd9c6452321495601c76ca15a002017467d70fdf953250be7e','La consulta de referencia debe conservarse íntegra.');
 const {buildQuery}=await import(pathToFileURL(referencePath));
 const fixture=JSON.parse(fs.readFileSync(process.argv[2],'utf8').replace(/^﻿/,'')),year=fixture.anio;
 const schemas={BOLIK:'SBOBOLIK',FAES:'SBOESCOCESA',GRACO:'SBO_GRACO'};
 const db=new DatabaseSync(':memory:');
 db.exec('CREATE TABLE DUMMY(one INTEGER);INSERT INTO DUMMY VALUES(1);');
 db.function('YEAR',d=>Number(String(d).slice(0,4)));db.function('MONTH',d=>Number(String(d).slice(5,7)));
 db.function('ADD_YEARS',(d,n)=>String(Number(String(d).slice(0,4))+Number(n))+String(d).slice(4));
 db.function('TO_NVARCHAR',d=>d==null?null:String(d));db.function('TO_VARCHAR',(d,format)=>format==='YYYY-MM'?String(d).slice(0,7):String(d));
 for(const s of Object.values(schemas)){
  db.exec(`ATTACH DATABASE ':memory:' AS "${s}";`);
  for(const t of ['OINV','ORIN'])db.exec(`CREATE TABLE "${s}"."${t}"(DocEntry INTEGER,SlpCode INTEGER,CardCode TEXT,CardName TEXT,DocDate TEXT,DocCur TEXT,CANCELED TEXT,DocType TEXT);`);
  for(const t of ['INV1','RIN1'])db.exec(`CREATE TABLE "${s}"."${t}"(DocEntry INTEGER,ItemCode TEXT,Dscription TEXT,unitMsr TEXT,LineTotal REAL,TotalFrgn REAL,Quantity REAL);`);
  db.exec(`CREATE TABLE "${s}".OSLP(SlpCode INTEGER,SlpName TEXT);CREATE TABLE "${s}".OITM(ItemCode TEXT,ItemName TEXT,ItmsGrpCod INTEGER,InvntryUom TEXT);`);
 }
 let id=0;
 function movement(company,{client='CL001',agent=2,code='P1',unit='UN',amount=100,qty=1,credit=false,canceled=false,currency='GTQ',date=year+'-01-05',type='I'}={}){
  const s=schemas[company],no=++id,h=credit?'ORIN':'OINV',l=credit?'RIN1':'INV1';
  db.prepare(`INSERT INTO "${s}"."${h}" VALUES(?,?,?,?,?,?,?,?)`).run(no,agent,client,'Cliente '+client,date,currency,canceled?'Y':'N',type);
  db.prepare(`INSERT INTO "${s}"."${l}" VALUES(?,?,?,?,?,?,?)`).run(no,code,'Descripción de línea',unit,amount,amount/8,qty);
 }
 const clear=()=>{for(const s of Object.values(schemas))for(const t of ['OINV','ORIN','INV1','RIN1'])db.exec(`DELETE FROM "${s}"."${t}";`);};
 function seed(){
  clear();
  for(const [company,s] of Object.entries(schemas)){
   db.exec(`DELETE FROM "${s}".OSLP;DELETE FROM "${s}".OITM;INSERT INTO "${s}".OSLP VALUES(2,'Comercial'),(7,'Auxiliar'),(99,'Ajeno'),(-1,'Sin vendedor');INSERT INTO "${s}".OITM VALUES('P1','Producto uno',105,'UN'),('P2','Producto dos',106,'CAJA');`);
   movement(company,{amount:100.25,qty:4});movement(company,{client:'CL002',code:'P2',amount:55.13,currency:'USD'});
   movement(company,{client:'EX001',amount:300.4,currency:'USD',qty:7});movement(company,{client:'EX001',amount:90,date:(year-1)+'-01-20'});
   movement(company,{amount:10,credit:true});movement(company,{amount:80,date:(year-1)+'-01-05'});
   movement(company,{client:'CL002',code:'P2',amount:10,currency:'USD',date:(year-1)+'-01-05'});
   movement(company,{amount:5,credit:true,date:(year-1)+'-01-05'});
   movement(company,{agent:99,client:'CL009',amount:700});
  }
 }
 const run=(sql,params)=>db.prepare(sql.replace(/CAST\(\? AS DATE\)/g,'date(?)')).all(...params).map(r=>({...r}));
 // El original no conoce Usuario_Empresa: para el caso limitado se acota la base, nunca su SQL.
 function scoped(action){
  db.exec('SAVEPOINT alcance');
  try{
   for(const [company,s] of Object.entries(schemas)){
    const allowed=fixture.alcance.filter(a=>a.company===company).map(a=>a.code);assert.ok(allowed.length);
    for(const t of ['OINV','ORIN'])db.prepare(`DELETE FROM "${s}"."${t}" WHERE SlpCode IS NULL OR SlpCode NOT IN (${allowed.map(()=>'?').join(',')})`).run(...allowed);
   }
   return action();
  }finally{db.exec('ROLLBACK TO alcance;RELEASE alcance');}
 }
 function reference(view,company,client,families){
  const params=[year+'-01-01',year+'-01-31'],term=client.trim().toUpperCase();
  if(term)for(let i=0;i<(company?1:3)*2;i++)params.push('%'+term+'%','%'+term+'%');
  return run(buildQuery(view,company||'all',families,term),params).map(r=>({...r,current:Number(r.current||0),previous:Number(r.previous||0)}));
 }
 const keys={general:['company','type'],agentes:['company','agent'],clientes:['company','code'],productos:['company','code'],'producto-agente':['company','code','agent'],tendencia:['company','year','month']};
 const texts={clientes:['name','agent','unit'],productos:['name'],'producto-agente':['name']};
 const close=(a,b,message)=>{if(a==null||b==null)assert.equal(a??null,b??null,message);else assert.ok(Math.abs(Number(a)-Number(b))<1e-6,message+': SMART='+a+' original='+b);};
 function compare(c,context){
  const actual=run(c.sql,c.parametros),read=view=>c.total?reference(view,c.empresa,c.cliente,c.familias):scoped(()=>reference(view,c.empresa,c.cliente,c.familias));
  if(c.vista==='conteos'){
   // Igual que renderKpis: una unidad por empresa|código en cualquiera de los dos períodos.
   for(const [metric,view] of [['clients','clientes'],['products','productos']])
    assert.equal(actual.reduce((n,r)=>n+Number(r[metric]),0),new Set(read(view).map(r=>r.company+'|'+r.code)).size,context+' '+metric);
   return;
  }
  // El perfil del original filtra por nombre de agente; su tendencia proviene de agente-tendencia.
  let expected=read(c.agente&&c.vista==='tendencia'?'agente-tendencia':c.vista);
  const base=expected.reduce((n,r)=>n+r.current,0);
  if(c.agente)expected=expected.filter(r=>r.company==='BOLIK'&&r.agent==='Comercial');
  const key=r=>JSON.stringify(keys[c.vista].map(k=>k==='year'?Number(r.year??String(r.monthKey).slice(0,4)):r[k]));
  assert.deepEqual(actual.map(key).sort(),expected.map(key).sort(),context+': mismas filas');
  const index=new Map(actual.map(r=>[key(r),r]));
  for(const e of expected){
   const a=index.get(key(e)),label=context+' '+key(e);
   for(const k of ['current','previous'])close(a[k],e[k],label+' '+k);
   for(const k of texts[c.vista]||[])assert.equal(a[k],e[k],label+' '+k);
   if('qtyCurrent' in e)for(const k of ['qtyCurrent','qtyPrevious'])close(a[k],e[k],label+' '+k);
   // Fórmulas de app.js: change, growth y detailData.
   close(a.diff,e.current-e.previous,label+' diferencia');
   close(a.growth,e.previous===0?null:100*(e.current-e.previous)/e.previous,label+' crecimiento');
   if(c.vista!=='tendencia')close(a.participation,base?100*e.current/base:null,label+' participación');
   assert.equal(a.indicator,e.current>e.previous?'SUBE':e.current<e.previous?'BAJA':'IGUAL',label+' indicador');
  }
  actual.forEach((r,i)=>{assert.equal(r.rank,i+1);if(i)assert.ok(actual[i-1].current>=r.current,context+': orden por venta actual');});
 }
 const cases=[
  ['LOCAL y EXPORTACIÓN en GTQ y USD',()=>{}],
  ['Vendedor SAP -1',()=>movement('GRACO',{agent:-1,client:'CL010',amount:123.45})],
  ['Exclusión CL0149',()=>{movement('BOLIK',{client:'CL0149',amount:30});movement('BOLIK',{client:'CL0149',amount:15,credit:true,date:(year-1)+'-01-05'});}],
  ['Exclusión OTROS',()=>{db.exec("UPDATE SBOBOLIK.OSLP SET SlpName='OTROS' WHERE SlpCode=7");movement('BOLIK',{agent:7,client:'CL003',amount:40});}],
  ['Exclusión EMPLEADOS',()=>{db.exec("UPDATE SBOBOLIK.OSLP SET SlpName='EMPLEADOS' WHERE SlpCode=7");movement('BOLIK',{agent:7,client:'CL003',amount:50});}],
  ['Agente sin coincidencia OSLP',()=>{db.exec('DELETE FROM SBOBOLIK.OSLP WHERE SlpCode=7');movement('BOLIK',{agent:7,client:'CL003',amount:60});}],
  ['Nombre de agente nulo',()=>{db.exec('UPDATE SBOBOLIK.OSLP SET SlpName=NULL WHERE SlpCode=7');movement('BOLIK',{agent:7,client:'CL003',amount:65});}],
  ['Dos códigos con el mismo nombre',()=>{db.exec("UPDATE SBO_GRACO.OSLP SET SlpName='Ajeno' WHERE SlpCode=7");movement('GRACO',{agent:7,client:'CL009',amount:33});}],
  ['Cliente con varios agentes',()=>movement('BOLIK',{agent:7,amount:33})],
  ['Línea sin código de artículo',()=>movement('BOLIK',{code:'',amount:55.13})],
  ['Línea con código nulo',()=>{movement('BOLIK',{code:null,amount:12.34});movement('BOLIK',{code:'',amount:1});}],
  ['Crédito sin código de artículo',()=>movement('FAES',{code:'',amount:5,credit:true})],
  ['Cancelados y servicios',()=>{movement('FAES',{amount:1000,canceled:true});movement('BOLIK',{amount:1000,credit:true,canceled:true});movement('GRACO',{amount:500,type:'S'});}],
  ['Límites de fechas',()=>{for(const n of ['01','31']){movement('GRACO',{amount:20,date:year+'-01-'+n});movement('GRACO',{amount:10,date:(year-1)+'-01-'+n});}movement('BOLIK',{amount:900,date:year+'-02-01'});movement('BOLIK',{amount:900,date:(year-1)+'-12-31'});}],
  ['Producto con varias unidades',()=>{movement('GRACO',{code:'P3',amount:80,qty:3});movement('GRACO',{code:'P3',unit:'CAJA',amount:80,qty:2});}],
  ['Unidad vacía o ausente',()=>{movement('FAES',{client:'CL020',code:'P2',unit:'',amount:9});movement('FAES',{client:'CL021',code:'P8',unit:null,amount:9});movement('FAES',{client:'CL022',unit:' ',amount:9});}],
  ['Solo en el año anterior',()=>movement('BOLIK',{client:'CL004',code:'P4',date:(year-1)+'-01-05'})],
  ['Importe cero',()=>movement('GRACO',{client:'CL004',amount:0})],
  ['Base anterior negativa',()=>{movement('FAES',{client:'CL005',code:'P5',amount:20});movement('FAES',{client:'CL005',code:'P5',amount:50,credit:true,date:(year-1)+'-01-05'});}],
  ['Solo créditos',()=>{clear();movement('BOLIK',{amount:30,credit:true});movement('BOLIK',{amount:20,credit:true,date:(year-1)+'-01-05'});}],
  ['Sin movimientos',()=>clear()]
 ];
 let comparisons=0;
 for(const [name,setup] of cases){
  seed();setup();
  for(const c of fixture.paridad){compare(c,name+' · '+(c.total?'VerTodo':'asignados')+' · '+c.vista+' '+(c.empresa||'todas')+(c.cliente?' cliente':'')+(c.familias.length?' familias':'')+(c.agente?' agente':''));comparisons++;}
 }
 console.log('OK paridad: '+cases.length+' escenarios y '+comparisons+' comparaciones con el SQL original, con VerTodo y con agentes asignados.');
 db.close();
})().catch(error=>{console.error(error);process.exitCode=1;});
