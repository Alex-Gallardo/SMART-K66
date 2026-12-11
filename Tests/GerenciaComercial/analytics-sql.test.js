// Ejecuta el SQL emitido por C# sobre datos controlados. Solo adapta funciones de fecha/formato de HANA a SQLite.
const assert=require("node:assert/strict");
const fs=require("node:fs");
const {DatabaseSync}=require("node:sqlite");
const fixture=JSON.parse(fs.readFileSync(process.argv[2],"utf8").replace(/^\uFEFF/,""));
const db=new DatabaseSync(":memory:");
db.exec("CREATE TABLE DUMMY (one INTEGER); INSERT INTO DUMMY VALUES (1);");
db.function("MONTH",d=>Number(String(d).slice(5,7)));
db.function("ADD_YEARS",(d,n)=>String(Number(String(d).slice(0,4))+Number(n))+String(d).slice(4));
db.function("TO_NVARCHAR",d=>d==null?null:String(d));
db.function("TO_VARCHAR",(d,format)=>format==="YYYY-MM"?String(d).slice(0,7):String(d));
const y=fixture.anio, date=(year,day)=>year+"-01-"+String(day).padStart(2,"0");
for(const schema of ["SBOBOLIK","SBOESCOCESA","SBO_GRACO"]){
 db.exec('ATTACH DATABASE \':memory:\' AS "'+schema+'";');
 for(const table of ["OINV","ORIN"])db.exec('CREATE TABLE "'+schema+'"."'+table+'" ("DocEntry" INTEGER,"SlpCode" INTEGER,"CardCode" TEXT,"CardName" TEXT,"DocDate" TEXT,"DocCur" TEXT,"CANCELED" TEXT,"DocType" TEXT);');
 for(const table of ["INV1","RIN1"])db.exec('CREATE TABLE "'+schema+'"."'+table+'" ("DocEntry" INTEGER,"ItemCode" TEXT,"Dscription" TEXT,"unitMsr" TEXT,"LineTotal" REAL,"TotalFrgn" REAL,"Quantity" REAL);');
 db.exec('CREATE TABLE "'+schema+'"."OSLP" ("SlpCode" INTEGER,"SlpName" TEXT); CREATE TABLE "'+schema+'"."OITM" ("ItemCode" TEXT,"ItemName" TEXT,"ItmsGrpCod" INTEGER);');
 const agent=db.prepare('INSERT INTO "'+schema+'"."OSLP" VALUES (?,?)');
 for(const id of [2,7,99])agent.run(id,id===99?"Ajeno":"Ana");
 const item=db.prepare('INSERT INTO "'+schema+'"."OITM" VALUES (?,?,?)');
 item.run("P1","Producto uno",105);item.run("P2","Producto dos",106);
}
let docId=0;
function document(schema,year,client,name,agent,lines,{credit=false,canceled=false,currency="GTQ"}={}){
 const id=++docId,h=credit?"ORIN":"OINV",l=credit?"RIN1":"INV1";
 db.prepare('INSERT INTO "'+schema+'"."'+h+'" VALUES (?,?,?,?,?,?,?,?)').run(id,agent,client,name,date(year,5),currency,canceled?"Y":"N","I");
 const insert=db.prepare('INSERT INTO "'+schema+'"."'+l+'" VALUES (?,?,?,?,?,?,?)');
 for(const [code,unit,qty,amount,foreign=0] of lines)insert.run(id,code,code,unit,amount,foreign,qty);
}
document("SBOBOLIK",y,"C1","Cliente Alfa",2,[["P1","UN",10,100],["P2","CAJA",2,40]]);
document("SBOBOLIK",y,"C1","Cliente Alfa",7,[["P1","UN",3,30]]);
document("SBOBOLIK",y,"C2","Cliente Beta",2,[["P1","UN",5,50]]);
document("SBOBOLIK",y,"C1","Cliente Alfa",99,[["P1","UN",90,900]]);
document("SBOBOLIK",y,"C1","Cliente Alfa",2,[["P1","UN",100,1000]],{canceled:true});
document("SBOBOLIK",y,"C1","Cliente Alfa",2,[["P1","UN",2,9999,20]],{currency:"USD"});
document("SBOBOLIK",y,"C1","Cliente Alfa",2,[["P1","UN",1,10]],{credit:true});
document("SBOBOLIK",y-1,"C1","Cliente Alfa",2,[["P1","UN",8,80]]);
document("SBOBOLIK",y-1,"C1","Cliente Alfa",7,[["P2","CAJA",1,20]]);
document("SBOBOLIK",y-1,"C1","Cliente Alfa",2,[["P1","UN",2,20]],{credit:true});
document("SBOBOLIK",y-1,"C2","Cliente Beta",2,[["P1","UN",2,20]]);
document("SBOBOLIK",y,"C3","Cliente Cero",2,[["P1","UN",0,0]]);
document("SBOBOLIK",y,"C4","Cliente Cambio",2,[["P1","UN",2,20]]);
document("SBOBOLIK",y-1,"C4","Cliente Cambio",2,[["P1","CAJA",1,5]]);
document("SBOBOLIK",y,"CL%_\\42","O'HARA %_\\",2,[["P1","UN",2,20]]);
document("SBOESCOCESA",y,"C1","Cliente Alfa",2,[["P1","DOC",3,300]]);
const queries=new Map(fixture.consultas.map(c=>[c.nombre,c]));
function rows(name){
 const c=queries.get(name);assert.ok(c,"Fixture SQL "+name);
 const sql=c.sql.replace(/CAST\(\? AS DATE\)/g,"date(?)");
 assert.equal((sql.match(/\?/g)||[]).length,c.parametros.length,"Parámetros SQL "+name);
 return db.prepare(sql).all(...c.parametros).map(r=>({...r}));
}
const close=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-8,actual+" ≠ "+expected);
const clients=rows("clientes");
assert.equal(clients.length,6,"Un cliente por empresa/código, independientemente de agentes y unidades.");
const alfa=clients.find(r=>r.company==="BOLIK"&&r.code==="C1");
assert.equal(alfa.agent,"VARIOS AGENTES","Dos códigos con el mismo nombre siguen siendo agentes distintos.");
assert.equal(alfa.unit,"UNIDADES MIXTAS");
assert.equal(alfa.qtyCurrent,null);assert.equal(alfa.qtyPrevious,null);
assert.equal(alfa.current,160);assert.equal(alfa.previous,80);
assert.equal(alfa.diff,80);assert.equal(alfa.growth,100);close(alfa.participation,64);
const beta=clients.find(r=>r.code==="C2");
assert.equal(beta.unit,"UN");assert.equal(beta.qtyCurrent,5);assert.equal(beta.qtyPrevious,2);
assert.equal(beta.agent,"Ana");assert.equal(beta.current,50);assert.equal(beta.previous,20);
const cero=clients.find(r=>r.code==="C3");assert.equal(cero.qtyCurrent,0,"Cero real se conserva como cero.");
const cambio=clients.find(r=>r.code==="C4");assert.equal(cambio.unit,"UNIDADES MIXTAS");assert.equal(cambio.qtyPrevious,null);
const faes=clients.find(r=>r.company==="FAES");assert.equal(faes.code,"C1");assert.equal(faes.unit,"DOC");assert.equal(faes.current,300);
const oneAgent=rows("clientes-agente").find(r=>r.code==="C1");assert.equal(oneAgent.current,130);assert.equal(oneAgent.agentKey,"BOLIK|2");assert.equal(oneAgent.agent,"Ana");
const code=rows("productos-codigo"),name=rows("productos-nombre");
assert.deepEqual(code,name,"Código y razón social consultan los mismos productos.");
assert.equal(code.length,2);assert.equal(code.reduce((n,r)=>n+r.current,0),alfa.current);assert.equal(code.reduce((n,r)=>n+r.previous,0),alfa.previous);
const p1=code.find(r=>r.code==="P1");assert.equal(p1.unit,"UN");assert.equal(p1.current,120);assert.equal(p1.previous,60);assert.equal(p1.qtyCurrent,12);
close(p1.participation,48,"El cliente no reduce el denominador de empresa.");
assert.equal(rows("productos-sin-cliente").reduce((n,r)=>n+r.current,0),250,"El total general se conserva.");
const byAgent=rows("producto-agente");assert.equal(byAgent.length,4);assert.equal(byAgent.reduce((n,r)=>n+r.current,0),160);
const combined=rows("combinados");assert.equal(combined.length,1);assert.equal(combined[0].agentKey,"BOLIK|2");assert.equal(combined[0].current,90);
close(combined[0].participation,100*90/220);
const family=rows("familias");assert.equal(family.length,2);assert.equal(family.reduce((n,r)=>n+r.current,0),120);assert.ok(family.every(r=>r.code==="P1"));
close(family.reduce((n,r)=>n+r.participation,0),100*120/210);
assert.equal(rows("literal").reduce((n,r)=>n+r.current,0),20,"Porcentaje, guion bajo y barra se buscan como texto literal.");
assert.deepEqual(rows("literal"),rows("apostrofe"));
assert.deepEqual(rows("sin-resultados"),[]);
const page1=rows("pagina-1"),page2=rows("pagina-2");
assert.equal(page1.length,1);assert.equal(page2.length,1);assert.equal(page1[0].total,2);assert.notEqual(page1[0].code,page2[0].code);
assert.equal(page1[0].current+page2[0].current,160);
const usd=rows("producto-usd");assert.equal(usd.length,1);assert.equal(usd[0].current,20);assert.equal(usd[0].previous,0);close(usd[0].participation,100);
const allCompanies=rows("productos-todas");assert.equal(allCompanies.length,3);
assert.equal(allCompanies.filter(r=>r.company==="BOLIK").reduce((n,r)=>n+r.current,0),160);
assert.equal(allCompanies.find(r=>r.company==="FAES").current,300);
assert.deepEqual(rows("productos-blanco"),rows("productos-sin-cliente"),"Un filtro vacío conserva el conjunto general.");
const caja=rows("search-unidad");assert.equal(caja.length,2);assert.ok(caja.every(r=>r.unit==="CAJA"));
assert.deepEqual(rows("search-mixtas").map(r=>r.code).sort(),["C1","C4"],"Buscar encuentra etiquetas consolidadas.");
assert.ok(rows("search-agente").length>0&&rows("search-agente").every(r=>r.agent==="Ana"),"Buscar incluye el agente.");
assert.equal(rows("search-empresa").length,1);assert.equal(rows("search-empresa")[0].company,"FAES");
assert.equal(rows("search-tipo").length,1);assert.equal(rows("search-tipo")[0].type,"LOCAL");
assert.equal(rows("search-indicador").length,3);assert.ok(rows("search-indicador").every(r=>r.indicator==="SUBE"));
assert.equal(rows("search-importe").length,1);assert.equal(rows("search-importe")[0].current,160);
assert.deepEqual(rows("search-decimal"),rows("search-importe"),"Importes con ceros decimales encuentran el mismo valor numérico.");
assert.equal(rows("search-nombre")[0].code,"C2");
assert.deepEqual(rows("search-interno"),[],"Claves internas no forman parte de Buscar.");
const combinedSearch=rows("search-combinada");assert.equal(combinedSearch.length,1);close(combinedSearch[0].participation,48);
const searchedPage=rows("search-pagina");assert.equal(searchedPage.length,1);assert.equal(searchedPage[0].total,2);assert.equal(searchedPage[0].unit,"CAJA");
assert.equal(rows("count-caja")[0].total,2);assert.equal(rows("count-vacio")[0].total,0);
// Conciliación sintética con los totales LOCAL de referencia. No son registros reales del servidor.
// La mezcla incluye moneda documental USD, exportación en GTQ/USD, créditos, cancelados y agentes ajenos.
const reference=[
 {schema:"SBOBOLIK",company:"BOLIK",current:661313.06,exports:0},
 {schema:"SBOESCOCESA",company:"FAES",current:641610.45,exports:285729.03},
 {schema:"SBO_GRACO",company:"GRACO",current:1023642.50,exports:462089.95}
];
for(const r of reference){
 for(const table of ["OINV","ORIN","INV1","RIN1"])db.exec('DELETE FROM "'+r.schema+'"."'+table+'";');
 document(r.schema,y,"CL001","Cliente local",2,[["P1","UN",10,r.current-55.13+10]]);
 document(r.schema,y,"CL002","Local documento USD",2,[["P2","CAJA",2,55.13,7]],{currency:"USD"});
 document(r.schema,y,"CL001","Cliente local",2,[["P1","UN",1,10,1]],{credit:true,currency:"USD"});
 document(r.schema,y-1,"CL001","Cliente local",2,[["P1","UN",8,r.current/2-25+5]]);
 document(r.schema,y-1,"CL002","Local documento USD",2,[["P2","CAJA",1,25,3]],{currency:"USD"});
 document(r.schema,y-1,"CL001","Cliente local",2,[["P1","UN",1,5]],{credit:true});
 document(r.schema,y,"EX001","Exportación GTQ",2,[["P1","UN",50,r.exports]]);
 document(r.schema,y,"EX002","Exportación USD",2,[["P1","UN",50,123,9]],{currency:"USD"});
 document(r.schema,y,"CL999","Agente ajeno",99,[["P1","UN",50,900]]);
 document(r.schema,y,"CL003","Cancelado",2,[["P1","UN",50,1000]],{canceled:true});
 document(r.schema,y,"CL004","Movimiento sin importe",2,[["P1","UN",0,0]]);
}
const summary=rows("resumen-general");assert.equal(summary.length,3);assert.ok(summary.every(r=>r.type==="LOCAL"));
for(const r of reference){
 const result=summary.find(v=>v.company===r.company);close(result.current,r.current);close(result.previous,r.current/2);close(result.growth,100);
 const single=rows("resumen-"+r.company);assert.equal(single.length,1);close(single[0].current,result.current);close(single[0].previous,result.previous);assert.equal(single[0].type,"LOCAL");
}
const expected=2326566.01;close(summary.reduce((n,r)=>n+r.current,0),expected);
for(const dimension of ["tendencia","agentes","productos"]){
 const result=rows("resumen-"+dimension);
 close(result.reduce((n,r)=>n+r.current,0),expected);close(result.reduce((n,r)=>n+r.previous,0),expected/2);
}
const summaryCounts=rows("resumen-conteos");assert.equal(summaryCounts.length,3);
assert.ok(summaryCounts.every(r=>r.clients===3&&r.products===2),"Conteos incluyen clientes con importe cero en ambos períodos, excluyen exportación, ajenos y cancelados.");
console.log("OK SQL: "+queries.size+" consultas reales del DAL; cliente, agentes, monedas, créditos, unidades, participación, familias y paginación.");
db.close();
