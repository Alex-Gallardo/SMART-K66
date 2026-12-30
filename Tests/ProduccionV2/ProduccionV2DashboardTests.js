"use strict";

const assert = require("assert");
const path = require("path");

const dashboard = require(path.resolve(
    __dirname,
    "..",
    "..",
    "DiamDev.Give.UI",
    "Scripts",
    "App",
    "produccion-v2-shared.js"));

const core = dashboard.__test;

assert(core, "La lógica verificable del dashboard debe estar exportada.");

assert.strictEqual(
    core.normalizeFechaToISO("05/01/2026"),
    "2026-01-05",
    "DD/MM/YYYY debe normalizarse sin invertir día y mes.");
assert.strictEqual(
    core.normalizeFechaToISO("2026-08-31T00:00:00"),
    "2026-08-31",
    "Una fecha ISO debe conservar el día.");
assert.strictEqual(
    core.isoWeek("2021-01-01"),
    "2020-W53",
    "La semana ISO debe usar el año de semana correcto.");
assert.strictEqual(core.bucketKey("2026-08-31", "month"), "2026-08");
assert.strictEqual(core.bucketHours("2024", "year"), 8784);
assert.strictEqual(core.bucketHours("2025-02", "month"), 672);

const from = { value: "" };
const to = { value: "" };
dashboard.applyDatePreset("30d", from, to, new Date(2026, 7, 31, 21, 30));
assert.strictEqual(from.value, "2026-08-02", "30 días debe ser inclusivo.");
assert.strictEqual(to.value, "2026-08-31", "El preset debe usar la fecha local.");

const rows = [
    {
        Fecha: "2026-08-01", OT: 10, PosicionOT: 1, ItemID: "PT-1",
        CodigoRecurso: "R1", DescripcionRecurso: "Formadora",
        FamilyName: "PT VASOS", TipoItem: "Producto Terminado (PT)",
        "Cantidad Real Día": 100
    },
    {
        Fecha: "2026-08-01", OT: 10, PosicionOT: 1, ItemID: "PT-1",
        CodigoRecurso: "R2", DescripcionRecurso: "Empacadora",
        FamilyName: "PT VASOS", TipoItem: "Producto Terminado (PT)",
        "Cantidad Real Día": 100
    },
    {
        Fecha: "2026-08-02", OT: 10, PosicionOT: 1, ItemID: "PT-1",
        CodigoRecurso: "R1", DescripcionRecurso: "Formadora",
        FamilyName: "PT VASOS", TipoItem: "Producto Terminado (PT)",
        "Cantidad Real Día": 50
    }
];

const physicalTotal = core.aggregateDailyQuantity(rows, () => "total", false);
assert.strictEqual(
    physicalTotal.total,
    150,
    "La producción física no debe duplicarse por cada recurso de la OT.");

const perResource = core.aggregateDailyQuantity(
    rows,
    core.resourceLabel,
    true);
assert.deepStrictEqual(perResource, {
    "R1 — Formadora": 150,
    "R2 — Empacadora": 100
}, "El throughput debe desduplicarse dentro de cada recurso.");

const perFamily = core.aggregateDailyQuantity(
    rows,
    row => row.FamilyName,
    false);
assert.strictEqual(
    perFamily["PT VASOS"],
    150,
    "El desglose por familia debe reconciliar con el total físico.");

assert.strictEqual(
    core.resourceValue(rows[0]),
    "R1",
    "Los filtros deben identificar el recurso por código.");
assert.strictEqual(
    core.resourceLabel(rows[0]),
    "R1 — Formadora",
    "La UI debe conservar código y descripción del recurso.");

assert.strictEqual(core.normalizeTurno("1"), "Dia");
assert.strictEqual(core.normalizeTurno("Día"), "Dia");
assert.strictEqual(core.normalizeTurno("2"), "Noche");
assert.strictEqual(core.normalizeTurno("sin asignar"), "");
assert.strictEqual(core.TURNO_HORAS, 12,
    "La capacidad nominal debe ser de 12 horas por turno.");

assert.deepStrictEqual(
    core.enumerarDias("2024-02-28", "2024-03-01"),
    ["2024-02-28", "2024-02-29", "2024-03-01"],
    "La tendencia debe incluir todos los días calendario del rango.");
