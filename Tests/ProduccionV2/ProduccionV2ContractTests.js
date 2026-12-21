"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..", "..");
const ui = path.join(root, "DiamDev.Give.UI");

const controller = fs.readFileSync(
    path.join(ui, "Controllers", "ProduccionV2Controller.cs"), "utf8");
const sql = fs.readFileSync(
    path.join(ui, "App_Data", "dashboard_v2.sql"), "utf8");
const view = fs.readFileSync(
    path.join(ui, "Views", "ProduccionV2", "Index.cshtml"), "utf8");
const javascript = fs.readFileSync(
    path.join(ui, "Scripts", "App", "produccion-v2-shared.js"), "utf8");
const css = fs.readFileSync(
    path.join(ui, "Content", "produccion-v2-shared.css"), "utf8");
const project = fs.readFileSync(
    path.join(ui, "DiamDev.Give.UI.csproj"), "utf8");
const publishProfiles = fs.readdirSync(
    path.join(ui, "Properties", "PublishProfiles"))
    .filter(name => name.endsWith(".pubxml"))
    .map(name => ({
        name,
        content: fs.readFileSync(
            path.join(ui, "Properties", "PublishProfiles", name), "utf8")
    }));

assert(controller.includes("[Authorize]"),
    "El dashboard debe requerir una sesión autenticada.");
