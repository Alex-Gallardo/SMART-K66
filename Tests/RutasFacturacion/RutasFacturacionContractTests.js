"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");

const raiz = path.resolve(__dirname, "..", "..");
const ui = path.join(raiz, "DiamDev.Give.UI");
const leer = (...partes) => fs.readFileSync(path.join(...partes), "utf8");

const controlador = leer(ui, "Controllers", "RutasFacturacionController.cs");
const vista = leer(ui, "Views", "RutasFacturacion", "Index.cshtml");
const js = leer(ui, "Scripts", "App", "rutas-facturacion.js");
const css = leer(ui, "Content", "rutas-facturacion.css");
const proyecto = leer(ui, "DiamDev.Give.UI.csproj");
const carpetaSql = path.join(ui, "App_Data", "RutasFacturacion");
const consultas = Object.fromEntries(fs.readdirSync(carpetaSql).map(f => [f, leer(carpetaSql, f)]));
const sinComentarios = sql => sql.replace(/--.*$/gm, "");

// ---- Seguridad --------------------------------------------------------------
assert(controlador.includes('PermisoVer = "Control.RutasFacturacion.Ver"'), "El dashboard usa un único permiso propio.");
assert(!/ex\.Message|ex\.ToString\(\)/.test(controlador), "El detalle de un error no debe llegar al navegador.");
assert(!js.includes("innerHTML") && !js.includes("insertAdjacentHTML") && !js.includes("document.write"),
    "Los datos de SAP y de las rutas se pintan como texto.");
assert(!/<script(?![^>]*\bsrc=)/.test(vista), "La vista no debe llevar JavaScript incrustado.");
assert(!/https?:\/\//.test(vista), "La vista no debe depender de sitios externos.");

// ---- Consultas --------------------------------------------------------------
// El controlador pasa las fechas por posición: cada archivo debe tener tantas marcas como fechas recibe.
const parametros = {
    "hana_facturas.sql": 2, "hana_facturas_encabezado.sql": 2, "hana_facturas_entregas.sql": 2, "hana_reserva.sql": 1,
    "hana_entregas.sql": 2, "hana_entregas_abiertas.sql": 1, "hana_traslados.sql": 2, "hana_cambios_respaldo.sql": 2
};
assert.deepStrictEqual(Object.keys(consultas).filter(f => f.startsWith("hana_")).sort(), Object.keys(parametros).sort());
Object.entries(parametros).forEach(([archivo, cantidad]) => {
    assert.strictEqual((consultas[archivo].match(/\?/g) || []).length, cantidad,
        archivo + ": ODBC cuenta también los signos de interrogación de los comentarios.");
    assert(controlador.includes('"' + archivo + '"'), archivo + " no se usa.");
});
Object.entries(consultas).filter(([f]) => f.startsWith("rutas_")).forEach(([archivo, sql]) => {
    assert(controlador.includes('"' + archivo + '"'), archivo + " no se usa.");
    assert(!sql.includes("?"), archivo + ": SQL Server usa parámetros con nombre.");
    const usados = [...new Set(sinComentarios(sql).match(/@\w+/g))].sort();
    assert.deepStrictEqual(usados, archivo === "rutas_dia.sql" ? ["@empresa", "@fecha"] : ["@desde", "@empresa", "@hasta"], archivo);
    assert(!/STATUS\s*(=|<>|IN|NOT)/i.test(sinComentarios(sql)), archivo + ": se incluyen todas las rutas, también borrador y anulada.");
});
Object.entries(consultas).forEach(([archivo, sql]) => {
    assert(!/\b(INSERT|UPDATE|DELETE|MERGE|DROP|ALTER|EXEC|TRUNCATE)\b/i.test(sinComentarios(sql)), archivo + " debe ser de solo lectura.");
});
["hana_facturas.sql", "hana_facturas_encabezado.sql", "hana_reserva.sql", "hana_entregas.sql", "hana_entregas_abiertas.sql", "hana_traslados.sql"]
    .forEach(f => assert(/"CANCELED" = 'N'/.test(consultas[f]), f + " debe excluir documentos cancelados."));
assert(/"isIns" = 'Y'/.test(consultas["hana_reserva.sql"]) && /"InvntSttus" = 'O'/.test(consultas["hana_reserva.sql"]),
    "La reserva abierta se reconoce por isIns e InvntSttus.");

// ---- Vista, estilos y lógica coinciden --------------------------------------
const ids = [...vista.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
assert.strictEqual(new Set(ids).size, ids.length, "Hay ids repetidos en la vista.");
const referidos = [...js.matchAll(/(?:\$|poblarSelect|activar|poner|alCambiar)\('([A-Za-z]\w+)'/g)].map(m => m[1])
    .concat([...vista.matchAll(/data-expande="([^"]+)"/g)].map(m => m[1]));
referidos.filter(id => !id.endsWith("_")).forEach(id => assert(ids.includes(id), "Falta en la vista: " + id));
[...js.matchAll(/pintarAlerta\('(\w+)'/g)].forEach(m =>
    ["alertaItem_", "alertaNum_", "alertaSub_", "tablaAlerta_", "cardAlerta_"].forEach(p => assert(ids.includes(p + m[1]), "Falta en la vista: " + p + m[1])));

const columnas = {};
[...vista.matchAll(/<table id="(\w+)">([\s\S]*?)<\/thead>/g)].forEach(m => { columnas[m[1]] = (m[2].match(/<th\b/g) || []).length; });
assert.strictEqual(Object.keys(columnas).length, 17, "Cambió la cantidad de tablas.");

["gerencia-comercial-espera.css", "rutas-facturacion.css"].forEach(f => assert(vista.includes("~/Content/" + f + "?v="), "Falta " + f));
assert(vista.indexOf("gerencia-comercial-espera.js?v=") < vista.indexOf("rutas-facturacion.js?v="), "La ventana Cargando se carga antes.");
assert(js.includes("GerenciaComercialEspera.iniciar(") && css.includes(".gce-espera"), "La consulta debe mostrar la ventana Cargando.");
assert(/<div id="contenido" hidden>/.test(vista), "Sin datos no deben verse cifras vacías.");
assert(vista.includes("Criterios preliminares"), "Los umbrales sin validar deben avisarse.");

// ---- Publicación ------------------------------------------------------------
Object.keys(consultas).map(f => 'Content Include="App_Data\\RutasFacturacion\\' + f + '"').concat([
    'Content Include="Content\\rutas-facturacion.css"',
    'Content Include="Scripts\\App\\rutas-facturacion.js"',
    'Content Include="Views\\RutasFacturacion\\Index.cshtml"',
    'Compile Include="Controllers\\RutasFacturacionController.cs"'
]).forEach(e => assert(proyecto.includes(e), "No está registrado en el proyecto: " + e));

// ---- Permiso y menú ---------------------------------------------------------
const permiso = leer(raiz, "SqlMigrations", "RutasFacturacion", "01_permiso_menu.sql");
assert(permiso.includes("@Aplicar bit = 0") && permiso.includes("N'POS-SmartK66_DEV'"), "El script debe abrir en vista previa y en la base correcta.");
assert(!/INSERT\s+(INTO\s+)?dbo\.Rol_Permiso/i.test(permiso), "El permiso no se asigna a ningún rol.");
assert(permiso.includes("@MenuPadreId int = 570") && permiso.includes("N'Control.Menu.Dashboards_admin'"), "La entrada va dentro de Dashboards.");

module.exports = { columnas };
console.log("OK: contrato de Rutas vs Facturación (seguridad, consultas, vista, publicación y permiso).");
