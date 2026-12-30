const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const project = path.join(__dirname, "../..");
const layout = fs.readFileSync(path.join(project, "DiamDev.Give.UI/Views/Shared/_Layout.cshtml"), "utf8");
const menu = fs.readFileSync(path.join(project, "DiamDev.Give.UI/Views/Shared/_Menu.cshtml"), "utf8");
const migration = fs.readFileSync(path.join(project, "SqlMigrations/GerenciaComercial/01_permiso_menu.sql"), "utf8");
assert.doesNotMatch(layout, /Url\.Action\("Index",\s*"GerenciaComercial"\)/, "El layout no debe publicar el enlace a todos los usuarios");
assert.match(menu, /Url\.Action\(Item\.Action,\s*Item\.Controller\)/, "Un menú raíz con acción debe ser navegable");
assert.match(migration, /Control\.GerenciaComercial\.Ver/);
const csproj = fs.readFileSync(path.join(project, "DiamDev.Give.UI/DiamDev.Give.UI.csproj"), "utf8");
for (const name of ["Index", "Operaciones"]) {
    const view = fs.readFileSync(path.join(project, "DiamDev.Give.UI/Views/GerenciaComercial/" + name + ".cshtml"), "utf8");
    const assets = [...view.matchAll(/~\/((?:Content|Scripts)\/[^"?]+)/g)].map(m => m[1]);
    assert(assets.some(a => a.endsWith("espera.js")) && assets.some(a => a.endsWith("espera.css")), name + " carga la ventana de espera");
    assert(assets.findIndex(a => a.endsWith("espera.js")) === assets.findIndex(a => a.endsWith(".js")), name + " carga la ventana antes que los demás scripts");
    for (const asset of assets) assert(csproj.includes('<Content Include="' + asset.replace(/\//g, "\\") + '" />'), asset + " debe publicarse con el proyecto");
}
assert.doesNotMatch(migration, /INSERT\s+(?:INTO\s+)?dbo\.Rol_Permiso/i, "El permiso no debe asignarse a roles por defecto");

class Element {
    constructor(tag = "div") {
        this.tagName = tag; this.children = []; this.attributes = {}; this.listeners = {};
        this.hidden = false; this.disabled = false; this.value = ""; this.style = {};
        this.classList = { toggle() {} }; this._text = "";
    }
    set textContent(value) { this._text = String(value); this.children = []; }
    get textContent() { return this._text + this.children.map(child => child.textContent).join(""); }
    get childNodes() { return this.children; }
    get firstChild() { return this.children[0] || null; }
    dispatchEvent(event) { this.fire(event.type,event); return true; }
    appendChild(child) { this.children.push(child); return child; }
    replaceChildren(...children) { this._text = ""; this.children = children; }
    setAttribute(name, value) { this.attributes[name] = String(value); }
    getAttribute(name) { return this.attributes[name] || null; }
    addEventListener(name, callback) { (this.listeners[name] ||= []).push(callback); }
    fire(name, event = {}) { for (const callback of this.listeners[name] || []) callback(event); }
    getBoundingClientRect() { return { left: 0, width: 610 }; }
    querySelector(selector) { return selector === ".gc-modal-close" ? closeButton : null; }
    focus() {}
}

const ids = "gc gc-desde gc-hasta gc-empresa gc-moneda gc-estado gc-agente gc-cliente gc-alert gc-kpis gc-trend gc-trend-stats gc-trend-day gc-companies gc-products-top gc-agents-top gc-clients-top gc-updated gc-rows gc-count gc-page gc-prev gc-next gc-agente-wrap gc-cliente-wrap gc-search gc-size gc-export gc-modal gc-modal-body gc-modal-subtitle gc-modal-title gc-filters gc-refresh gc-advanced-apply gc-advanced-clear gc-explorer-content gc-unavailable gc-unavailable-title gc-access-scope gc-advance-company".split(" ");
const nodes = Object.fromEntries(ids.map(id => [id, new Element()]));
const closeButton = new Element("button");
const periods = ["today", "week", "month", "custom"].map(value => { const e = new Element("button"); e.setAttribute("data-period", value); return e; });
const currencies = ["GTQ", "USD"].map(value => { const e = new Element("button"); e.setAttribute("data-trend-currency", value); return e; });
const tabs = ["ventas", "pedidos", "clientes", "productos", "agentes", "pedidosSql", "clientesSql", "productosSql", "agentesSql"].map(value => {
    const e = new Element("button"); e.setAttribute("data-type", value);
    if (["productos", "clientesSql", "productosSql"].includes(value)) e.setAttribute("data-unavailable", { productos: "Productos SAP", clientesSql: "Clientes SQL", productosSql: "Productos SQL" }[value]);
    return e;
});
const root = nodes.gc;
for (const kind of ["resumen", "listar", "detalle", "exportar"]) root.setAttribute("data-" + kind, "/" + kind);
root.querySelectorAll = selector => ({ "[data-period]": periods, "[data-trend-currency]": currencies, "[data-type]": tabs })[selector] || [];
root.querySelector = selector => {
    const match = selector.match(/^\[data-type="([^"]+)"\]\[data-unavailable\]$/);
    return match ? tabs.find(tab => tab.getAttribute("data-type") === match[1] && tab.getAttribute("data-unavailable")) : null;
};
nodes["gc-modal"].hidden = true;
const document = {
    body: new Element("body"), activeElement: new Element(),
    getElementById: id => nodes[id], createElement: tag => new Element(tag), createElementNS: (_, tag) => new Element(tag),
    createTextNode: value => { const e = new Element("text"); e.textContent = value; return e; }, addEventListener() {}
};
let listCalls = 0;
const summary = {
    desde: "2026-10-27", hasta: "2026-10-28", actualizado: "2026-10-28 10:00", advertencias: [],
    ventas: [
        { Dia: "2026-10-27", Moneda: "GTQ", Empresa: "FAES", Neto: 1000, Facturas: 2, NotasCredito: 1 },
        { Dia: "2026-10-28", Moneda: "GTQ", Empresa: "BOLIK", Neto: 500, Facturas: 1, NotasCredito: 0 },
        { Dia: "2026-10-27", Moneda: "USD", Empresa: "GRACO", Neto: 10, Facturas: 1, NotasCredito: 0 }
    ], cobros: [], catalogos: [], pedidosK66: [], productos: [], agentes: [], clientes: []
};
const detail = { secciones: { Principal: [{ Documento: 123, Fecha: "2026-10-27", Cliente: "Cliente", CodigoCliente: "C1", Agente: "Ana", Moneda: "GTQ", Subtotal: 100, Impuesto: 12, Total: 112, Estado: "Cerrado", BASEVAT: 999 }], Productos: [{ CodigoProducto: "P1", Producto: "Artículo", Cantidad: 2, Unidad: "UN", PrecioUnitario: 50, Importe: 100 }] } };
async function fetchMock(url) {
    const endpoint = String(url).split("?")[0];
    if (endpoint === "/listar") listCalls++;
    const data = endpoint === "/resumen" ? summary : endpoint === "/detalle" ? detail : { filas: [{ Empresa: "FAES", Codigo: "123", Nombre: "Cliente", Tipo: "Factura", Fuente: "SAP", Fecha: "2026-10-27", Moneda: "GTQ", Importe: 112 }], total: 1 };
    return { ok: true, redirected: false, json: async () => data };
}
// Sustituto de la ventana de carga: cuenta las esperas abiertas y las mostradas.
const waits = { open: 0, total: 0, downloads: [] };
const espera = {
    iniciar() { waits.open++; waits.total++; let done = false; return () => { if (!done) { done = true; waits.open--; } }; },
    descartar() { waits.dismissed = (waits.dismissed || 0) + 1; },
    async descargar(address, name) { waits.downloads.push([address, name]); }
};
const source = fs.readFileSync(path.join(__dirname, "../../DiamDev.Give.UI/Scripts/App/gerencia-comercial.js"), "utf8");
vm.runInNewContext(source, { document, window: { location: {}, GerenciaComercialEspera: espera }, fetch: fetchMock, URLSearchParams, Intl, Date, setTimeout, clearTimeout });

(async () => {
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.match(nodes["gc-kpis"].textContent, /GTQ 1,500\.00/);
    assert.match(nodes["gc-kpis"].textContent, /USD 10\.00/);
    assert.match(nodes["gc-companies"].textContent, /GRACO/);
    assert(waits.total >= 2 && waits.open === 0, "Resumen y listado muestran la ventana de carga y la cierran");
    const shown = waits.total, listed = listCalls;
    nodes["gc-search"].fire("input"); await new Promise(resolve => setTimeout(resolve, 400));
    assert.equal(listCalls, listed + 1, "El buscador consulta después de la pausa");
    assert.equal(waits.total, shown, "Escribir en el buscador no muestra la ventana de carga");
    const before = listCalls;
    for (const type of ["productos", "clientesSql", "productosSql"]) {
        tabs.find(tab => tab.getAttribute("data-type") === type).fire("click");
        assert.equal(nodes["gc-explorer-content"].hidden, true);
        assert.match(nodes["gc-unavailable-title"].textContent, /en desarrollo/);
    }
    assert.equal(listCalls, before, "Las pestañas en desarrollo no deben consultar listados");
    tabs[0].fire("click");
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(nodes["gc-explorer-content"].hidden, false);
    assert.equal(listCalls, before + 1);
    const action = nodes["gc-rows"].children[0].children.at(-1).children[0];
    action.fire("click");
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(waits.total, shown + 2, "Cambiar de pestaña y abrir un detalle muestran la ventana de carga");
    assert.equal(waits.open, 0);
    assert.match(nodes["gc-modal-body"].textContent, /Documento y cliente/);
    assert.match(nodes["gc-modal-body"].textContent, /Artículo/);
    assert.doesNotMatch(nodes["gc-modal-body"].textContent, /BASEVAT/);
    for(const allowed of [true,false]){
        Object.values(nodes).forEach(n=>{n.listeners={};});
        const accessCalls=[];let release;
        nodes.gc.setAttribute("data-alcance","/alcance");
        nodes.gc.setAttribute("data-access-state","loading");
        const accessFetch=async url=>{
            accessCalls.push(String(url));
            if(String(url)==="/alcance"){
                await new Promise(resolve=>release=resolve);
                return {ok:true,redirected:false,json:async()=>({puedeConsultar:allowed,empresas:allowed?["FAES"]:[],agentes:allowed?[{company:"FAES",agentKey:"FAES|1",agentCode:"1",agent:"Agente FAES"}]:[]})};
            }
            return fetchMock(url);
        };
        vm.runInNewContext(source,{document,window:{location:{},GerenciaComercialEspera:espera},fetch:accessFetch,URLSearchParams,Intl,Date,setTimeout,clearTimeout,Event:class{constructor(type){this.type=type;}}});
        assert.deepEqual(accessCalls,["/alcance"],"Las fuentes esperan a que se valide Usuario_Empresa.");
        release();await new Promise(resolve=>setTimeout(resolve,0));
        if(allowed){
            assert.equal(nodes.gc.getAttribute("data-access-state"),"ready");
            assert.deepEqual(nodes["gc-empresa"].children.map(o=>o.value),["FAES"],"El selector solo ofrece empresas asignadas.");
            assert.deepEqual(nodes["gc-advance-company"].children.map(o=>o.value),["FAES"],"Avances usa las mismas empresas autorizadas.");
            assert.equal(nodes["gc-agente"].children[1].value,"FAES|1","El explorador usa identidad por empresa y código.");
        }else{
            assert.equal(nodes.gc.getAttribute("data-access-state"),"denied");
            assert.deepEqual(accessCalls,["/alcance"],"Sin asignaciones no se consultan totales ni listados.");
            assert.match(nodes["gc-access-scope"].textContent,/Sin agentes/);
        }
    }
    console.log("OK UI: indicadores, empresas, pestañas en desarrollo y modal de ventas.");
})().catch(error => { console.error(error); process.exitCode = 1; });