assert(!/\[Authorize\s*\([^\]]*(Roles|Users)\s*=/.test(controller),
    "Producción v2 no debe exigir roles o usuarios específicos.");
assert(controller.includes("DateTime.TryParseExact") &&
       controller.includes("< MaxRangeDays"),
    "El controlador debe validar formato, orden y tamaño del rango.");
assert(controller.includes("OdbcConnectionStringBuilder") &&
       controller.includes('connectionBuilder["CS"] = companySchema'),
    "El schema debe cambiarse mediante el constructor ODBC.");
assert(controller.includes("TryGetCompanySchema") &&
       controller.includes("companySchema = null") &&
       controller.includes("return false;"),
    "Una empresa desconocida debe rechazarse, no caer en GRACO.");
assert(controller.includes('Server.MapPath("~/App_Data/dashboard_v2.sql")'),
    "La consulta debe residir dentro de App_Data.");
assert(controller.includes("Trace.TraceError") &&
       !controller.includes("return Json(new { error = ex"),
    "Los detalles de una excepción no deben devolverse al navegador.");

assert.strictEqual((sql.match(/\?/g) || []).length, 2,
    "La consulta debe conservar exactamente dos parámetros posicionales.");
assert.strictEqual(
    (sql.match(/AND POS\."ItemCode" = D\."ItemCode"/g) || []).length,
    3,
    "Los ingresos diario, de rango y total deben filtrar el item planificado.");
[
    'AS "FamilyCode"',
    'AS "FamilyName"',
    'AS "TipoItem"',
    'AS "Turno"',
    'AS "Supervisor"',
    'AS "Motivo de Paro"',
    'AS "Tiempo de Paro"',
    'AS "Horas Paro Reportadas"',
    'AS "Registros Sin Tiempo Paro"',
    'AS "Cantidad Real Día"',
    'AS "Cantidad Real Turno"',
    'AS "Cantidad Real Rango"',
    'AS "Cantidad Hecha"'
].forEach(alias => assert(sql.includes(alias),
    "Falta la columna SQL requerida: " + alias));
assert(sql.includes('A."UDF1"') && sql.includes('A."UDF2"') &&
       sql.includes('A."UDF3"') && sql.includes('A."UDF4"'),
    "El SQL debe mapear supervisor, turno y datos de paro desde BEAS_ARBZEIT.");
assert.strictEqual((sql.match(/TRIM\(A\."UDF4"\) LIKE_REGEXPR/g) || []).length, 2,
    "El paro solo debe sumarse cuando UDF4 es numérico; lo demás se cuenta aparte.");
assert(sql.includes('D."ParoMinTurno" / 60.0'),
    "El paro se captura en minutos y debe exponerse en horas.");
assert(/DIAS_OT AS\s*\([\s\S]*?FROM INGRESOS_DIA\s+UNION\s+SELECT[\s\S]*?FROM HORAS_DIA/.test(sql) &&
       sql.includes('INNER JOIN DIAS_OT K'),
    "Los turnos con horas pero sin ingreso en IGN1 también deben aparecer.");
assert(!/TRAPLATZ"\s*\/\s*24/.test(sql),
    "La preparación (TRAPLATZ) está en horas y no debe dividirse entre 24.");
assert(sql.includes('SUM(A."MENGE_GUT") AS "CantidadRealTurno"'),
    "La cantidad del turno debe salir de las confirmaciones BEAS_ARBZEIT.MENGE_GUT.");
assert(!/11\s+AS\s+"HorasTurno"/.test(sql),
    "Las tasas por hora no deben conservar la normalización a un turno de 11 horas.");
assert(sql.includes('D."CantidadPlaneada" / D."HoraPlan"') &&
       sql.includes('D."CantidadRealTurno" / D."HoraRealDia"'),
    "Plan y real deben calcularse como tasas directas por hora.");
assert(sql.includes('A."DocDate",') && sql.includes('A."UDF2"'),
    "Las horas diarias deben agruparse por turno.");
assert(!sql.includes('UPPER(D."unitMsr") <> \'KG\''),
    "Los recursos cuya producción se mide en KG no deben excluirse.");
assert(!sql.includes('UPPER(D."Dscription") NOT LIKE \'%COPRODUCTO%\''),
    "La producción válida de coproductos de molinos no debe excluirse.");

assert(view.includes('@Url.Action("GetData", "ProduccionV2")'),
    "La vista debe consultar el controlador v2.");
assert(view.includes('~/Content/produccion-v2-shared.css'),
    "La vista debe cargar la hoja de estilos registrada.");
assert(view.includes('~/Scripts/App/produccion-v2-shared.js'),
    "La vista debe cargar la lógica registrada.");
assert(view.includes('wireFilterControls({ onDateChange: load })'),
    "Cambiar fechas debe consultar nuevamente al servidor.");
assert.strictEqual((view.match(/<canvas\b/g) || []).length, 11,
    "La UI debe contener las ocho gráficas existentes, motivos de paro y dos tendencias comparativas.");
assert.strictEqual((view.match(/<th\b[^>]*data-key=/g) || []).length, 25,
    "La tabla por turnos debe contener sus 25 columnas ordenables.");
[
    "Producto", "Recurso", "Familia", "Categoría", "Planta", "Estado OT",
    "Tipo de recurso", "OEE (preliminar)", "Paro reportado", "Sin reportar",
    "Disponible (sin programar)", "Error digitación (&gt; 12 h)", "Cambios de Molde",
    "Turnos con error de digitación",
    'data-key="Turno"', 'data-key="Supervisor"',
    'data-key="Motivo de Paro"', 'data-key="Horas Paro Reportadas"',
    'data-key="Cantidad Real Turno"', "P/Hr Plan", "P/Hr Real",
    'class="th-group"',
    "Cantidad producida en el tiempo", "Distribución de Motivos de Paro",
    "Detalle por OT / Posición / Recurso", "Exportar a Excel", "Descargar PDF",
    "Comparar por rango de fechas", "Comparar por OT + Posición"
].forEach(label => assert(view.includes(label),
    "La UI entregada perdió el elemento: " + label));
assert(view.includes("xlsx@0.18.5") && view.includes("xlsx.full.min.js"),
    "La vista debe cargar la dependencia fijada para exportar archivos XLSX.");
assert(view.includes('role="tab"') && view.includes('aria-selected="true"'),
    "Las pestañas deben exponer semántica accesible.");

const viewIds = new Set(
    [...view.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]));
const referencedIds = new Set(
    [...javascript.matchAll(/\$\('([^']+)'\)/g)].map(match => match[1]));
referencedIds.forEach(id => assert(viewIds.has(id),
    "JavaScript referencia un elemento que no existe en la vista: " + id));
assert(css.includes("thead tr:nth-child(2) th") &&
       css.includes("th.th-group") &&
       css.includes(".kpi .value.kpi-paro") &&
       css.includes(".kpi .value.kpi-oee") &&
       css.includes("tr.row-error") &&
       css.includes(".cmp-table") &&
       css.includes("@media print"),
    "Los estilos deben soportar encabezados, comparación, KPI de paro e impresión.");

const fillStart = javascript.indexOf("function fillTable(rows)");
const fillEnd = javascript.indexOf("// ---- tabla:", fillStart);
assert(fillStart >= 0 && fillEnd > fillStart,
    "No se encontró el render de la tabla.");
const fillTable = javascript.substring(fillStart, fillEnd);
assert(!fillTable.includes("innerHTML"),
    "La tabla no debe insertar valores SAP mediante innerHTML.");
assert(/function appendTextCell\([\s\S]*?cell\.textContent = /.test(javascript),
    "La tabla debe insertar valores SAP como texto.");
assert.strictEqual((fillTable.match(/appendTextCell\(tr,/g) || []).length, 25,
    "El cuerpo de la tabla debe renderizar una celda por cada uno de sus 25 encabezados.");
assert(!javascript.includes("innerHTML"),
    "Los datos SAP y títulos comparativos no deben insertarse mediante innerHTML.");
assert(javascript.includes("aggregateDailyQuantity"),
    "Las gráficas deben usar el agregador de cantidad diaria.");
assert(javascript.includes("'Cant.Real Turno'") &&
       javascript.includes("'P/Hr Plan'") &&
       javascript.includes("'P/Hr Real'"),
    "La exportación debe incluir cantidad por turno y las tasas con su nombre correcto.");
[
    "computeCambiosDeMolde",
    "apportionPlanPorDia",
    "computeTurnos",
    "desglosarDias",
    "computeOee",
    "RECURSO_CONFIG",
    "renderErrores",
    "enumerarDias",
    "plantaFromRecurso",
    "computeMotivoParoDist",
    "computeKpisData",
    "computeTrendSeries",
    "validateCompareRanges",
    "buildExportRows"
].forEach(name => assert(javascript.includes(name),
    "Falta la lógica requerida para el dashboard por turnos: " + name));
assert(javascript.includes("const TURNO_HORAS = 12"),
    "La capacidad nominal debe conservar dos turnos de 12 horas.");

[
    'Content Include="App_Data\\dashboard_v2.sql"',
    'Content Include="Content\\produccion-v2-shared.css"',
    'Content Include="Scripts\\App\\produccion-v2-shared.js"',
    'Content Include="Views\\ProduccionV2\\Index.cshtml"',
    'Compile Include="Controllers\\ProduccionV2Controller.cs"'
].forEach(entry => assert(project.includes(entry),
    "El archivo no está registrado en el proyecto: " + entry));
publishProfiles.forEach(profile => assert(
    !/<ExcludeApp_Data>\s*True\s*<\/ExcludeApp_Data>/i.test(profile.content),
    profile.name + " no debe excluir App_Data durante la publicación."));

console.log("OK: contrato MVC, SQL, UI, seguridad y publicación de Producción v2 verificados.");