assert.deepStrictEqual(core.enumerarDias("2026-03-02", "2026-03-01"), [],
    "Un rango invertido no debe crear días.");

const shiftRows = [
    {
        Fecha: "2026-09-01", OT: 20, PosicionOT: 1, ItemID: "A",
        CodigoRecurso: "R1", DescripcionRecurso: "Formadora",
        Turno: "Dia", "Hora Real Día": 8, "Hora Plan": 20,
        "Cantidad Real Día": 100, "Cantidad Real Turno": 60
    },
    {
        Fecha: "2026-09-01", OT: 20, PosicionOT: 1, ItemID: "A",
        CodigoRecurso: "R1", DescripcionRecurso: "Formadora",
        Turno: "Noche", "Hora Real Día": 4, "Hora Plan": 20,
        "Cantidad Real Día": 100, "Cantidad Real Turno": 40
    },
    {
        Fecha: "2026-09-02", OT: 20, PosicionOT: 1, ItemID: "B",
        CodigoRecurso: "R1", DescripcionRecurso: "Formadora",
        Turno: "Dia", "Hora Real Día": 12, "Hora Plan": 20,
        "Cantidad Real Día": 60
    },
    {
        Fecha: "2026-09-02", OT: 20, PosicionOT: 1, ItemID: "C",
        CodigoRecurso: "R1", DescripcionRecurso: "Formadora",
        Turno: "Noche", "Hora Real Día": 14, "Hora Plan": 20,
        "Cantidad Real Día": 40
    },
    {
        Fecha: "2026-09-01", OT: 21, PosicionOT: 1, ItemID: "A",
        CodigoRecurso: "R2", DescripcionRecurso: "Formadora",
        Turno: "Dia", "Hora Real Día": 9, "Hora Plan": 6,
        "Cantidad Real Día": 25
    }
];

const shiftedQuantity = core.aggregateDailyQuantity(
    shiftRows.slice(0, 2),
    () => "total",
    false);
assert.strictEqual(shiftedQuantity.total, 100,
    "La cantidad diaria repetida en Día y Noche debe contarse una sola vez.");

const shiftInfo = core.computeTurnos(shiftRows, false);
const breakdown = (fecha, info) => core.desglosarDias([fecha], info);
const shift = (info, key) => info.turnos.get(key);

assert.strictEqual(shift(shiftInfo, "2026-09-01|Dia|R1").real, 8);
assert.strictEqual(shift(shiftInfo, "2026-09-01|Noche|R1").sinReportar, 8,
    "Las horas que faltan para 12 h sin paro reportado son Sin reportar, no Paro.");
assert.deepStrictEqual(breakdown("2026-09-01", shiftInfo), {
    real: 21, realReportado: 21, paro: 0, sinReportar: 15, disponible: 12,
    exceso: 0, turnosError: 0, turnosConReporte: 3
}, "Un turno ausente debe quedar disponible, no sumarse como sin reportar.");
assert.deepStrictEqual(breakdown("2026-09-02", shiftInfo), {
    real: 24, realReportado: 26, paro: 0, sinReportar: 0, disponible: 24,
    exceso: 2, turnosError: 1, turnosConReporte: 2
}, "El exceso sobre 12 h debe ir solo a Error digitación.");
assert.strictEqual(breakdown("2026-09-03", shiftInfo).disponible, 48,
    "Un día sin confirmaciones debe quedar completamente disponible.");

const baseRow = {
    Fecha: "2026-12-01", Turno: "1", OT: 1, PosicionOT: 1, ItemID: "A",
    "Cantidad Planeada": 100, "Hora Plan": 10
};
const machineRow = (code, description, values) => ({
    ...baseRow, CodigoRecurso: code, DescripcionRecurso: description, ...values
});

