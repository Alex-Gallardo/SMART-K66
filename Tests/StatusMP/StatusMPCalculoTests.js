"use strict";

// Cálculo de Status MP con datos inventados. Con dos argumentos (consumo completo y
// recortado por el controlador, en JSON) comprueba además que el recorte no cambia nada.
const assert = require("assert");
const fs = require("fs");
const path = require("path");

global.window = {};
global.document = {
    getElementById: () => null, querySelectorAll: () => [],
    documentElement: {}, createElement: () => ({ set textContent(v) { this.innerHTML = v; } })
};
global.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
const app = path.resolve(__dirname, "..", "..", "DiamDev.Give.UI", "Scripts", "App");
const MP = global.MPStockViz = require(path.join(app, "statusmp-mp-stock-viz.js"));
const PT = require(path.join(app, "statusmp-pt-viz.js"));
const Compras = require(path.join(app, "statusmp-compras-viz.js"));
const Plan = require(path.join(app, "statusmp-plan-viz.js"));
const casi = (a, b, msg) => assert(Math.abs(a - b) < 1e-6 * Math.max(1, Math.abs(b)), msg + ": " + a + " != " + b);

// ---- meses de la ventana
[MP, PT].forEach(m => {
    assert.strictEqual(m.__test.mesesDeVentana("2025-12-30", "2026-12-30"), 12);
    assert.strictEqual(m.__test.mesesDeVentana("2026-01-15", "2027-01-15"), 12, "«Hace un año a hoy» son 12 meses, no 13.");
    assert.strictEqual(m.__test.mesesDeVentana("2026-12-01", "2026-12-08"), 1);
});
assert.strictEqual(MP.__test.monthsBetween("2026-01-01", "2026-02-01"), 1);
assert.strictEqual(MP.__test.vasosPorUdm("CAJA 500U"), 500);
assert.strictEqual(MP.__test.vasosPorUdm("KG"), null);

// ---- bobina -> PP -> vaso, con producción en cajas
const ventana = { desde: "2025-12-15", hasta: "2026-12-15" };
const bobina = { ItemCode: "MP00012", Descripcion: "BOBINA PAPEL 940MM (18PE+280GSM)", UnidadInventario: "MTS", StockActual: 24000, Comprometido: 0, EnPedidoDeCompra: 0, StockDisponibleAprox: 24000 };
const orden = (n, fecha, producido, unidad, componente, consumo, buena) => ({
    OrdenNo: n, FechaOrden: fecha, ItemProducido: producido, DescripcionProducido: producido.startsWith("PT") ? "VASO PAPEL 08OZ SW" : "PP PARED",
    FamiliaProducido: "", UnidadProducida: unidad, Componente: componente, DescripcionComponente: "", UnidadConsumo: "",
    ConsumoReal: consumo, CantidadBuenaProducida: buena
});
MP.setStockData([bobina]);
MP.setGeneralConsumoData([
    orden(1, "2026-02-10", "PP00001", "UNIDAD", "MP00012", 12000, 120000),
    orden(2, "2026-02-20", "PT00001", "CAJA 500U", "PP00001", 60000, 120),
    orden(3, "2026-08-20", "PT00001", "CAJA 1000U", "PP00001", 60000, 60)
], ventana);
casi(MP.__test.produccionMes().get("PT00001"), 10000, "120 cajas de 500 y 60 de 1000 en 12 meses son 10,000 vasos/mes");
assert.strictEqual(MP.__test.unidad().modo, "vasos");
const m = MP.__test.materiales()[0];
casi(m.vasosPT[0].ratio, 0.1, "Metros de papel por vaso");
casi(m.monthlyRate, 1000, "Metros por mes");
casi(m.runwayMonths, 24, "Meses de cobertura");

// Una ventana sin órdenes al principio sigue siendo de 12 meses.
MP.setGeneralConsumoData([orden(2, "2026-12-10", "PT00001", "CAJA 500U", "MP00012", 1200, 24)], ventana);
casi(MP.__test.materiales()[0].monthlyRate, 100, "Consumo reciente repartido en la ventana consultada");

// ---- ventas de vasos
PT.setStockData([{ ItemCode: "PT00001", Descripcion: "VASO PAPEL 08OZ SW", UnidadInventario: "CAJA 500U", StockActual: 30, StockDisponibleAprox: 30 }]);
const venta = [{ FechaFactura: "2026-11-01", ItemCode: "PT00001", CantidadFacturada: 120 }];
PT.setConsumoData(venta, ventana);
casi(PT.__test.items()[0].monthlyRate, 10, "Venta mensual");
casi(PT.__test.items()[0].coberturaMeses, 3, "Meses de cobertura del vaso");
PT.setConsumoData(venta, { desde: "2020-01-01", hasta: "2026-07-01" });
casi(PT.__test.items()[0].monthlyRate, 5, "El rango se cuenta desde el arranque de SAP, no desde 2020");

// ---- compras y estado de carga
Compras.setRawData([{ OrdenNumero: 7, ItemCode: "MP00012", Descripcion: "BOBINA", CantidadPendiente: 5 }]);
assert.strictEqual(Compras.__test.filas()[0].orden, 7);
Plan.setPedidosRows([]);
assert.strictEqual(Plan._S.cargado.pedidos, true, "Cero pedidos abiertos es un dato, no una falla.");
Plan.setPedidosRows(null);
assert.strictEqual(Plan._S.cargado.pedidos, false, "Una consulta caída debe marcarse como no cargada.");

// ---- el recorte del controlador da el mismo resultado que el consumo completo
if (process.argv[3]) {
    const leer = i => JSON.parse(fs.readFileSync(process.argv[i], "utf8"));
    const completo = leer(2), cadena = leer(3);
    const calcular = filas => {
        MP.setStockData(leer(4));
        MP.setGeneralConsumoData(filas, ventana);
        const vasos = [...MP.__test.produccionMes()].filter(([k]) => /^PT1/.test(k)).sort();
        return JSON.parse(JSON.stringify({ materiales: MP.__test.materiales(), vasos }));
    };
    assert(cadena.length < completo.length && cadena.length > 0, "El recorte debe quitar filas ajenas al papel.");
    assert(!cadena.some(f => "EsBobinaPapel" in f || "GrupoProducido" in f), "Las columnas auxiliares no se envían.");
    const a = calcular(completo), b = calcular(cadena);
    assert(a.materiales.some(x => x.vasosPT.length), "Los datos de prueba deben enlazar bobinas con vasos.");
    assert.deepStrictEqual(b, a);
    console.log("OK: recorte de " + completo.length + " a " + cadena.length + " filas con resultado idéntico.");
}

console.log("OK: cálculo de Status MP.");
process.exit(0);
