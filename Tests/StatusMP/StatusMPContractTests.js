"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..", "..");
const ui = path.join(root, "DiamDev.Give.UI");
const leer = (...partes) => fs.readFileSync(path.join(...partes), "utf8").replace(/\r\n/g, "\n");

const controller = leer(ui, "Controllers", "StatusMPController.cs");
const view = leer(ui, "Views", "StatusMP", "Index.cshtml");
const project = leer(ui, "DiamDev.Give.UI.csproj");
const migration = leer(root, "SqlMigrations", "StatusMP", "01_permiso_menu.sql");
const sqlDir = path.join(ui, "App_Data", "StatusMP");
const scripts = ["compras", "mp-stock", "pt", "plan"].map(n => "statusmp-" + n + "-viz.js");
const PERMISO = "Control.Dashboards.Ver_dashboard_StatusMP";

// ---- permiso y menú
assert(controller.includes('[StatusMPPermiso("' + PERMISO + '")]'), "El controlador debe exigir el permiso.");
assert(migration.includes("N'" + PERMISO + "'"), "El script debe registrar el mismo permiso que exige el controlador.");
assert(/@RolNombre nvarchar\(150\) = NULL;/.test(migration), "El script no debe asignar roles por omisión.");

// ---- controlador
assert(controller.includes("SessionStateBehavior.ReadOnly"), "Sin sesión de solo lectura las consultas corren una por una.");
assert(controller.includes('connectionBuilder["CS"] = CompanySchema') && controller.includes('"SBO_GRACO"') &&
       !/string empresa/.test(controller), "Status MP solo debe consultar Graco.");
assert(controller.includes("MaxJsonLengthBytes") && controller.includes("CommandTimeoutSeconds") &&
       controller.includes("SetNoStore"), "Faltan límites de respuesta, de tiempo o la directiva sin caché.");
assert(controller.includes("Trace.TraceError") && !controller.includes("error = ex"),
       "Los detalles internos no deben devolverse al navegador.");

// ---- consultas: una acción por archivo, alias citados y parámetros correctos
const acciones = [...controller.matchAll(/public JsonResult (Get\w+)\((.*?)\)\s*\{\s*return (Consultar|ConsultarRango)\("([\w.]+)"/g)]
    .map(m => ({ accion: m[1], rango: m[3] === "ConsultarRango", archivo: m[4] }));
assert.strictEqual(acciones.length, 9, "Deben existir nueve acciones de datos.");
assert.deepStrictEqual(acciones.map(a => a.archivo).sort(), fs.readdirSync(sqlDir).sort(),
    "Cada consulta debe tener su acción, sin archivos sobrantes.");

const consulta = {};
acciones.forEach(({ accion, rango, archivo }) => {
    const codigo = leer(sqlDir, archivo).split("\n").map(l => l.replace(/--.*$/, "")).join("\n");
    consulta[archivo] = codigo;
    assert.strictEqual((codigo.match(/\?/g) || []).length, rango ? 2 : 0, archivo + ": número de parámetros ODBC.");
    assert(!/\bAS\s+(?!")[A-Za-z]\w*\s*(,|\n)/.test(codigo.replace(/^\s*(WITH )?\w+ AS \($/gm, "")),
        archivo + ": HANA devuelve en mayúsculas los alias sin comillas y la página no los encuentra.");
    assert(!/;|\b(INSERT|UPDATE|DELETE|MERGE|DROP|ALTER|CREATE|CALL)\b/i.test(codigo), archivo + ": solo debe leer.");
    assert(project.includes('Content Include="App_Data\\StatusMP\\' + archivo + '"'), archivo + " no está en el proyecto.");
    assert(view.includes('@Url.Action("' + accion + '", "StatusMP")') && view.includes("accion: '" + accion + "'"),
        "La vista no usa " + accion + ".");
    const rangoVista = new RegExp("accion: '" + accion + "', nombre: '[^']+', rango: true").test(view);
    assert.strictEqual(rangoVista, rango, accion + ": la vista y el controlador no coinciden en el rango de fechas.");
});

// ---- documentos anulados: la factura anulada (Y) y su cancelación (C) suman cantidad positiva
assert(consulta["consumo_pt_vasos_papel.sql"].includes('h."CANCELED" = \'N\''));
assert.strictEqual((consulta["consumo_cliente_pt.sql"].match(/h\."CANCELED" = 'N'/g) || []).length, 2);
assert(consulta["leadtime_realizado_mp.sql"].includes('r."CANCELED" = \'N\''));
const compras = consulta["ordenes_compra_mp.sql"];
assert(compras.includes('o."CANCELED" = \'N\'') && compras.includes('fh."CANCELED" = \'N\''));
assert(/\(l\."LineStatus" = 'O' AND l\."OpenQty" > 0\)\s+OR o\."DocDate" BETWEEN \? AND \?/.test(compras),
    "Las órdenes abiertas deben venir aunque sean anteriores al rango.");
assert(consulta["consumo_general_cadena.sql"].includes('p."ME_LAGER"         AS "UnidadProducida"'),
    "Sin la unidad de BEAS la producción en cajas se leería como vasos.");

// ---- vista
assert(view.includes("requestId !== latestRequest"), "Una respuesta vieja no debe reemplazar a la más reciente.");
assert(view.includes('id="loadAlert"') && view.includes("mostrarFallas("), "Una consulta caída debe avisarse.");
assert(!/toISOString\(\)\.slice/.test(view), "Las fechas del rango deben ser locales, no UTC.");
assert(!/Luigi/.test(view), "La página no debe mostrar notas internas del desarrollo.");

// ---- publicación
[...scripts.map(n => "Scripts\\App\\" + n), "Content\\statusmp-viz.css", "Views\\StatusMP\\Index.cshtml"]
    .forEach(n => assert(project.includes('Content Include="' + n + '"'), n + " no está en el proyecto."));
["Controllers\\StatusMPController.cs", "App_Start\\StatusMPPermisoAttribute.cs"]
    .forEach(n => assert(project.includes('Compile Include="' + n + '"'), n + " no está en el proyecto."));
scripts.forEach(n => assert(view.includes("~/Scripts/App/" + n), "La vista no carga " + n));

console.log("OK: contrato de permiso, consultas, vista y publicación de Status MP.");