const withStop = core.computeTurnos([
    machineRow("X1", "PP FORMADORA", {
        "Hora Real Día": 7, "Horas Paro Reportadas": 2, "Registros Sin Tiempo Paro": 0
    }),
    machineRow("X1", "PP FORMADORA", {
        PosicionOT: 2, "Hora Real Día": 1, "Horas Paro Reportadas": 0,
        "Registros Sin Tiempo Paro": 3
    })
], false).turnos.get("2026-12-01|Dia|X1");
assert.strictEqual(withStop.real, 8);
assert.strictEqual(withStop.paro, 2);
assert.strictEqual(withStop.sinReportar, 2);
assert.strictEqual(withStop.filasSinParo, 1,
    "Los registros sin tiempo de paro no pueden superar el total de registros.");

const stopOverflow = core.computeTurnos([
    machineRow("X1", "PP FORMADORA", { "Hora Real Día": 10, "Horas Paro Reportadas": 5 })
], false).turnos.get("2026-12-01|Dia|X1");
assert.strictEqual(stopOverflow.error, true);
assert.strictEqual(stopOverflow.exceso, 3);
assert.strictEqual(stopOverflow.realCap + stopOverflow.paroCap, 12,
    "Reales y paro no deben sumar más de las 12 h del turno.");

// Máquinas agrupadas y en paralelo.
const injectorRows = [
    machineRow("PCMQ0016", "PC INYECTORA 01", { ItemID: "M1", "Hora Real Día": 10, "Cantidad Real Turno": 50 }),
    machineRow("pcmq0017", "PC INYECTORA 01 IB15", {
        PosicionOT: 2, ItemID: "M2", "Hora Real Día": 11, "Cantidad Real Turno": 60
    })
];
core.setResourceDescriptions(injectorRows);
assert.strictEqual(core.machineValue(injectorRows[1]), "PCMQ0016");
assert.strictEqual(core.machineLabel(injectorRows[1]), "PCMQ0016 — PC INYECTORA 01 (agrupada)");
const injector = core.computeTurnos(injectorRows, false);
assert.strictEqual(injector.maquinas.size, 1);
assert.strictEqual(injector.turnos.get("2026-12-01|Dia|PCMQ0016").real, 11,
    "En paralelo las horas del turno son la mayor de sus posiciones.");
assert.deepStrictEqual(core.aggregateShiftQuantity(injectorRows),
    { "PCMQ0016 — PC INYECTORA 01 (agrupada)": 110 });
assert.deepStrictEqual(core.computeHorasPorMaquina(injectorRows),
    { "PCMQ0016 — PC INYECTORA 01 (agrupada)": 11 });
assert.deepStrictEqual(core.computeUtilizacion(injectorRows),
    [["PCMQ0016 — PC INYECTORA 01 (agrupada)", 45.8]],
    "La utilización no debe pasar de 100% por sumar moldes en paralelo.");

// El código agrupador puede no tener filas propias: igual debe salir su nombre.
const labelOf = (code, description, loaded) => {
    const row = { CodigoRecurso: code, DescripcionRecurso: description };
    core.setResourceDescriptions(loaded || [row]);
    return core.machineLabel(row);
};
[
    ["PCMQ0017", "PCMQ0016 — PC INYECTORA 01 (agrupada)"],
    ["PCMQ0023", "PCMQ0022 — PC MEZCLADOR 01 MOLIDOS (agrupada)"],
    ["PCMQ0072", "PCMQ0070 — PC TERMOFORMADORA V1 (agrupada)"],
    ["PPMQ0013", "PPMQ0005 — PP FORMADORA 01 PAPEL BMP (agrupada)"],
    ["SLI01", "PPMQ0031 — PP SLITTER 01 PAPEL (agrupada)"],
    ["IMPPAP01", "PPMQ0015 — PP IMPRESORA 01 PAPEL (agrupada)"],
    ["ARMADO", "PCMQ0068 — PC ARMADO (agrupada)"]
].forEach(([code, expected]) => assert.strictEqual(
    labelOf(code, "DESCRIPCION DEL CODIGO " + code), expected));
new Set(Object.values(core.RECURSO_CONFIG).map(config => config.maquina).filter(Boolean))
    .forEach(machine => assert.notStrictEqual(
        labelOf(machine, null), `${machine} (agrupada)`,
        "Falta el nombre de la máquina agrupada " + machine + " en NOMBRE_MAQUINA."));
