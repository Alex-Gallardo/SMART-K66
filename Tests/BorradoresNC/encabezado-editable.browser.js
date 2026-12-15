"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require(process.env.BNC_PLAYWRIGHT_PATH || "playwright");
const ui = path.resolve(__dirname, "../../DiamDev.Give.UI");
const read = file => fs.readFileSync(path.join(ui, file), "utf8");
const vista = read("Views/BorradorNc/Index.cshtml");
const encabezado = ["bncClienteNombre", "bncNit", "bncDireccion", "bncCorreo"]
    .map(id => vista.match(new RegExp('<input[^>]+id="' + id + '"[^>]+>'))[0]).join("");

(async () => {
    const browser = await chromium.launch({ channel: "chrome", headless: true });
    try {
        const page = await browser.newPage();
        const errores = [];
        page.on("pageerror", error => errores.push(error.message));
        await page.setContent(`
            <section id="bncApp" data-url-clientes="/clientes" data-url-serie="/serie"
                     data-url-facturas="/facturas" data-url-estado-factura="/estado" data-url-guardar="/guardar">
                <select id="bncEmpresa"><option value=""></option><option>GRACO</option><option>FAES</option></select>
                <select id="bncAgente" disabled></select>
                <div id="bncOperadoresCatalogo" hidden>
                    <span data-empresa="GRACO" data-codigo="1-SALA" data-agente="SALA DE VENTAS" data-encabezado-editable="true"></span>
                    <span data-empresa="GRACO" data-codigo="2-AGENTE" data-agente="AGENTE" data-encabezado-editable="false"></span>
                    <span data-empresa="FAES" data-codigo="4-SALA" data-agente="SALA DE VENTAS" data-encabezado-editable="true"></span>
                </div>
                <input id="bncFecha" type="date" value="2026-12-15" disabled>
                <div id="bncClienteCombobox"><input id="bncClienteCodigo"><div id="bncClienteDropdown"></div></div>
                <button id="bncBuscarCliente">Buscar cliente</button>
                ${encabezado}
                <div id="bncClientStripTitle"></div><div id="bncClientStripMeta"></div>
                <select id="bncMoneda"><option value=""></option><option>GTQ</option></select>
                <button id="bncBuscarFactura">Buscar factura</button>
                <table><tbody id="bncFacturaBody"></tbody></table>
                <select id="bncConcepto"><option value=""></option><option>DESCUENTO AUTORIZADO</option></select>
                <input id="bncImporte"><textarea id="bncDescripcion"></textarea>
                <button id="bncAgregarLinea">Agregar línea</button>
                <table><tbody id="bncLineBody"></tbody></table>
                <button id="bncGuardar">Guardar</button>
            </section>`);
        await page.addScriptTag({ content: read("Scripts/jquery-1.10.2.js") });
        await page.evaluate(() => {
            window.solicitudes = [];
            window.avisos = [];
            window.toastr = { warning: aviso => avisos.push(aviso), success() {} };
            $.fn.modal = function () { return this; };
            const componente = { crear: () => ({}) };
            window.BorradorNcFacturasDetalle = componente;
            window.BorradorNcDocumentosPrevios = componente;
            window.BorradorNcSapIndicadores = componente;
            $.ajax = ({ url, data }) => {
                solicitudes.push({ url, datos: data instanceof FormData ? Object.fromEntries(data) : data });
                const respuestas = {
                    "/clientes": [{ CardCode: "CL01", CardName: "Cliente SAP", LicTradNum: "123",
                        Address: "Dirección SAP", Email: "sap@example.test", Currency: "GTQ" }],
                    "/facturas": [{ DocNum: "100", DocDate: "2026-01-02", Moneda: "GTQ",
                        DocTotal: 100, Disponible: 100 }]
                };
                return $.Deferred().resolve({ ok: true, data: respuestas[url] }).promise();
            };
        });
        for (const js of ["Fechas", "Index"]) {
            await page.addScriptTag({ content: read("Scripts/App/BorradorNc-" + js + ".js") });
        }

        const campo = id => page.locator("#bnc" + id);
        const solicitudes = url => page.evaluate(url => window.solicitudes.filter(x => x.url === url), url);
        const elegirCliente = async () => {
            await campo("ClienteCodigo").fill("CL");
            await campo("ClienteDropdown").locator(".bnc-client-result").click();
        };
        const agregarFactura = async () => {
            await campo("BuscarFactura").click();
            await campo("FacturaBody").locator("tr").click();
            await campo("Concepto").selectOption("DESCUENTO AUTORIZADO");
            await campo("Importe").fill("25");
            await campo("Descripcion").fill("Ajuste de prueba");
            await campo("AgregarLinea").click();
            assert.equal(await campo("LineBody").locator(".bnc-remove-line").count(), 1);
        };

        await page.waitForFunction(() => document.querySelector("#bncClienteCodigo").disabled);
        assert.equal(await campo("ClienteNombre").isEditable(), false);
        assert.equal(await campo("Direccion").isEnabled(), false);
        await campo("Empresa").selectOption("GRACO");
        assert.equal(await campo("ClienteCodigo").isEnabled(), false);
        await campo("Agente").selectOption("1-SALA");
        for (const campoEditable of ["ClienteNombre", "Nit", "Direccion", "Correo"])
            assert.equal(await campo(campoEditable).isEditable(), true);
        await campo("Guardar").click();
        assert.match(await page.evaluate(() => window.avisos.at(-1)), /Seleccione un cliente/);
        await elegirCliente();
        assert.equal(await campo("ClienteNombre").inputValue(), "Cliente SAP");
        assert.equal(await campo("Nit").inputValue(), "123");
        await campo("ClienteNombre").fill("Cliente corregido");
        await campo("Nit").fill("");
        await campo("Direccion").fill("Dirección corregida");
        await campo("Correo").fill("corregido@example.test");
        await agregarFactura();
        await campo("Guardar").click();
        assert.match(await page.evaluate(() => window.avisos.at(-1)), /Ingrese el NIT/);
        assert.equal((await solicitudes("/guardar")).length, 0);
        await campo("Nit").fill("456");
        assert.match(await campo("ClientStripTitle").textContent(), /CL01 · Cliente corregido/);
        assert.match(await campo("ClientStripMeta").textContent(), /^456 /);
        page.once("dialog", dialog => dialog.dismiss());
        await campo("Agente").selectOption("2-AGENTE");
        assert.equal(await campo("Agente").inputValue(), "1-SALA");
        assert.equal(await campo("ClienteNombre").inputValue(), "Cliente corregido");
        await campo("Guardar").click();

        const [{ datos }] = await solicitudes("/guardar");
        assert.equal(datos.IdCliente, "CL01");
        assert.equal(datos.CodigoOperador, "1-SALA");
        assert.equal(datos.Nombre, "Cliente corregido");
        assert.equal(datos.Nit, "456");
        assert.equal(datos.Direccion, "Dirección corregida");
        assert.equal(datos.Correo, "corregido@example.test");
        assert.equal(datos["Detalles[0].Documento"], "100");
        assert.equal(await campo("ClienteNombre").isEditable(), false);

        await campo("Empresa").selectOption("FAES");
        assert.equal(await campo("Agente").inputValue(), "4-SALA");
        assert.equal(await campo("ClienteNombre").isEditable(), true);
        await campo("Empresa").selectOption("GRACO");
        await campo("Agente").selectOption("2-AGENTE");
        assert.equal(await campo("ClienteNombre").isEditable(), false);
        assert.equal(await campo("Nit").isEditable(), false);
        assert.equal(await campo("Direccion").isEditable(), true);
        await elegirCliente();
        assert.equal(await campo("ClienteNombre").inputValue(), "Cliente SAP");
        await agregarFactura();
        await campo("Guardar").click();
        const [, habitual] = await solicitudes("/guardar");
        assert.equal(habitual.datos.Nombre, "Cliente SAP");
        assert.equal(habitual.datos.Nit, "123");
        assert.deepEqual(errores, []);
        console.log("OK navegador: cambio de operador, precarga SAP, validación y guardado de ambos modos.");
    } finally {
        await browser.close();
    }
})().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
