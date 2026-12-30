"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { datos, HTML } = require("./datos-prueba.js");

// ---- Página mínima: guarda lo que el dashboard pinta, sin navegador ----------
class Nodo {
    constructor(tag) { this.tag = tag; this.hijos = []; this.clases = new Set(); this.dataset = {}; this.style = {}; this.atributos = {}; this.eventos = {}; this.value = ""; this.hidden = false; this.disabled = false; }
    get className() { return [...this.clases].join(" "); }
    set className(v) { this.clases = new Set(String(v).split(/\s+/).filter(Boolean)); }
    get classList() {
        const c = this.clases;
        return { add: x => c.add(x), remove: x => c.delete(x), contains: x => c.has(x), toggle: (x, si) => { if (si === undefined ? !c.has(x) : si) c.add(x); else c.delete(x); } };
    }
    get textContent() { return this.hijos.map(h => typeof h === "string" ? h : h.textContent).join(""); }
    set textContent(v) { this.hijos = [String(v)]; }
    appendChild(h) { h.parentNode = this; this.hijos.push(h); return h; }
    replaceChildren(...h) { this.hijos = []; h.forEach(x => this.appendChild(x)); }
    setAttribute(n, v) { this.atributos[n] = v; }
    addEventListener(n, f) { this.eventos[n] = f; }
    closest() { return null; }
    querySelectorAll() { return []; }
    querySelector() { return null; }
}
const elementos = {};
const porId = id => elementos[id] || (elementos[id] = new Nodo("div"));
global.document = {
    createElement: tag => new Nodo(tag),
    createTextNode: t => { const n = new Nodo("#text"); n.textContent = t; return n; },
    getElementById: porId,
    querySelector: s => { const m = s.match(/^#(\w+) tbody$/); return m ? porId(m[1] + ":tbody") : null; },
    querySelectorAll: () => [],
    addEventListener: () => { },
    documentElement: new Nodo("html"),
    body: Object.assign(new Nodo("body"), { dataset: { url: "/RutasFacturacion/GetData" } })
};
const ui = path.resolve(__dirname, "..", "..", "DiamDev.Give.UI");
const { RutasFacturacionDashboard: tablero, RutasFacturacionTools: herramientas, RutasFacturacionPagina: pagina } =
    require(path.join(ui, "Scripts", "App", "rutas-facturacion.js"));
const nucleo = tablero.__test;
const filasDe = tabla => porId(tabla + ":tbody").hijos;
const textos = fila => fila.hijos.map(c => c.textContent);

// ---- Qué cuenta como entregado ----------------------------------------------
[
    ["ENTREGADO", "2026-12-29 09:00", true], ["ENTREGADO", null, true], ["entregado ", null, true],
    ["NO ENTREGADO", "2026-12-29 09:00", false], ["INCIDENCIA", "2026-12-29 09:00", false], ["NO ENTREGADO", null, false],
    [null, "2026-12-29 09:00", true], ["", null, false]
].forEach(([MoEntregaRaw, FechaHoraEntrega, esperado]) =>
    assert.strictEqual(nucleo.fueEntregado({ MoEntregaRaw, FechaHoraEntrega }), esperado, `${MoEntregaRaw} / ${FechaHoraEntrega}`));

// ---- Rutas e indicadores del día --------------------------------------------
const { kpis, rutas } = nucleo.cargar(datos());
assert.strictEqual(rutas.length, 4, "Una fila por ruta, aunque el vehículo salga dos veces.");
assert.deepStrictEqual(rutas.filter(r => r.Vehiculo === "P-100").map(r => r.NumCajas), [23, 20]);
assert.deepStrictEqual(filasDe("tablaRutas").map(f => textos(f)[1]), ["Cerrada", "Abierta", "Anulada", "Borrador"], "Se listan todos los estados.");
assert.strictEqual(rutas[0].ProductoSurtido, true);
assert.strictEqual(rutas[0].EficienciaEntregas, (18 / 23) * 100, "Lo no entregado no suma aunque tenga hora.");
assert.strictEqual(textos(filasDe("tablaRutas")[1])[11], "⚠ sin registrar");

assert.deepStrictEqual(kpis.efEntregas, {
    cajasConfirmadas: 18, cajasExport: 50, cajasRecoge: 4, denCajas: 93, pctCajas: (68 / 93) * 100,
    paradasConfirmadas: 2, paradasExport: 1, paradasRecoge: 1, denParadas: 5, pctParadas: 60
});
assert.strictEqual(kpis.cajas.facturas, 49);
assert.strictEqual(kpis.cajas.entregasSap, 8, "Las entregas en espera de Créditos no cuentan.");
assert.strictEqual(kpis.cajasEnCreditos, 9);
assert.strictEqual(kpis.cajas.rutas, 77, "Los traslados no entran en la razón.");
assert.strictEqual(kpis.pendientesAlDia, 1, "Solo cuentan las confirmadas.");

// ---- Detalle, filtros y selección -------------------------------------------
filasDe("tablaRutas")[0].eventos.click();
const detalle = filasDe("tablaDetalle").map(textos);
assert.strictEqual(porId("tituloDetalle").textContent, "Detalle de Ruta — RG26-0001 · P-100");
assert.strictEqual(detalle.length, 4, "La factura 1001 se abre en sus dos productos.");
assert(detalle[0][5].includes("Carga Mixta"));
assert.strictEqual(detalle[2][2], HTML, "Un nombre con HTML se muestra como texto.");
assert.strictEqual(detalle[2][8], "No entregado");
assert.strictEqual(detalle[3][3], "5001 · pendiente de facturar");
assert.strictEqual(detalle[3][8], "Entregado (sin hora)");

// ---- Facturas sin ruta ------------------------------------------------------
const tipos = Object.fromEntries(nucleo.facturasSinRuta(datos().facturasEncabezado).map(f => [f.NumeroFactura, f.Tipo]));
assert.deepStrictEqual(tipos, { 1050: "Local", 1060: "Interempresa", 2000050: "Exportación", 99000001: "De entrega" });
assert.strictEqual(porId("alertaNum_sinruta").textContent, "1", "Interempresa, serie 99 y lo reciente no generan alerta.");
assert.strictEqual(porId("kpiFactSinRuta").textContent, "2");

// ---- Alertas y tendencias ---------------------------------------------------
assert.strictEqual(porId("alertaNum_noentregadas").textContent, "2");
assert.strictEqual(porId("alertaNum_liquidar").textContent, "1");
assert.deepStrictEqual(textos(filasDe("tablaAlerta_liquidar")[0]).slice(0, 3), ["2026-12-15", "RG26-0900", "Cerrada"]);
assert.strictEqual(porId("kpiCambiosTotal").textContent, "2");
assert(porId("kpiCambiosSub").textContent.includes("1 sin respaldo SAP"), "El código se busca sin distinguir mayúsculas.");
assert.deepStrictEqual(nucleo.grupoMotorista("Ana López"), { grupo: "PROVEEDOR", empresa: "TRANSPORTE OSORIO" });
assert.deepStrictEqual(nucleo.grupoMotorista("Juan Pérez"), { grupo: "GP", empresa: "GP" }, "El NIT propio se reconoce con guion.");
assert.deepStrictEqual(nucleo.grupoMotorista("TRANSPORTE NUEVO - Luis"), { grupo: "PROVEEDOR", empresa: "NIT 9991" });

const ana = nucleo.calcularCalificaciones(datos().confirmacionMotoristas).find(g => g.Piloto === "Ana López");
assert.deepStrictEqual([ana.Aplica, ana.Conf, ana.Falla, ana.FallaAtrib, ana.LiqOk, ana.Suficiente], [12, 11, 1, 1, 0, true]);
const esperada = (45 * (11 / 12) + 20 * (11 / 12) + 20 * 1 + 15 * 0);
assert(Math.abs(ana.Score - esperada) < 1e-9, "Calificación: " + ana.Score);
assert.strictEqual(Object.values(nucleo.PESOS_SCORE).reduce((a, b) => a + b), 100);
assert.deepStrictEqual(nucleo.estadisticasCiclo([{ dias: 1 }, { dias: 5 }, { dias: 2 }, { dias: 2 }]),
    { n: 4, mediana: 2, promedio: 2.5, enMeta: 75, tardias: 25 });

// ---- Todas las tablas: cada fila tiene tantas celdas como su encabezado ------
const vista = fs.readFileSync(path.join(ui, "Views", "RutasFacturacion", "Index.cshtml"), "utf8");
const revisarTablas = () => [...vista.matchAll(/<table id="(\w+)">([\s\S]*?)<\/thead>/g)].forEach(([, id, encabezado]) => {
    const columnas = (encabezado.match(/<th\b/g) || []).length;
    const filas = filasDe(id);
    assert(filas.length > 0, id + " no se pintó.");
    filas.forEach(f => assert.strictEqual(f.hijos.reduce((n, c) => n + (c.colSpan || 1), 0), columnas, id + ": columnas."));
});
const conAlerta = datos();
conAlerta.confirmacionMotoristas.forEach(r => { if (r.Fecha === "2026-12-29") { r.MoEntregaRaw = null; r.FechaHoraEntrega = null; } });
conAlerta.confirmacionMotoristas.push(...conAlerta.confirmacionMotoristas.slice(0, 3).map((r, i) => Object.assign({}, r, { NombreCliente: "Extra " + i })));
tablero.setRawData(conAlerta);
filasDe("tablaRutas")[0].eventos.click();
assert.strictEqual(porId("alertaNum_diaconf").textContent, "1");
assert.strictEqual(porId("alertaNum_app").textContent, "1");
tablero.setRawData(datos());
revisarTablas();

tablero.setRawData({ fechaReferencia: "2026-12-29", fechaHoy: "2026-12-30" });
revisarTablas();
assert.strictEqual(porId("kpiEficiencia").textContent, "—");
assert.strictEqual(porId("tituloDetalle").textContent, "Detalle de Ruta, seleccionada en cuadro de arriba", "La selección se suelta si la ruta ya no está.");

const sinSap = Object.assign(datos(), { respaldoCambios: [], respaldoCambiosError: true });
tablero.setRawData(sinSap);
assert(!porId("kpiCambiosSub").textContent.includes("sin respaldo"), "Si SAP no respondió no se afirma que falte respaldo.");

// ---- Excel ------------------------------------------------------------------
const libro = herramientas.crearXlsx([{ nombre: "Rutas", filas: [[{ t: "s", v: "A & <B>", b: true }], [{ t: "n", v: 5 }]] }]);

// ---- Consulta: ventana Cargando, errores y respuestas fuera de orden ----------
(async () => {
    const bytes = Buffer.from(await libro.arrayBuffer());
    assert.strictEqual(bytes.subarray(0, 2).toString(), "PK");
    assert(bytes.includes("A &amp; &lt;B&gt;"));

    let abiertas = 0;
    global.window = { GerenciaComercialEspera: { iniciar: () => { abiertas++; return () => { abiertas--; }; } }, location: { reload: () => { recargas++; } } };
    let recargas = 0;
    const errorConsola = console.error;
    console.error = () => { };
    const respuesta = (status, cuerpo, resto) => Object.assign({ ok: status === 200, status, redirected: false, url: "", json: async () => { if (cuerpo === null) throw new SyntaxError("no es JSON"); return cuerpo; } }, resto);
    const contenido = porId("contenido"), estado = porId("status");
    porId("fecha").value = "2026-12-29"; porId("empresa").value = "GRACO";

    let pedida;
    global.fetch = async direccion => { pedida = direccion; assert.strictEqual(abiertas, 1, "La ventana se abre antes de consultar."); return respuesta(200, datos()); };
    contenido.hidden = true;
    await pagina.cargar();
    assert.strictEqual(pedida, "/RutasFacturacion/GetData?fecha=2026-12-29&empresa=GRACO");
    assert.strictEqual(contenido.hidden, false);
    assert.strictEqual(abiertas, 0, "La ventana se cierra al terminar.");
    assert(estado.textContent.startsWith("Actualizado"));

    for (const [caso, mensaje] of [
        [async () => respuesta(403, { error: "No tienes permiso." }), "No tienes permiso."],
        [async () => respuesta(500, null), "No fue posible consultar los datos. Intenta nuevamente o contacta a IT."],
        [async () => { throw new TypeError("Failed to fetch"); }, "No hay conexión con el servidor. Intenta nuevamente."],
        [async () => respuesta(200, null, { redirected: true, url: "https://k66/Seguridad/Login?ReturnUrl=x" }), "La sesión terminó. Vuelve a iniciar sesión."]
    ]) {
        contenido.hidden = false;
        global.fetch = caso;
        await pagina.cargar();
        assert.strictEqual(estado.textContent, mensaje);
        assert.strictEqual(contenido.hidden, true, "Con un error no deben quedar cifras de otra consulta.");
        assert.strictEqual(abiertas, 0, "La ventana también se cierra con error.");
    }
    assert.strictEqual(recargas, 1);

    const pendientes = [];
    global.fetch = () => new Promise(listo => pendientes.push(listo));
    const primera = pagina.cargar(), segunda = pagina.cargar();
    pendientes[1](respuesta(200, datos()));
    await segunda;
    pendientes[0](respuesta(200, { fechaReferencia: "2026-12-01", fechaHoy: "2026-12-30" }));
    await primera;
    assert.strictEqual(filasDe("tablaRutas").length, 4, "Una respuesta vieja no debe reemplazar a la última.");
    assert.strictEqual(abiertas, 0);

    porId("fecha").value = "";
    await pagina.cargar();
    assert.strictEqual(estado.textContent, "Selecciona una fecha.");
    console.error = errorConsola;
    console.log("OK: cálculos, tablas, Excel y consulta de Rutas vs Facturación.");
})().catch(error => { console.log(error); process.exit(1); });