assert.strictEqual(
    labelOf("PPMQ0013", "PP FORMADORA PAPEL BMP BMI", [
        { CodigoRecurso: "PPMQ0005", DescripcionRecurso: "NOMBRE EN SAP" }
    ]),
    "PPMQ0005 — NOMBRE EN SAP (agrupada)",
    "La descripción de SAP tiene prioridad sobre el nombre fijo.");
assert.strictEqual(labelOf("X1", "PP FORMADORA"), "X1 — PP FORMADORA");
assert.strictEqual(labelOf("X1", null), "X1",
    "Un recurso sin agrupar no debe cambiar de etiqueta.");
core.setResourceDescriptions(injectorRows);

const parentOnly = core.computeTurnos([
    injectorRows[0], { ...injectorRows[0], PosicionOT: 3 }
], false).turnos.get("2026-12-01|Dia|PCMQ0016");
assert.strictEqual(parentOnly.error, false,
    "Dos posiciones simultáneas del código principal no son un error de digitación.");
assert.strictEqual(parentOnly.real, 10);

const parallelDays = ["2026-12-01", "2026-12-02", "2026-12-03"].flatMap(Fecha =>
    injectorRows.map(row => ({ ...row, Fecha })));
assert.strictEqual(core.computeCambiosDeMolde(parallelDays).total, 0,
    "Dos moldes corriendo a la vez no son un cambio de molde.");
const groupedSequence = core.computeCambiosDeMolde([
    machineRow("PCMQ0070", "PC TERMOFORMADORA V1", { ItemID: "A" }),
    machineRow("PCMQ0072", "PC TERMOFORMADORA Y BORDEADORA V1", { ItemID: "B", Turno: "2" })
]);
assert.strictEqual(groupedSequence.total, 1,
    "Dos códigos de la misma máquina no paralela comparten la secuencia de productos.");

// Tipos de recurso: los procesos manuales quedan fuera salvo que se pidan.
assert.strictEqual(core.infoRecurso({ CodigoRecurso: "ARMADO" }).tipo, "Proceso manual");
assert.strictEqual(core.infoRecurso({ CodigoRecurso: "Z", DescripcionRecurso: "PC MOLINO 01" }).tipo, "Auxiliar");
assert.strictEqual(core.infoRecurso({ CodigoRecurso: "Z", DescripcionRecurso: "PC EXTRUSORA 01" }).tipo, "Máquina");
const manualRows = [machineRow("PCMQ0068", "PC ARMADO", { "Hora Real Día": 8 })];
assert.strictEqual(core.computeTurnos(manualRows, false).maquinas.size, 0);
assert.strictEqual(core.computeTurnos(manualRows, true).maquinas.size, 1);

// Horas sin turno válido: no entran al turno, pero no se pierden en la gráfica.
assert.deepStrictEqual(core.computeHorasPorMaquina([
    machineRow("X1", "PP FORMADORA", { Turno: null, "Hora Real Día": 5 }),
    machineRow("X1", "PP FORMADORA", { "Hora Real Día": 4 })
]), { "X1 — PP FORMADORA": 9 });

// OEE: 5.5 h de 11 h × 80% de rendimiento.
const oeeRows = [machineRow("X1", "PP FORMADORA", { "Hora Real Día": 5.5, "Cantidad Real Turno": 44 })];
const oee = core.computeOee(core.computeTurnos(oeeRows, false));
assert(Math.abs(oee.disponibilidad - 0.5) < 1e-9);
assert(Math.abs(oee.rendimiento - 0.8) < 1e-9);
assert(Math.abs(oee.oee - 0.4) < 1e-9);
const fastOee = core.computeOee(core.computeTurnos(
    [{ ...oeeRows[0], "Cantidad Real Turno": 200 }], false));
assert.strictEqual(fastOee.rendimiento, 1, "El rendimiento se limita a 100% por turno.");
assert.strictEqual(fastOee.sospechosos, 1);
const errorOee = core.computeOee(core.computeTurnos(
    [{ ...oeeRows[0], "Hora Real Día": 15 }], false));
assert.strictEqual(errorOee.excluidos, 1);
assert.strictEqual(errorOee.oee, null, "Un turno con error de digitación no entra al OEE.");

