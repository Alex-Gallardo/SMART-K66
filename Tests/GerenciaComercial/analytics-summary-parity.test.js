// Compara el SQL real emitido por C# con el SQL original, sin copiar sus reglas comerciales.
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
 const fixture=JSON.parse(fs.readFileSync(process.argv[2],'utf8').replace(/^\uFEFF/,''));
 const queries=new Map(fixture.consultas.map(c=>[c.nombre,c])),year=fixture.anio;
 const schemas={BOLIK:'SBOBOLIK',FAES:'SBOESCOCESA',GRACO:'SBO_GRACO'};
 const db=new DatabaseSync(':memory:');
 try{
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
 function movement(company,{client='CL001',agent=2,code='P1',unit='UN',amount=100,credit=false,canceled=false,currency='GTQ',date=year+'-01-05',type='I'}={}){
  const s=schemas[company],no=++id,h=credit?'ORIN':'OINV',l=credit?'RIN1':'INV1';
  db.prepare(`INSERT INTO "${s}"."${h}" VALUES(?,?,?,?,?,?,?,?)`).run(no,agent,client,client,date,currency,canceled?'Y':'N',type);
  db.prepare(`INSERT INTO "${s}"."${l}" VALUES(?,?,?,?,?,?,?)`).run(no,code,'Descripción de línea',unit,amount,amount/8,1);
 }
 function clearMovements(){for(const s of Object.values(schemas))for(const t of ['OINV','ORIN','INV1','RIN1'])db.exec(`DELETE FROM "${s}"."${t}";`);}
 function seed(){
  clearMovements();
  for(const [company,s]of Object.entries(schemas)){
   db.exec(`DELETE FROM "${s}".OSLP;DELETE FROM "${s}".OITM;INSERT INTO "${s}".OSLP VALUES(2,'Comercial'),(7,'Auxiliar'),(99,'Ajeno');INSERT INTO "${s}".OITM VALUES('P1','Producto uno',105,'UN'),('P2','Producto dos',106,'UN');`);
   movement(company,{amount:100.25});movement(company,{client:'CL002',code:'P2',amount:55.13,currency:'USD'});
   movement(company,{amount:10,credit:true});movement(company,{amount:80,date:(year-1)+'-01-05'});
   movement(company,{client:'CL002',code:'P2',amount:10,currency:'USD',date:(year-1)+'-01-05'});
   movement(company,{amount:5,credit:true,date:(year-1)+'-01-05'});
  }
 }
 const run=(sql,params)=>db.prepare(sql.replace(/CAST\(\? AS DATE\)/g,'date(?)')).all(...params);
 function actual(name){const q=queries.get(name);assert.ok(q,'Fixture '+name);return run(q.sql,q.parametros);}
 const dimensions=['general','agentes','clientes','productos','producto-agente','tendencia'];
 // El SQL original no conoce Usuario_Empresa. Se acota la misma base en memoria al alcance autorizado
 // y a LOCAL, la selección comercial indicada por el usuario, sin modificar su SQL comercial.
 function reference(){
  db.exec('SAVEPOINT reference_scope');
  try{
   for(const [company,s]of Object.entries(schemas)){
    const allowed=fixture.alcance.filter(a=>a.company===company).map(a=>a.code);assert.ok(allowed.length);
    for(const t of ['OINV','ORIN'])db.prepare(`DELETE FROM "${s}"."${t}" WHERE SlpCode IS NULL OR SlpCode NOT IN (${allowed.map(()=>'?').join(',')}) OR CardCode IS NULL OR CardCode NOT LIKE 'CL%'`).run(...allowed);
   }
   const result={};
   for(const d of dimensions)result[d]=run(buildQuery(d,'all'),[year+'-01-01',year+'-01-31']);
   for(const company of Object.keys(schemas))result[company]=run(buildQuery('general',company),[year+'-01-01',year+'-01-31']);
   return result;
  }finally{db.exec('ROLLBACK TO reference_scope;RELEASE reference_scope');}
 }
 const key=(r,d)=>JSON.stringify(d==='general'?[r.company,r.type]:d==='agentes'?[r.company,r.agent]:d==='clientes'||d==='productos'?[r.company,r.code]:d==='producto-agente'?[r.company,r.code,r.agent]:[r.company,r.monthKey||r.year+'-'+String(r.month).padStart(2,'0')]);
 function aggregate(data,d){const result=new Map();for(const r of data){const k=key(r,d),v=result.get(k)||{current:0,previous:0};v.current+=Number(r.current||0);v.previous+=Number(r.previous||0);result.set(k,v);}return result;}
 function compare(a,b,d,context){
  const one=aggregate(a,d),two=aggregate(b,d);assert.deepEqual([...one.keys()].sort(),[...two.keys()].sort(),context+': grupos de '+d);
  for(const [k,v]of one)for(const metric of ['current','previous'])assert.ok(Math.abs(v[metric]-two.get(k)[metric])<1e-8,context+': '+d+' '+k+' '+metric+' SMART='+v[metric]+' referencia='+two.get(k)[metric]);
 }
 const cases=[
  ['Base LOCAL y documentos USD',()=>{}],
  ['Exclusión CL0149',()=>{movement('BOLIK',{client:'CL0149',amount:30});movement('BOLIK',{client:'CL0149',amount:15,credit:true,date:(year-1)+'-01-05'});} ],
  ['Exclusión OTROS',()=>{db.exec("UPDATE SBOBOLIK.OSLP SET SlpName='OTROS' WHERE SlpCode=7");movement('BOLIK',{agent:7,client:'CL003',amount:40});}],
  ['Exclusión EMPLEADOS',()=>{db.exec("UPDATE SBOBOLIK.OSLP SET SlpName='EMPLEADOS' WHERE SlpCode=7");movement('BOLIK',{agent:7,client:'CL003',amount:50});}],
  ['Agente sin coincidencia OSLP',()=>{db.exec('DELETE FROM SBOBOLIK.OSLP WHERE SlpCode=7');movement('BOLIK',{agent:7,client:'CL003',amount:60});}],
  ['Nombre de agente nulo',()=>{db.exec('UPDATE SBOBOLIK.OSLP SET SlpName=NULL WHERE SlpCode=7');movement('BOLIK',{agent:7,client:'CL003',amount:65});}],
  ['Línea sin código de artículo',()=>movement('BOLIK',{code:'',amount:55.13})],
  ['Línea con código nulo',()=>movement('BOLIK',{code:null,amount:12.34})],
  ['Crédito sin código de artículo',()=>movement('FAES',{code:'',amount:5,credit:true})],
  ['Supervisor con varios agentes',()=>movement('BOLIK',{agent:7,client:'CL003',amount:33})],
  ['Agente ajeno al alcance',()=>movement('BOLIK',{agent:99,client:'CL003',amount:900})],
  ['Exportación GTQ y USD',()=>{movement('GRACO',{client:'EX001',amount:800});movement('FAES',{client:'EX002',amount:700,currency:'USD'});}],
  ['Cancelados y documentos de servicio',()=>{movement('FAES',{amount:1000,canceled:true});movement('BOLIK',{amount:1000,credit:true,canceled:true});movement('GRACO',{amount:500,type:'S'});}],
  ['Límites de fechas y fuera de rango',()=>{for(const n of ['01','31']){movement('GRACO',{amount:20,date:year+'-01-'+n});movement('GRACO',{amount:10,date:(year-1)+'-01-'+n});}movement('BOLIK',{amount:900,date:year+'-02-01'});}],
  ['Alias de moneda local',()=>{movement('BOLIK',{amount:11,currency:'Q'});movement('FAES',{amount:13,currency:'QTZ'});}],
  ['Producto agregado antes de ordenar',()=>{movement('GRACO',{code:'P3',amount:80});movement('GRACO',{code:'P3',unit:'CAJA',amount:80});}],
  ['Cliente y producto solo del año anterior',()=>movement('BOLIK',{client:'CL004',code:'P4',date:(year-1)+'-01-05'})],
  ['Movimiento de importe cero',()=>movement('GRACO',{client:'CL004',amount:0})],
  ['Solo créditos',()=>{clearMovements();movement('BOLIK',{amount:30,credit:true});movement('BOLIK',{amount:20,credit:true,date:(year-1)+'-01-05'});}],
  ['Sin movimientos',()=>clearMovements()]
 ];
 for(const [name,setup]of cases){
  seed();setup();const expected=reference();
  for(const d of dimensions)compare(actual('resumen-'+d),expected[d],d,name);
  for(const company of Object.keys(schemas))compare(actual('resumen-'+company),expected[company],'general',name+' '+company);
  compare(actual('resumen-cobertura-analytics'),actual('resumen-general'),'general',name+': criterios fijos');
  const counts=actual('resumen-conteos');
  for(const company of Object.keys(schemas)){
   const seen=counts.find(r=>r.company===company);
   for(const [metric,d] of [['clients','clientes'],['products','productos']]){
    assert.equal(seen?.[metric]||0,expected[d].filter(r=>r.company===company).length,name+': '+company+' '+metric);
   }
  }
  const products=actual('resumen-productos');
  assert.equal(products.length,expected.productos.length,name+': un resultado por empresa y código para ordenar el ranking');
  for(const r of actual('resumen-general')){
   const other=expected.general.find(s=>s.company===r.company);
   const percentage=other.previous===0?null:100*(other.current-other.previous)/other.previous;
   if(percentage===null)assert.equal(r.growth,null);else assert.ok(Math.abs(r.growth-percentage)<1e-8,name+': variación sobre la base con su signo');
  }
  if(name==='Producto agregado antes de ordenar'){
   assert.equal(products[0].code,'P3');assert.equal(products[0].current,160);
   assert.equal(products[0].unit,'UNIDADES MIXTAS');assert.equal(products[0].qtyCurrent,null);
  }
 }
 console.log('OK paridad: '+cases.length+' escenarios; seis dimensiones y tres empresas contra el SQL original, con LOCAL y el mismo alcance.');
 }finally{db.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