assert.strictEqual(core.paroTexto({ "Horas Paro Reportadas": 1.5, "Tiempo de Paro": "90" }), "1.5 h");
assert.strictEqual(core.paroTexto({ "Horas Paro Reportadas": 0, "Tiempo de Paro": "!" }), "!");
core.setResourceDescriptions([]);

assert.deepStrictEqual(core.apportionPlanPorDia(shiftRows), {
    "2026-09-01": 16,
    "2026-09-02": 10
}, "El plan debe prorratearse por combinación y día, sin duplicarse por turno.");

const cambios = core.computeCambiosDeMolde(shiftRows);
assert.strictEqual(cambios.total, 2,
    "A→B y B→C deben contarse como dos cambios de molde.");
assert.strictEqual(cambios.recursosConCambio.size, 1,
    "Recursos con la misma descripción no deben mezclarse si el código cambia.");
assert.strictEqual(cambios.porRecursoCount["R1 — Formadora"], 2);
assert.strictEqual(cambios.porRecursoCount["R2 — Formadora"], 0);
assert.strictEqual(cambios.porDiaRecurso["2026-09-02|R1"], 2);

assert.strictEqual(core.plantaFromRecurso({ CodigoRecurso: "pcmq0068" }), "PC",
    "La planta debe derivarse del código de recurso sin distinguir mayúsculas.");
assert.strictEqual(core.plantaFromRecurso({ DescripcionRecurso: "PP EXTRUSORA" }), "PP",
    "La descripción debe funcionar como respaldo cuando no hay código.");
assert.strictEqual(core.plantaFromRecurso({ CodigoRecurso: "R1", DescripcionRecurso: "PC ARMADO" }), null,
    "Un código presente y desconocido no debe reclasificarse usando la descripción.");
assert.strictEqual(core.plantaFromRecurso({}), null,
    "No se debe inventar una planta para recursos desconocidos.");

const motiveRows = [
    { "Motivo de Paro": "Mantenimiento" },
    { "Motivo de Paro": " mantenimiento " },
    { "Motivo de Paro": "" },
    { "Motivo de Paro": null }
];
for (let i = 0; i < 13; i++) motiveRows.push({ "Motivo de Paro": `Motivo ${i}` });
const motiveDistribution = core.computeMotivoParoDist(motiveRows);
assert.strictEqual(motiveDistribution.top[0].label, "Mantenimiento");
assert.strictEqual(motiveDistribution.top[0].count, 2,
    "Los motivos deben agruparse sin distinguir mayúsculas y conservando una etiqueta legible.");
assert.strictEqual(motiveDistribution.top.length, 12,
    "La gráfica debe limitar los motivos individuales para seguir siendo legible.");
assert.strictEqual(motiveDistribution.otrosCount, 2,
    "Los motivos fuera del top 12 deben agruparse en Otros.");
assert.strictEqual(motiveDistribution.sinRegistrar, 2,
    "Los valores vacíos deben contarse por separado.");

const oneDayKpis = core.computeKpisData(
    shiftRows.slice(0, 2),
    "2026-09-01",
    "2026-09-01",
    core.computeCambiosDeMolde(shiftRows.slice(0, 2)));
assert.strictEqual(oneDayKpis.sumReal, 12);
assert.strictEqual(oneDayKpis.sumPlan, 20,
    "El plan repetido por turno debe contarse una vez por OT/posición/recurso.");
assert.strictEqual(oneDayKpis.sumCant, 100,
    "La comparación debe usar la cantidad diaria desduplicada, no Cantidad Hecha repetida.");
assert.strictEqual(oneDayKpis.sumParo, 0);
assert.strictEqual(oneDayKpis.sumSinReportar, 12);
assert.strictEqual(oneDayKpis.sumDisponible, 0);

const twoResourceKpis = core.computeKpisData([
    { ...shiftRows[0], CodigoRecurso: "R1" },
    { ...shiftRows[0], CodigoRecurso: "R9" }
], "2026-09-01", "2026-09-01", null);
assert.strictEqual(twoResourceKpis.sumCant, 100,
    "Una OT que pasa por dos recursos no debe duplicar la cantidad producida.");
assert.strictEqual(oneDayKpis.capacidadTotal, 24);

const trend = core.computeTrendSeries(
    shiftRows,
    "2026-09-01",
    "2026-09-02",
    "day",
    cambios);
assert.deepStrictEqual(trend.real, [21, 24]);
assert.deepStrictEqual(trend.plan, [16, 10]);
assert.deepStrictEqual(trend.paro, [0, 0]);
assert.deepStrictEqual(trend.sinReportar, [15, 0]);
assert.deepStrictEqual(trend.exceso, [0, 2]);
assert.deepStrictEqual(trend.disponible, [12, 24]);
assert.deepStrictEqual(trend.capacidad, [48, 48]);
trend.keys.forEach((key, i) => assert.strictEqual(
    trend.real[i] + trend.paro[i] + trend.sinReportar[i] + trend.disponible[i],
    trend.capacidad[i],
    "Las categorías de horas deben sumar la capacidad de " + key));
assert.deepStrictEqual(trend.keys, ["2026-09-01", "2026-09-02"]);

const monthlyTrend = core.computeTrendSeries(
    shiftRows,
    "2026-09-01",
    "2026-09-02",
    "month",
    cambios);
assert.deepStrictEqual(monthlyTrend.keys, ["2026-09"]);
assert.deepStrictEqual(monthlyTrend.real, [45]);
assert.deepStrictEqual(monthlyTrend.capacidad, [96]);

assert.strictEqual(
    core.validateCompareRanges(
        "2026-09-01", "2026-09-02", "2026-09-03", "2026-09-04",
        "2026-09-01", "2026-09-30"),
    "");
assert(core.validateCompareRanges(
    "2026-09-02", "2026-09-01", "2026-09-03", "2026-09-04",
    "2026-09-01", "2026-09-30").includes("posterior"),
    "Los rangos invertidos deben rechazarse.");
assert(core.validateCompareRanges(
    "2026-08-31", "2026-09-01", "2026-09-03", "2026-09-04",
    "2026-09-01", "2026-09-30").includes("dentro"),
    "No se debe comparar silenciosamente fuera de los datos cargados.");

assert.strictEqual(
    core.filterRowsByRange(shiftRows, "2026-09-02", "2026-09-02").length,
    2,
    "El filtro comparativo por fecha debe incluir ambos extremos.");
assert.strictEqual(
    core.filterRowsByOtPosition(shiftRows, { ot: "20", pos: "1" }).length,
    4,
    "La selección de OT + posición debe comparar como texto para tolerar tipos del JSON.");

const exported = core.buildExportRows([
    {
        Fecha: "14/09/2026",
        OT: 1,
        PosicionOT: 2,
        DescripcionItem: "=CMD()",
        Turno: "1",
        "Tiempo de Paro": "90",
        "Horas Paro Reportadas": 1.5,
        "Cantidad Real Turno": 108,
        "Pieza*turnoPlan": 12.5,
        "Pieza*turnoReal": 9.82,
        "Eficiencia Dia": 80
    },
    {
        Fecha: "14/09/2026",
        OT: 1,
        PosicionOT: 2,
        Turno: "2",
        "Cantidad Real Turno": null
    }
]);
assert.strictEqual(Object.keys(exported[0]).length, 26,
    "Excel debe incluir las 25 columnas del detalle y las horas de paro.");
assert.strictEqual(exported[0]["Paro (h)"], 1.5);
assert.strictEqual(exported[1]["Paro (h)"], "",
    "Sin confirmación en BEAS el paro debe quedar vacío, no en cero.");
assert.strictEqual(exported[0].Fecha, "2026-09-14");
assert.strictEqual(exported[0].Turno, "Dia");
assert.strictEqual(exported[0]["Cant.Real Turno"], 108);
assert.strictEqual(exported[0]["P/Hr Plan"], 12.5);
assert.strictEqual(exported[0]["P/Hr Real"], 9.82);
assert.strictEqual(exported[1]["Cant.Real Turno"], "",
    "Un turno sin confirmación debe exportarse vacío, no como cero.");
assert.strictEqual(exported[0]["Descripción Item"], "'=CMD()",
    "El texto exportado no debe poder interpretarse como fórmula de Excel.");

console.log("OK: dashboard, comparación, plantas, motivos y exportación de Producción v2 verificados.");
