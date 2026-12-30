// Dashboard Rutas vs Facturación.
//
// RutasFacturacionController.GetData entrega filas de dos orígenes que no se conocen entre sí:
// las rutas (SQL Server, APK66) y los documentos de SAP (HANA). El cruce y todos los indicadores
// se calculan aquí. Las reglas de negocio están explicadas en docs/RutasFacturacion.md.
//
// Todo dato se pinta como texto (textContent): clientes, pilotos y observaciones son texto libre.

const RutasFacturacionDashboard = (() => {
    'use strict';
    const $ = id => document.getElementById(id);
    const SIN_DATO = '—';

    // ---- Construcción de tablas ----------------------------------------------
    function nodo(etiqueta, clase, contenido, titulo) {
        const el = document.createElement(etiqueta);
        if (clase) el.className = clase;
        if (titulo) el.title = titulo;
        [].concat(contenido === undefined || contenido === null ? [] : contenido)
            .forEach(c => el.appendChild(typeof c === 'object' ? c : document.createTextNode(String(c))));
        return el;
    }
    // Contenido: texto, número, nodo o lista de ellos. Vacío se muestra como raya.
    const td = (contenido, clase) =>
        nodo('td', clase, contenido === null || contenido === undefined || contenido === '' ? SIN_DATO : contenido);
    const num = (contenido, clase) => td(contenido, 'num' + (clase ? ' ' + clase : ''));
    const tr = (celdas, clase) => nodo('tr', clase, celdas);
    function filaMensaje(columnas, texto) {
        const celda = nodo('td', 'sub', texto);
        celda.colSpan = columnas;
        return tr([celda]);
    }
    const cuerpoDe = idTabla => document.querySelector('#' + idTabla + ' tbody');
    function pintarFilas(idTabla, filas, columnas, mensajeVacio) {
        const tbody = cuerpoDe(idTabla);
        if (tbody) tbody.replaceChildren(...(filas.length ? filas : [filaMensaje(columnas, mensajeVacio)]));
    }
    // Rellena un filtro y devuelve la selección, o '' si ese valor ya no existe en los datos.
    function poblarSelect(id, valores, actual, textoTodos) {
        const sel = $(id);
        if (!sel) return actual;
        const opcion = (valor, texto) => { const o = nodo('option', '', texto); o.value = valor; return o; };
        sel.replaceChildren(opcion('', textoTodos), ...valores.map(v => opcion(v, v)));
        sel.value = valores.includes(actual) ? actual : '';
        return sel.value;
    }
    const distintos = valores => Array.from(new Set(valores.filter(Boolean))).sort();
    const plural = (n, uno, varios) => n === 1 ? uno : varios;

    function hoyLocal() {
        const d = new Date(), dos = n => String(n).padStart(2, '0');
        return d.getFullYear() + '-' + dos(d.getMonth() + 1) + '-' + dos(d.getDate());
    }

    // ---- Estado de la pantalla -----------------------------------------------
    let data = {};
    let rutasResumen = [];
    let selectedRuta = null;
    let modoUnidad = 'cajas';
    let modoReserva = 'aldia';
    let diasTendencia = 30;
    const filtros = { vehiculo: '', piloto: '', bodega: '', tipoVehiculo: '', bodegaLinea: '' };
    let filtroGrupoMotorista = '';
    let filtroEmpresaMotorista = '';
    let filtroGrupoScore = '';

    const fmt = n => {
        if (n === null || n === undefined || isNaN(n)) return '—';
        return Number(n).toLocaleString('es-GT', { maximumFractionDigits: 0 });
    };

    const fmtPct = n => {
        if (n === null || n === undefined || isNaN(n)) return '—';
        return Number(n).toFixed(1) + '%';
    };

    const fmtRatio = n => {
        if (n === null || n === undefined || isNaN(n)) return '—';
        return Number(n).toFixed(2);
    };

    function effClass(pct) {
        if (pct === null || pct === undefined || isNaN(pct)) return '';
        if (pct >= 90) return 'eff-good';
        if (pct >= 60) return 'eff-warn';
        return 'eff-bad';
    }

    // Criterios preliminares del paquete original, pendientes de validar por Logística.
    // Cambiarlos aquí actualiza colores, alertas y textos.
    const UMBRALES = {
        facturadoConRutaBueno: 98,
        facturadoConRutaAlerta: 90,
        ratioDesvioBueno: 0.05,
        ratioDesvioAlerta: 0.15,

        diasMargenRuta: 3,

        diasLiquidar: 3,
        minParadasScore: 10,
        scoreBueno: 90,
        scoreAlerta: 75,
        alertaAppDias: 14,
        alertaAppMinParadas: 3,
        alertaAppPctSinResp: 20,
        hrRegresoPctAlerta: 5,
        alertaDiasConfirmacion: 14,
        alertaDiaMinParadas: 5,
        confirmacionDiaMin: 85,
        cicloDiasMeta: 2,
        cicloBueno: 90,
        cicloAlerta: 75
    };

    function nivelConteo(n) {
        if (n === null || n === undefined || isNaN(n)) return null;
        return n > 0 ? 'bad' : 'good';
    }

    function nivelPctRuta(pct) {
        if (pct === null || pct === undefined || isNaN(pct)) return null;
        if (pct >= UMBRALES.facturadoConRutaBueno) return 'good';
        if (pct >= UMBRALES.facturadoConRutaAlerta) return 'warn';
        return 'bad';
    }

    // La razón ideal es 1: por arriba falta asignar ruta, por debajo las rutas llevan más de lo facturado ese día.
    function nivelRatio(r) {
        if (r === null || r === undefined || isNaN(r)) return null;
        const d = Math.abs(r - 1);
        if (d <= UMBRALES.ratioDesvioBueno) return 'good';
        if (d <= UMBRALES.ratioDesvioAlerta) return 'warn';
        return 'bad';
    }

    function marcarNivel(elValor, nivel) {
        if (!elValor) return;
        ['eff-good', 'eff-warn', 'eff-bad'].forEach(c => elValor.classList.remove(c));
        if (nivel) elValor.classList.add('eff-' + nivel);
        const card = elValor.closest('.kpi');
        if (card) {
            ['kpi-good', 'kpi-warn', 'kpi-bad'].forEach(c => card.classList.remove(c));
            if (nivel) card.classList.add('kpi-' + nivel);
        }
    }

    function fechaFinVentana() {
        return String(data.fechaHoy || hoyLocal()).slice(0, 10);
    }

    function enVentana(fecha, dias) {
        const f = String(fecha || '').slice(0, 10);
        if (!f) return false;
        const fin = fechaFinVentana();
        return f <= fin && f >= sumarDias(fin, -(dias - 1));
    }

    function pintarBotonesVentana() {
        document.querySelectorAll('.ventana-sel button[data-dias]').forEach(b => {
            const activo = Number(b.dataset.dias) === diasTendencia;
            b.classList.toggle('active', activo);
            b.setAttribute('aria-pressed', activo ? 'true' : 'false');
        });
    }

    function tieneFactura(row) {
        const v = row.NumeroFactura;
        return v !== null && v !== undefined && String(v).trim() !== '';
    }

    // NO ENTREGADO e INCIDENCIA nunca cuentan como entrega, aunque el piloto haya registrado visita y hora.
    // La hora sola también confirma: hay entregas antiguas sin resultado escrito.
    function fueEntregado(r) {
        const resultado = respuestaDe(r);
        if (resultado) return resultado === 'ENTREGADO';
        return !vacio(r.FechaHoraEntrega);
    }

    function soloHora(v) {
        if (!v) return '—';
        const s = String(v).trim();
        const m = s.match(/(\d{1,2}):(\d{2})(:\d{2})?\s*$/);
        if (m) return m[1].padStart(2, '0') + ':' + m[2];
        return s;
    }

    // SAP copia este comentario del pedido a la entrega: espera a Créditos, no es atraso de facturación.
    function esCreditosConfirma(e) {
        const c = e.ComentarioEntrega;
        if (c === null || c === undefined) return false;
        return String(c).toUpperCase().indexOf('CREDITOS CONFIRMA') !== -1;
    }

    function esTraslado(r) {
        return (r.TipoDocumento || '').trim().toUpperCase() === 'TRASLADO';
    }

    function esEntrega(r) {
        return (r.TipoDocumento || '').trim().toUpperCase() === 'ENTREGA';
    }

    // No hay entrega que confirmar: el cliente o el agente retira en planta.
    function esClienteRecoge(r) {
        const veh = (r.Vehiculo || '').trim().toUpperCase();
        if (veh === 'CLIENTE' || veh === 'AGENTE') return true;
        return (r.NombreDespacho || '').toUpperCase().indexOf('CLIENTE RECOGE') !== -1;
    }

    // La serie 200 de SAP es la de facturas de exportación.
    function esExportacion(r) {
        if ((r.TipoDocumento || '').trim().toUpperCase() !== 'FACTURA') return false;
        if ((r.TipoRuta || '').trim().toUpperCase() === 'EXPORTACION') return true;
        const doc = String(r.NumeroFactura || r.NumeroDocumento || '').trim();
        return doc.indexOf('200') === 0;
    }

    function claseParada(r) {
        if (esClienteRecoge(r)) return 'CLIENTE_RECOGE';
        if (esExportacion(r)) return 'EXPORTACION';
        return null;
    }

    function etiquetaClaseParada(r) {
        const c = claseParada(r);
        if (c === 'CLIENTE_RECOGE') return 'Cliente recoge';
        if (c === 'EXPORTACION') return tieneFactura(r) ? 'Exportación · despachada' : 'Exportación';
        return null;
    }

    function distinctCount(filas, campo) {
        const s = new Set();
        filas.forEach(r => {
            const v = r[campo];
            if (v !== null && v !== undefined && String(v).trim() !== '') s.add(String(v).trim());
        });
        return s.size;
    }

    function computeKpis() {
        const entregasAbiertas = data.entregas.filter(e => e.EstadoEntrega === 'O');
        const enCreditos = entregasAbiertas.filter(esCreditosConfirma);
        const sinFacturar = entregasAbiertas.filter(e => !esCreditosConfirma(e));
        const rutasSinTraslado = data.rutas.filter(r => !esTraslado(r));

        const cajasFacturadas = sum(data.facturas, 'Cajas');
        const cajasEntregasSap = sum(sinFacturar, 'Cajas');
        const cajasRutas = sum(rutasSinTraslado, 'Cajas');
        const numFacturas = distinctCount(data.facturas, 'NumeroFactura');
        const numEntregasSap = distinctCount(sinFacturar, 'NumeroEntrega');
        const razon = (a, b) => b > 0 ? a / b : null;

        // Eficiencia: lo confirmado por el piloto entre lo asignado. La exportación cuenta como
        // despachada y lo que el cliente recoge queda fuera, porque no hay entrega que confirmar.
        let cajasRecoge = 0, cajasExport = 0, cajasConfirmadas = 0;
        data.rutas.forEach(r => {
            const c = Number(r.Cajas) || 0;
            const clase = claseParada(r);
            if (clase === 'CLIENTE_RECOGE') cajasRecoge += c;
            else if (clase === 'EXPORTACION') cajasExport += c;
            else if (fueEntregado(r)) cajasConfirmadas += c;
        });
        const paradas = agruparParadas(data.rutas);
        const paradasRecoge = paradas.filter(p => p.clase === 'CLIENTE_RECOGE').length;
        const paradasExport = paradas.filter(p => p.clase === 'EXPORTACION').length;
        const paradasConfirmadas = paradas.filter(p => p.confirmada === true).length;
        const denCajas = sum(data.rutas, 'Cajas') - cajasRecoge;
        const denParadas = paradas.length - paradasRecoge;

        const pendientesAlDia = data.rutasPendientesAlDia;
        const pendientesLive = data.rutasPendientesLive;
        const reserva = data.reserva;

        return {
            cajas: {
                facturas: cajasFacturadas, entregasSap: cajasEntregasSap, rutas: cajasRutas,
                razon: razon(cajasFacturadas + cajasEntregasSap, cajasRutas)
            },
            documentos: {
                facturas: numFacturas, entregasSap: numEntregasSap, rutas: rutasSinTraslado.length,
                razon: razon(numFacturas + numEntregasSap, rutasSinTraslado.length)
            },
            entregasAbiertas: distinctCount(entregasAbiertas, 'NumeroEntrega'),
            entregasEnCreditos: distinctCount(enCreditos, 'NumeroEntrega'),
            cajasEnCreditos: sum(enCreditos, 'Cajas'),
            efEntregas: {
                cajasConfirmadas, cajasExport, cajasRecoge, denCajas,
                pctCajas: pct(cajasConfirmadas + cajasExport, denCajas),
                paradasConfirmadas, paradasExport, paradasRecoge, denParadas,
                pctParadas: pct(paradasConfirmadas + paradasExport, denParadas)
            },
            reservaAlDia: reserva.length,
            cajasReservaAlDia: sum(reserva, 'Cajas'),
            reservaLive: data.reservaLive.length,
            pendientesAlDia: pendientesAlDia.filter(fueEntregado).length,
            pendientesLive: pendientesLive.filter(fueEntregado).length
        };
    }

    function sum(rows, key) {
        return rows.reduce((acc, r) => acc + (Number(r[key]) || 0), 0);
    }

    const ETIQUETAS = {
        facturas:    { cajas: 'Cajas Facturadas', documentos: 'Facturas' },
        entregasSap: { cajas: 'Cajas con Entrega sin Factura', documentos: 'Entregas sin Factura' },
        rutas:       { cajas: 'Cajas Asignadas a Rutas (sin Traslados)', documentos: 'Documentos en Rutas (sin Traslados)' }
    };

    function renderKpis(k) {
        const enCajas = modoUnidad !== 'documentos';
        const v = enCajas ? k.cajas : k.documentos;
        const et = clave => ETIQUETAS[clave][enCajas ? 'cajas' : 'documentos'];
        const poner = (id, texto) => { const el = $(id); if (el) el.textContent = texto; };

        poner('lblCard2Facturas', et('facturas'));
        poner('kpiCard2Facturas', fmt(v.facturas));
        poner('lblCard2EntregasSap', et('entregasSap'));
        poner('kpiCard2EntregasSap', fmt(v.entregasSap));
        poner('kpiEntregasSapSinFacturarSub', !k.entregasAbiertas ? '' : (enCajas
            ? `${fmt(k.cajasEnCreditos)} cajas en espera de Créditos Confirma (no cuentan arriba)`
            : `${fmt(k.entregasEnCreditos)} de ${fmt(k.entregasAbiertas)} entregas abiertas en espera de Créditos Confirma (no cuentan arriba)`));
        poner('lblCard2Rutas', et('rutas'));
        poner('kpiCard2Rutas', fmt(v.rutas));
        poner('formulaCard2Num', et('facturas') + ' + ' + et('entregasSap'));
        poner('formulaCard2Den', et('rutas'));
        poner('kpiCard2Ratio', fmtRatio(v.razon));
        marcarNivel($('kpiCard2Ratio'), nivelRatio(v.razon));
        activar('btnModoCajas', enCajas);
        activar('btnModoDocumentos', !enCajas);

        const ef = k.efEntregas;
        const pctEf = enCajas ? ef.pctCajas : ef.pctParadas;
        const edad = diasEntreFechas(data.fechaReferencia, fechaFinVentana());
        const enCurso = edad !== null && edad < 1;
        poner('kpiEficiencia', fmtPct(pctEf));
        marcarNivel($('kpiEficiencia'), enCurso ? null : nivelConfirmacion(pctEf));
        poner('kpiEficienciaSub', (enCajas
            ? `${fmt(ef.cajasConfirmadas + ef.cajasExport)} de ${fmt(ef.denCajas)} cajas confirmadas`
              + (ef.cajasExport ? ` (incluye ${fmt(ef.cajasExport)} de exportación despachada)` : '')
              + (ef.cajasRecoge ? ` · ${fmt(ef.cajasRecoge)} de cliente recoge fuera del cálculo` : '')
            : `${fmt(ef.paradasConfirmadas + ef.paradasExport)} de ${fmt(ef.denParadas)} paradas confirmadas`
              + (ef.paradasExport ? ` (incluye ${fmt(ef.paradasExport)} de exportación)` : '')
              + (ef.paradasRecoge ? ` · ${fmt(ef.paradasRecoge)} de cliente recoge fuera del cálculo` : ''))
            + (enCurso ? ' — día en curso: los motoristas todavía pueden estar confirmando' : ''));

        poner('kpiReservaAbiertas', fmt(k.reservaAlDia));
        marcarNivel($('kpiReservaAbiertas'), nivelConteo(k.reservaAlDia));
        poner('kpiReservaAbiertasSub', (k.cajasReservaAlDia ? fmt(k.cajasReservaAlDia) + ' cajas en esas facturas — ' : '')
            + 'mercadería sin entregar, acumulado hasta el día elegido');
        poner('kpiReservaAbiertasLive', fmt(k.reservaLive));

        poner('kpiEntregasPendientes', fmt(k.pendientesAlDia));
        marcarNivel($('kpiEntregasPendientes'), nivelConteo(k.pendientesAlDia));
        poner('kpiEntregasPendientesSub', 'confirmadas como entregadas y sin factura en SAP — rutas de los 90 días previos al día elegido');
        poner('kpiEntregasPendientesLive', fmt(k.pendientesLive));
    }
    function activar(id, activo) {
        const boton = $(id);
        if (!boton) return;
        boton.classList.toggle('active', activo);
        boton.setAttribute('aria-pressed', activo ? 'true' : 'false');
    }
    function nivelConfirmacion(p) {
        return p === null || p === undefined ? null : (p >= 90 ? 'good' : (p >= 60 ? 'warn' : 'bad'));
    }

    // Una fila por ruta (ID_RUTA): un vehículo puede salir varias veces el mismo día.
    function buildRutasResumen() {
        const porRuta = new Map();
        data.rutas.forEach(r => {
            const clave = claveRuta(r);
            if (!porRuta.has(clave)) {
                porRuta.set(clave, {
                    Clave: clave, IdRuta: r.IdRuta, EstadoRuta: r.EstadoRuta,
                    Fecha: String(r.Fecha || '').slice(0, 10), Vehiculo: r.Vehiculo || SIN_DATO, Piloto: r.Piloto,
                    BodegaDespacho: r.BodegaDespacho, TipoVehiculo: r.TipoVehiculo,
                    HoraSalida: r.HoraSalida, HoraRegreso: r.HoraRegreso,
                    facturas: new Set(), clientes: new Set(), filas: [],
                    cajas: 0, cajasEntregadas: 0, cajasExport: 0, cajasRecoge: 0, nExport: 0, nRecoge: 0
                });
            }
            const g = porRuta.get(clave);
            const cajas = Number(r.Cajas) || 0;
            const clase = claseParada(r);
            g.filas.push(r);
            g.cajas += cajas;
            if (clase === 'CLIENTE_RECOGE') { g.cajasRecoge += cajas; g.nRecoge += 1; }
            else if (clase === 'EXPORTACION') { g.cajasExport += cajas; g.nExport += 1; }
            else if (fueEntregado(r)) g.cajasEntregadas += cajas;
            if (tieneFactura(r)) g.facturas.add(String(r.NumeroFactura));
            if (r.NombreCliente) g.clientes.add(r.NombreCliente);
        });

        return Array.from(porRuta.values()).map(g => {
            const detalle = filasParaDetalle(g.filas);
            const bodegas = Array.from(bodegasDeGrupo(detalle)).sort();
            return {
                Clave: g.Clave, IdRuta: g.IdRuta, EstadoRuta: g.EstadoRuta, Fecha: g.Fecha,
                Vehiculo: g.Vehiculo, Piloto: g.Piloto, BodegaDespacho: g.BodegaDespacho,
                TipoVehiculo: g.TipoVehiculo, HoraSalida: g.HoraSalida, HoraRegreso: g.HoraRegreso,
                NumFacturas: g.facturas.size, NumClientes: g.clientes.size, NumCajas: g.cajas,
                EficienciaEntregas: pct(g.cajasEntregadas + g.cajasExport, g.cajas - g.cajasRecoge),
                ClaseRuta: g.nRecoge === g.filas.length ? 'CLIENTE_RECOGE'
                         : (g.nExport === g.filas.length ? 'EXPORTACION' : null),
                Bodegas: bodegas,
                ProductoSurtido: bodegas.length > 1,
                detalle
            };
        });
    }
    const ESTADOS_RUTA = { B: 'Borrador', A: 'Abierta', E: 'En ruta', C: 'Cerrada', L: 'Liquidada', X: 'Anulada' };
    function estadoRutaNodo(estado) {
        const codigo = String(estado || '').trim().toUpperCase();
        const nombre = ESTADOS_RUTA[codigo] || SIN_DATO;
        return codigo === 'X' || codigo === 'B' ? nodo('span', 'badge-clase estado-' + codigo.toLowerCase(), nombre) : nombre;
    }
    const nombreRuta = g => (g.IdRuta ? g.IdRuta + ' · ' : '') + g.Vehiculo;

    function poblarFiltrosRutas() {
        filtros.vehiculo = poblarSelect('filtroVehiculo', distintos(data.rutas.map(r => r.Vehiculo)), filtros.vehiculo, '— todos —');
        filtros.piloto = poblarSelect('filtroPiloto', distintos(data.rutas.map(r => r.Piloto)), filtros.piloto, '— todos —');
        filtros.bodega = poblarSelect('filtroBodega', distintos(data.rutas.map(r => r.BodegaDespacho)), filtros.bodega, '— todas —');
        filtros.bodegaLinea = poblarSelect('filtroBodegaLinea', distintos(rutasResumen.flatMap(g => g.Bodegas)), filtros.bodegaLinea, '— todas —');
    }

    function pasaFiltros(g) {
        return (!filtros.vehiculo || g.Vehiculo === filtros.vehiculo) &&
               (!filtros.piloto || g.Piloto === filtros.piloto) &&
               (!filtros.bodega || g.BodegaDespacho === filtros.bodega) &&
               (!filtros.tipoVehiculo || g.TipoVehiculo === filtros.tipoVehiculo) &&
               (!filtros.bodegaLinea || g.Bodegas.includes(filtros.bodegaLinea));
    }
    const rutaElegida = () => rutasResumen.find(g => g.Clave === selectedRuta) || null;
    // Suelta la selección si la ruta ya no existe o no pasa los filtros.
    function revisarSeleccion() {
        const g = rutaElegida();
        if (!g || !pasaFiltros(g)) selectedRuta = null;
    }

    function renderRutasTable() {
        const conFiltro = Object.values(filtros).some(Boolean);
        const filas = rutasResumen.filter(pasaFiltros).map(g => {
            const eficiencia = g.ClaseRuta === 'CLIENTE_RECOGE'
                ? nodo('span', 'badge-clase', 'Cliente recoge', 'El cliente recoge en planta: no hay entrega que confirmar')
                : (g.ClaseRuta === 'EXPORTACION'
                    ? nodo('span', 'badge-clase', 'Exportación · despachada', 'Se considera despachada al tener factura y ruta')
                    : fmtPct(g.EficienciaEntregas));
            const fila = tr([
                td(g.IdRuta),
                td(estadoRutaNodo(g.EstadoRuta)),
                td(g.Fecha),
                td(g.Vehiculo),
                td(g.Piloto),
                td(g.BodegaDespacho),
                td(g.TipoVehiculo === 'PROPIO' ? 'Propio' : (g.TipoVehiculo === 'RENTADO' ? 'Rentado' : '')),
                td(soloHora(g.HoraSalida)),
                num(fmt(g.NumFacturas)),
                num(fmt(g.NumClientes)),
                num(fmt(g.NumCajas)),
                td(horaRegresoNodo(g)),
                num(eficiencia, g.ClaseRuta ? '' : effClass(g.EficienciaEntregas)),
                td(g.ProductoSurtido ? nodo('span', 'badge-surtido', 'Producto Surtido', 'Bodegas: ' + g.Bodegas.join(', ')) : '')
            ], g.Clave === selectedRuta ? 'selected' : '');
            fila.tabIndex = 0;
            const elegir = () => {
                selectedRuta = g.Clave;
                fila.parentNode.querySelectorAll('tr.selected').forEach(f => f.classList.remove('selected'));
                fila.classList.add('selected');
                renderDetalleTable();
            };
            fila.addEventListener('click', elegir);
            fila.addEventListener('keydown', ev => {
                if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); elegir(); }
            });
            return fila;
        });
        pintarFilas('tablaRutas', filas, 14, conFiltro
            ? 'Sin rutas para ese filtro en este día/empresa.'
            : 'Sin rutas para este día/empresa.');
    }
    // Líneas de producto por número de documento, para no recorrer la lista completa en cada parada.
    let indiceLineas = { facturas: new Map(), entregas: new Map(), traslados: new Map() };
    function indexarLineas() {
        const indexar = (lineas, campo) => {
            const mapa = new Map();
            (lineas || []).forEach(l => {
                const clave = String(l[campo]).trim();
                if (!mapa.has(clave)) mapa.set(clave, []);
                mapa.get(clave).push(l);
            });
            return mapa;
        };
        indiceLineas = {
            facturas: indexar(data.facturasParaItems, 'NumeroFactura'),
            entregas: indexar(data.entregasParaItems, 'NumeroEntrega'),
            traslados: indexar(data.trasladosParaItems, 'NumeroTraslado')
        };
    }
    const lineasDe = (tipo, numero) => indiceLineas[tipo].get(String(numero).trim()) || [];

    function bodegasDeFila(r) {
        const out = [];
        if (r.BodegaLinea) out.push(String(r.BodegaLinea).trim());
        if (r.BodegaOrigen) out.push(String(r.BodegaOrigen).trim());
        if (r.BodegaDestino) out.push(String(r.BodegaDestino).trim());
        return out;
    }

    function bodegasDeGrupo(filasExpandidas) {
        const s = new Set();
        filasExpandidas.forEach(r => bodegasDeFila(r).forEach(b => s.add(b)));
        return s;
    }

    // Una parada con documento conocido en SAP se abre en una fila por producto.
    function filasParaDetalle(filas) {
        return filas.flatMap(r => {
            let lineas = [], campos = ['ItemID', 'DescripcionItem', 'Cajas', 'BodegaLinea'];
            if (tieneFactura(r)) lineas = lineasDe('facturas', r.NumeroFactura);
            else if (esTraslado(r) && r.NumeroTraslado) {
                lineas = lineasDe('traslados', r.NumeroTraslado);
                campos = ['ItemID', 'DescripcionItem', 'Cajas', 'BodegaOrigen', 'BodegaDestino'];
            } else if (esEntrega(r) && r.NumeroDocumento) lineas = lineasDe('entregas', r.NumeroDocumento);
            if (!lineas.length) return [r];
            const mixta = tieneFactura(r) && distintos(lineas.map(l => l.BodegaLinea)).length > 1;
            return lineas.map(l => {
                const fila = Object.assign({}, r, { BodegasMixtas: mixta });
                campos.forEach(c => { fila[c] = l[c]; });
                return fila;
            });
        });
    }

    const pendienteDeFacturar = r => r.SinFacturar === true && fueEntregado(r);

    function renderDetalleTable() {
        const g = rutaElegida();
        $('tituloDetalle').textContent = g
            ? 'Detalle de Ruta — ' + nombreRuta(g)
            : 'Detalle de Ruta, seleccionada en cuadro de arriba';
        const filas = (g ? g.detalle : []).map(r => {
            const clase = etiquetaClaseParada(r);
            const respuesta = respuestaDe(r);
            const entrega = clase ? nodo('span', 'badge-clase', clase)
                : (fueEntregado(r) ? (r.FechaHoraEntrega || 'Entregado (sin hora)')
                : (esFalla(r) ? nodo('span', 'flag-issue', respuesta === 'INCIDENCIA' ? 'Incidencia' : 'No entregado') : ''));
            const bodega = r.BodegasMixtas
                ? [String(r.BodegaLinea) + ' ', nodo('span', 'badge-surtido', 'Carga Mixta', 'Esta factura tiene líneas de más de una bodega')]
                : r.BodegaLinea;
            return tr([
                td(String(r.Fecha || '').slice(0, 10)),
                td(r.Vehiculo),
                td(r.NombreCliente),
                td((r.NumeroDocumento || SIN_DATO) + (pendienteDeFacturar(r) ? ' · pendiente de facturar' : '')),
                td([r.ItemID, r.DescripcionItem].filter(Boolean).join(' — ')),
                td(bodega),
                td(r.BodegaOrigen || r.BodegaDestino ? `${r.BodegaOrigen || SIN_DATO} → ${r.BodegaDestino || SIN_DATO}` : ''),
                num(fmt(r.Cajas)),
                td(entrega),
                nodo('td', '', r.Observaciones || '')
            ], pendienteDeFacturar(r) ? 'pendiente-facturar' : '');
        });
        pintarFilas('tablaDetalle', filas, 10, g
            ? 'Sin filas de detalle para esta ruta.'
            : 'Selecciona una fila en la tabla de Rutas arriba.');
    }

    function renderReservaTable() {
        const enVivo = modoReserva === 'live';
        activar('btnReservaAlDia', !enVivo);
        activar('btnReservaLive', enVivo);
        const filas = (enVivo ? data.reservaLive : data.reserva).map(r => tr([
            td(r.NumeroFactura), td(r.FechaFactura), td(r.CardCode), td(r.NombreCliente), num(fmt(r.Cajas))
        ]));
        pintarFilas('tablaReserva', filas, 5, enVivo
            ? 'Sin facturas de reserva abiertas en vivo (hoy).'
            : 'Sin facturas de reserva abiertas acumuladas a la fecha elegida.');
    }

    // El servidor ya descartó las entregas que SAP tiene facturadas o canceladas.
    function renderEntregasPendientesTable() {
        const filas = data.rutasPendientesAlDia.slice()
            .sort((a, b) => fueEntregado(b) - fueEntregado(a) || String(a.Fecha).localeCompare(String(b.Fecha)))
            .map(r => {
                const estado = fueEntregado(r) ? ['Confirmada como entregada', 'flag-confirmada']
                    : (esFalla(r) ? ['No entregada', 'flag-issue'] : ['Sin confirmar', 'flag-pendiente-despacho']);
                return tr([
                    td(String(r.Fecha || '').slice(0, 10)), td(r.IdRuta), td(r.Vehiculo), td(r.NumeroDocumento),
                    td(r.NombreCliente), num(fmt(r.Cajas)), td(estado[0], estado[1]), nodo('td', '', r.Observaciones || '')
                ]);
            });
        pintarFilas('tablaEntregasPendientes', filas, 8, 'Sin entregas pendientes de facturar.');
    }

    function grupoTipoParada(r) {
        const t = (r.TipoDocumento || '').trim().toUpperCase();
        if (t === 'FACTURA') return 'Facturas';
        if (t === 'TRASLADO') return 'Traslados';
        if (t === 'ENTREGA') return 'Entregas';
        if (t === 'CAMBIO' || t === 'ENVIO') return 'CambiosEnvios';
        return 'Otros';
    }

    // NIT del propietario del vehículo (RT_VEHICULOS.NIT) y empresa transportista que representa.
    // Un NIT que no esté aquí se muestra como "NIT …" en lugar de ocultarse.
    const NIT_PROPIOS = ['K66', '43402488'];
    const EMPRESAS_POR_NIT = {
        '67476074': 'TRANSPORTE OSORIO',
        '21168598': 'TRANSPORTE KIRNAM',
        '41203569': 'TRANSPORTE BREMARKA',
        '105136093': 'TRANSPORTE INDEK',
        '63671530': 'TRANSPORTE ROSALES',
        '2413953K': 'TRANSPORTE ROSALES',
        '118758721': 'TRANSPORTE ROCADIEL',
        '89360451': 'TRANSPORTE LOGISTICA G&G',
        '18416896': 'TRANSPORTE MULTISERVICIOS',
        '8409110': 'TRANSPORTE CORAM',
        '11789514': 'TRANSPORTE PANA',
        '93510802': 'TRANSPORTE JIREH'
    };

    const ALIAS_EMPRESA = { 'TRANSPORTE OSOSRIO': 'TRANSPORTE OSORIO', 'TRANSPORTE KIRAM': 'TRANSPORTE KIRNAM' };
    let perfilesMotorista = {};

    function normalizarNit(nit, propietario) {
        const n = String(nit === null || nit === undefined ? '' : nit).toUpperCase().replace(/[\s-]/g, '');
        if (n === '' || n === 'NULL' || n === 'N/A') {
            return String(propietario || '').trim().toUpperCase() === 'K66' ? 'K66' : '';
        }
        return n;
    }

    // La empresa del motorista sale del NIT del vehículo que más rutas llevó en el período.
    function construirPerfilesMotoristas() {
        perfilesMotorista = {};
        const cuenta = {};
        data.confirmacionMotoristas.forEach(r => {
            const piloto = String(r.Piloto || '').trim();
            const nit = normalizarNit(r.NitVehiculo, r.PropietarioVehiculo);
            if (!piloto || !nit || esClienteRecoge(r)) return;
            const c = cuenta[piloto] || (cuenta[piloto] = {});
            (c[nit] = c[nit] || new Set()).add(claveRuta(r));
        });
        Object.keys(cuenta).forEach(piloto => {
            const nit = Object.keys(cuenta[piloto]).sort((x, y) => cuenta[piloto][y].size - cuenta[piloto][x].size)[0];
            perfilesMotorista[piloto] = NIT_PROPIOS.includes(nit)
                ? { grupo: 'GP', empresa: 'GP' }
                : { grupo: 'PROVEEDOR', empresa: EMPRESAS_POR_NIT[nit] || ('NIT ' + nit) };
        });
    }

    // Sin NIT, la empresa se toma del nombre: "TRANSPORTE X - Nombre".
    function grupoMotorista(piloto) {
        const nombre = String(piloto || '').trim();
        if (/CLIENTE RECOGE|AGENTE COMERCIAL/i.test(nombre)) return { grupo: 'CLIENTE', empresa: 'CLIENTE RECOGE' };
        const pf = perfilesMotorista[nombre];
        if (pf) return { grupo: pf.grupo, empresa: pf.empresa };
        const i = nombre.indexOf('-');
        if (i > 0) {
            let emp = nombre.slice(0, i).replace(/\s+/g, ' ').trim().toUpperCase().replace(/^TRANSPORTES\b/, 'TRANSPORTE');
            emp = ALIAS_EMPRESA[emp] || emp;
            return { grupo: 'PROVEEDOR', empresa: emp || 'SIN EMPRESA' };
        }
        return { grupo: 'GP', empresa: 'GP' };
    }

    const NOMBRE_GRUPO = { GP: 'GP (propios)', PROVEEDOR: 'Proveedores de transporte', CLIENTE: 'Cliente recoge' };

    function claveRuta(r) {
        const id = r.IdRuta;
        if (id !== undefined && id !== null && String(id).trim() !== '') return 'id:' + String(id).trim();
        return [String(r.Fecha || '').slice(0, 10), r.Vehiculo || '', String(r.HoraSalida || '').slice(0, 16)].join('|');
    }

    // Una parada es un cliente dentro de una ruta; se confirma cuando todos sus documentos se entregaron.
    function agruparParadas(filas) {
        const mapa = {};
        (filas || []).forEach(r => {
            const cli = String(r.NombreCliente || '').trim().toUpperCase() || ('DOC:' + String(r.NumeroDocumento || r.NumeroFactura || r.NumeroTraslado || ''));
            const k = claveRuta(r) + '#' + cli;
            if (!mapa[k]) mapa[k] = { Piloto: r.Piloto, Vehiculo: r.Vehiculo, Fecha: r.Fecha, Cliente: r.NombreCliente, filas: [] };
            mapa[k].filas.push(r);
        });
        return Object.values(mapa).map(p => {
            const clases = p.filas.map(claseParada);
            p.clase = clases.every(c => c === 'CLIENTE_RECOGE') ? 'CLIENTE_RECOGE'
                    : (clases.every(c => c === 'EXPORTACION') ? 'EXPORTACION' : null);
            p.normales = p.filas.filter((r, i) => !clases[i]);
            p.confirmada = p.clase ? null : p.normales.every(fueEntregado);
            p.cajas = sum(p.filas, 'Cajas');
            return p;
        });
    }

    function agruparConfirmacionPorMotorista(filas) {
        const porPiloto = {};
        const GRUPOS = ['Facturas', 'Traslados', 'Entregas', 'CambiosEnvios', 'Otros'];

        agruparParadas(filas).forEach(p => {
            const key = p.Piloto || '—';
            if (!porPiloto[key]) {
                porPiloto[key] = { Piloto: key, Total: 0, Aplica: 0, Confirmados: 0, NoAplica: 0, Docs: 0, vehiculos: new Set(), tipos: {} };
                GRUPOS.forEach(g => { porPiloto[key].tipos[g] = { total: 0, conf: 0 }; });
            }
            const g = porPiloto[key];
            g.Total += 1;
            g.Docs += p.filas.length;
            if (p.Vehiculo) g.vehiculos.add(p.Vehiculo);
            if (p.clase) { g.NoAplica += 1; return; }
            g.Aplica += 1;
            if (p.confirmada) g.Confirmados += 1;

            const porTipo = {};
            p.normales.forEach(r => { (porTipo[grupoTipoParada(r)] = porTipo[grupoTipoParada(r)] || []).push(r); });
            Object.keys(porTipo).forEach(t => {
                g.tipos[t].total += 1;
                if (porTipo[t].every(fueEntregado)) g.tipos[t].conf += 1;
            });
        });

        return Object.values(porPiloto)
            .map(g => ({
                Piloto: g.Piloto,
                Grupo: grupoMotorista(g.Piloto).grupo,
                Empresa: grupoMotorista(g.Piloto).empresa,
                Vehiculos: Array.from(g.vehiculos).sort().join(', '),
                Total: g.Total,
                Docs: g.Docs,
                Aplica: g.Aplica,
                Confirmados: g.Confirmados,
                NoAplica: g.NoAplica,
                Tipos: g.tipos,
                Porcentaje: g.Aplica > 0 ? (g.Confirmados / g.Aplica) * 100 : null
            }))
            .sort((a, b) => {
                if ((b.Porcentaje || 0) !== (a.Porcentaje || 0)) return (b.Porcentaje || 0) - (a.Porcentaje || 0);
                return b.Aplica - a.Aplica;
            });
    }

    function totalizarMotoristas(lista) {
        const t = { Motoristas: lista.length, Aplica: 0, Confirmados: 0, NoAplica: 0, Tipos: {} };
        ['Facturas', 'Traslados', 'Entregas', 'CambiosEnvios', 'Otros'].forEach(g => { t.Tipos[g] = { total: 0, conf: 0 }; });
        lista.forEach(g => {
            t.Aplica += g.Aplica; t.Confirmados += g.Confirmados; t.NoAplica += g.NoAplica;
            Object.keys(t.Tipos).forEach(k => { t.Tipos[k].total += g.Tipos[k].total; t.Tipos[k].conf += g.Tipos[k].conf; });
        });
        t.Porcentaje = t.Aplica > 0 ? (t.Confirmados / t.Aplica) * 100 : null;
        return t;
    }

    function pintarFiltrosMotoristas(resumenTodos) {
        const caja = $('filtrosMotoristas');
        if (!caja) return;
        caja.querySelectorAll('button[data-grupo]').forEach(b => b.classList.toggle('active', b.dataset.grupo === filtroGrupoMotorista));
        const empresas = distintos(resumenTodos.filter(g => g.Grupo === 'PROVEEDOR').map(g => g.Empresa));
        filtroEmpresaMotorista = poblarSelect('filtroEmpresaMotorista', empresas, filtroEmpresaMotorista, 'Todas las empresas');
        const sel = $('filtroEmpresaMotorista');
        if (sel) sel.disabled = filtroGrupoMotorista === 'GP' || filtroGrupoMotorista === 'CLIENTE';
    }

    const proporcion = t => t.total > 0 ? `${t.conf}/${t.total}` : '';
    const celdasPorTipo = tipos => ['Facturas', 'Traslados', 'Entregas', 'CambiosEnvios'].map(t => num(proporcion(tipos[t])));
    function renderConfirmacionMotoristasTable() {
        const dias = diasTendencia;
        const resumenTodos = agruparConfirmacionPorMotorista(filasVentana(dias));
        pintarBotonesVentana();
        pintarFiltrosMotoristas(resumenTodos);
        renderResumenGrupos(resumenTodos);
        const filas = resumenTodos
            .filter(g => (!filtroGrupoMotorista || g.Grupo === filtroGrupoMotorista) &&
                         (!filtroEmpresaMotorista || g.Empresa === filtroEmpresaMotorista))
            .map(g => tr([
                td(g.Piloto), td(g.Empresa), td(g.Vehiculos), num(g.Aplica), num(g.Confirmados),
                num(fmtPct(g.Porcentaje), effClass(g.Porcentaje)), ...celdasPorTipo(g.Tipos), num(g.NoAplica || '')
            ]));
        pintarFilas('tablaConfirmacionMotoristas', filas, 11, `Sin paradas para ese filtro en los últimos ${dias} días.`);
    }

    function renderResumenGrupos(resumenTodos) {
        const por = g => resumenTodos.filter(x => x.Grupo === g);
        const dias = diasTendencia;
        const pintar = (idVal, idSub, lista) => {
            const t = totalizarMotoristas(lista);
            const v = $(idVal), s = $(idSub);
            if (v) { v.textContent = fmtPct(t.Porcentaje); marcarNivel(v, nivelConfirmacion(t.Porcentaje)); }
            if (s) s.textContent = t.Aplica || t.NoAplica
                ? `${fmt(t.Confirmados)} de ${fmt(t.Aplica)} paradas confirmadas · ${fmt(t.Motoristas)} ${plural(t.Motoristas, 'motorista', 'motoristas')}` + (t.NoAplica ? ` · ${fmt(t.NoAplica)} no aplican` : '') + ` · últimos ${dias} días`
                : `sin paradas en los últimos ${dias} días`;
        };
        const proveedores = por('PROVEEDOR');
        pintar('kpiMotTodos', 'kpiMotTodosSub', resumenTodos);
        pintar('kpiMotGP', 'kpiMotGPSub', por('GP'));
        pintar('kpiMotProv', 'kpiMotProvSub', proveedores);

        const fila = (nombre, lista, clase) => {
            if (!lista.length) return [];
            const t = totalizarMotoristas(lista);
            return [tr([
                td(nombre), num(t.Motoristas), num(t.Aplica), num(t.Confirmados),
                num(fmtPct(t.Porcentaje), effClass(t.Porcentaje)), ...celdasPorTipo(t.Tipos), num(t.NoAplica || '')
            ], clase)];
        };
        pintarFilas('tablaResumenGrupos', [
            ...fila(NOMBRE_GRUPO.GP, por('GP'), 'fila-grupo'),
            ...fila(NOMBRE_GRUPO.PROVEEDOR + ' (total)', proveedores, 'fila-grupo'),
            ...distintos(proveedores.map(g => g.Empresa)).flatMap(e => fila(SANGRIA + e, proveedores.filter(g => g.Empresa === e))),
            ...fila(NOMBRE_GRUPO.CLIENTE, por('CLIENTE'), 'fila-grupo'),
            ...fila('TOTAL', resumenTodos, 'fila-grupo fila-total')
        ], 10, `Sin paradas en los últimos ${dias} días.`);
    }
    const SANGRIA = '\u00A0\u00A0\u00A0';

    function diasEntreFechas(desde, hasta) {
        const a = Date.parse(String(desde).slice(0, 10) + 'T00:00:00');
        const b = Date.parse(String(hasta).slice(0, 10) + 'T00:00:00');
        if (isNaN(a) || isNaN(b)) return null;
        return Math.round((b - a) / 86400000);
    }

    function esExportacionDoc(numero) {
        return String(numero).trim().startsWith('200');
    }

    // El servidor incluye también las facturas nacidas de una entrega que viajó en ruta.
    function conjuntoFacturasConRuta() {
        return new Set(data.facturasConRuta.map(n => String(n).trim()));
    }

    function facturasSinRuta(encabezados) {
        const conRuta = conjuntoFacturasConRuta();
        const hoy = fechaFinVentana();
        return encabezados
            .filter(f => !conRuta.has(String(f.NumeroFactura).trim()))
            .map(f => Object.assign({}, f, {
                Tipo: esExportacionDoc(f.NumeroFactura) ? 'Exportación'
                    : (esInterempresa(f.NombreCliente) ? 'Interempresa'
                    : (esFacturaDeEntrega(f.NumeroFactura) ? 'De entrega' : 'Local')),
                DiasSinRuta: diasEntreFechas(f.FechaFactura, hoy)
            }))
            .sort((a, b) => String(a.FechaFactura).localeCompare(String(b.FechaFactura)) || String(a.NumeroFactura).localeCompare(String(b.NumeroFactura)));
    }
    // Alertas y tendencias miran siempre los últimos 30 días hasta hoy, sin importar la fecha elegida.
    const encabezadosHastaHoy = () => data.facturasEncabezadoHoy || data.facturasEncabezado;
    const tipoFacturaNodo = tipo => tipo === 'Local' ? tipo : nodo('span', 'badge-clase', tipo);

    function renderFacturasSinRuta() {
        const todas = facturasSinRuta(data.facturasEncabezado);
        const propias = todas.filter(f => f.Tipo === 'Local' || f.Tipo === 'Exportación');
        const ajenas = todas.length - propias.length;
        const vencidas = propias.filter(f => (f.DiasSinRuta || 0) >= UMBRALES.diasMargenRuta);

        const kpi = $('kpiFactSinRuta');
        if (kpi) { kpi.textContent = fmt(propias.length); marcarNivel(kpi, propias.length ? (vencidas.length ? 'bad' : null) : 'good'); }
        const kpiSub = $('kpiFactSinRutaSub');
        if (kpiSub) {
            const exp = propias.filter(f => f.Tipo === 'Exportación');
            const maxDias = propias.reduce((m, f) => Math.max(m, f.DiasSinRuta || 0), 0);
            kpiSub.textContent = propias.length
                ? `${fmt(sum(propias, 'Cajas'))} cajas — ${exp.length} exportación (${fmt(sum(exp, 'Cajas'))} cajas) · la más antigua lleva ${maxDias} ${plural(maxDias, 'día', 'días')} · ${vencidas.length} con ${UMBRALES.diasMargenRuta}+ días (fuera del margen)${ajenas ? ' · ' + ajenas + ' interempresa / factura de entrega (no cuentan)' : ''}`
                : 'todas las facturas del período ya tienen ruta';
        }

        const sel = $('filtroDiasSinRuta');
        const minDias = sel ? (Number(sel.value) || 0) : 0;
        const filas = todas.filter(f => (f.DiasSinRuta || 0) >= minDias).map(f => {
            const d = f.DiasSinRuta;
            const notas = [];
            if (String(f.EsFacturaReserva || '').toUpperCase() === 'Y') notas.push('Factura de reserva');
            if (String(f.EstadoFactura || '').toUpperCase() === 'C') notas.push('Cerrada en SAP');
            return tr([
                td(f.NumeroFactura), td(f.FechaFactura), td(tipoFacturaNodo(f.Tipo)), td(f.NombreCliente), num(fmt(f.Cajas)),
                num(d, d === null ? '' : (d >= 5 ? 'eff-bad' : (d >= 2 ? 'eff-warn' : ''))), nodo('td', '', notas.join(' · '))
            ]);
        });
        pintarFilas('tablaFacturasSinRuta', filas, 7, 'Sin facturas pendientes de ruta con ese filtro.');
    }

    function renderFacturadoConRuta() {
        const el = $('kpiFacturadoConRuta');
        if (!el) return;
        const conRuta = conjuntoFacturasConRuta();
        const total = sum(data.facturas, 'Cajas');
        const sinRuta = data.facturas.filter(f => !conRuta.has(String(f.NumeroFactura).trim()));
        const sin = sum(sinRuta, 'Cajas');
        const sinExportacion = sum(sinRuta.filter(f => esExportacionDoc(f.NumeroFactura)), 'Cajas');
        const porcentaje = pct(total - sin, total);
        const edad = diasEntreFechas(data.fechaReferencia, fechaFinVentana());
        const enMargen = edad !== null && edad < UMBRALES.diasMargenRuta;
        el.textContent = fmtPct(porcentaje);
        marcarNivel(el, enMargen ? null : nivelPctRuta(porcentaje));
        const sub = $('kpiFacturadoConRutaSub');
        if (sub) sub.textContent = total > 0
            ? `${fmt(total - sin)} de ${fmt(total)} cajas facturadas ese día ya tienen ruta · ${fmt(sin)} sin ruta (${fmt(sinExportacion)} exportación)`
              + (enMargen ? ` — día reciente: dentro del margen de ${UMBRALES.diasMargenRuta} días para asignar ruta, todavía no se evalúa` : '')
            : 'sin facturas ese día';

        const fechaFactura = new Map(data.facturasParaItems.map(f => [String(f.NumeroFactura).trim(), f.FechaFactura]));
        const paradas = data.rutas.filter(tieneFactura);
        const previas = paradas.filter(r => (fechaFactura.get(String(r.NumeroFactura).trim()) || data.fechaReferencia) < data.fechaReferencia);
        const sub2 = $('kpiFacturadoConRutaSub2');
        if (sub2) sub2.textContent = paradas.length
            ? `Las rutas de ese día llevan ${fmt(sum(previas, 'Cajas'))} de ${fmt(sum(paradas, 'Cajas'))} cajas de facturas de días anteriores`
            : '';
    }

    // Los cambios y envíos no son documentos de SAP: se busca su código en los comentarios.
    function respaldoSapDe(r) {
        const codigo = String(r.NumeroDocumento || '').trim().toUpperCase();
        if (!codigo) return null;
        return data.respaldoCambios.find(d =>
            ((d.Comentarios || '') + ' ' + (d.Referencia2 || '')).toUpperCase().includes(codigo)) || null;
    }

    function sumarDias(iso, n) {
        const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number);
        const dt = new Date(Date.UTC(y, m - 1, d));
        dt.setUTCDate(dt.getUTCDate() + n);
        return dt.toISOString().slice(0, 10);
    }

    function renderCambiosEnviosDiario(filas, nDias) {
        const cont = $('cambiosEnviosDiario');
        if (!cont) return;
        const fin = fechaFinVentana();
        const dias = [];
        for (let k = nDias - 1; k >= 0; k--) dias.push(sumarDias(fin, -k));
        const porDia = {};
        dias.forEach(d => { porDia[d] = { cambios: 0, envios: 0, sinRespaldo: 0 }; });
        filas.forEach(r => {
            const x = porDia[String(r.Fecha || '').slice(0, 10)];
            if (!x) return;
            if (esCambio(r)) x.cambios += 1; else x.envios += 1;
            if (!respaldoSapDe(r)) x.sinRespaldo += 1;
        });
        const totales = dias.map(d => porDia[d].cambios + porDia[d].envios);
        const mayor = Math.max(...totales);
        const total = totales.reduce((a, b) => a + b, 0);
        const sinRespaldo = dias.reduce((a, d) => a + porDia[d].sinRespaldo, 0);

        const tip = nodo('div', 'diario-tip');
        tip.setAttribute('role', 'tooltip');
        const columnas = dias.map((d, i) => {
            const x = porDia[d], t = totales[i];
            const texto = `${d}: ${t} (${x.cambios} ${plural(x.cambios, 'cambio', 'cambios')}, ${x.envios} ${plural(x.envios, 'envío', 'envíos')})`
                + (data.respaldoCambiosError ? '' : ` — ${x.sinRespaldo} sin respaldo SAP`);
            const barra = nodo('div', 'diario-bar');
            barra.style.height = (t > 0 ? Math.max(6, Math.round((t / Math.max(1, mayor)) * 100)) : 0) + '%';
            const col = nodo('div', 'diario-col', barra);
            col.setAttribute('aria-label', texto);
            col.addEventListener('mouseenter', () => { tip.textContent = texto; tip.style.display = 'block'; });
            col.addEventListener('mousemove', e => {
                const b = cont.getBoundingClientRect();
                tip.style.left = Math.max(0, Math.min(e.clientX - b.left + 12, b.width - tip.offsetWidth - 4)) + 'px';
                tip.style.top = (e.clientY - b.top - 34) + 'px';
            });
            col.addEventListener('mouseleave', () => { tip.style.display = 'none'; });
            return col;
        });
        const paso = nDias > 14 ? 5 : 1;
        cont.replaceChildren(
            nodo('div', 'diario-resumen sub', [
                `Por día (últimos ${nDias} días hasta ${fin}): `,
                nodo('strong', '', `${totales.filter(t => t > 0).length} de ${nDias} días`),
                ` con al menos uno · promedio ${(total / nDias).toFixed(1)} por día · máximo ${mayor} en un día`,
                ...(data.respaldoCambiosError ? [] : [' · ', nodo('strong', '', `${sinRespaldo} de ${total}`), ' sin respaldo SAP'])
            ]),
            nodo('div', 'diario-wrap', [
                nodo('div', 'diario-y', [nodo('span', '', Math.max(1, mayor)), nodo('span', '', 0)]),
                nodo('div', 'diario-chart', columnas)
            ]),
            nodo('div', 'diario-x', dias.map((d, i) => nodo('div', 'diario-lbl',
                i % paso === 0 || i === dias.length - 1 ? d.slice(8, 10) + '/' + d.slice(5, 7) : ''))),
            tip);
    }
    const esCambio = r => String(r.TipoDocumento || '').trim().toUpperCase() === 'CAMBIO';

    function conteoTop(filas, campo, max) {
        const c = {};
        filas.forEach(r => { const k = String(r[campo] || '—').trim(); c[k] = (c[k] || 0) + 1; });
        return Object.entries(c).sort((x, y) => y[1] - x[1]).slice(0, max);
    }

    function renderCambiosEnviosTable() {
        const dias = diasTendencia;
        const sinSap = !!data.respaldoCambiosError;
        pintarBotonesVentana();
        const filas = data.cambiosEnvios.filter(r => enVentana(r.Fecha, dias)).sort((a, b) =>
            String(b.Fecha).localeCompare(String(a.Fecha)) || String(a.Vehiculo).localeCompare(String(b.Vehiculo)));
        const nCambios = filas.filter(esCambio).length, nEnvios = filas.length - nCambios;
        const conteo = `${nCambios} ${plural(nCambios, 'cambio', 'cambios')} · ${nEnvios} ${plural(nEnvios, 'envío', 'envíos')}`;
        const sinRespaldo = filas.filter(r => !respaldoSapDe(r)).length;

        const resumen = $('cambiosEnviosResumen');
        if (resumen) {
            resumen.textContent = (filas.length
                ? `${conteo} · ${fmt(sum(filas, 'Cajas'))} cajas · ${filas.filter(fueEntregado).length} de ${filas.length} confirmados por el motorista`
                : 'Sin cambios ni envíos en el período.')
                + (sinSap ? ' — ⚠️ no se pudo consultar en SAP el respaldo de estos documentos.' : '');
        }
        const desglose = $('cambiosEnviosDesglose');
        if (desglose) {
            const top = campo => conteoTop(filas, campo, 5).map(([k, n]) => `${k} (${n})`).join(' · ') || SIN_DATO;
            const linea = (titulo, texto) => nodo('div', '', [nodo('strong', '', titulo + ' '), texto]);
            desglose.replaceChildren(...(!filas.length ? [] : [
                linea('Quién lo solicitó:', top('Agente')),
                linea('Clientes con más casos:', top('NombreCliente')),
                linea('Viajaron junto a una factura/entrega normal del mismo cliente:',
                    `${filas.filter(r => r.DocumentoAcompanante).length} de ${filas.length}`)
            ]));
        }
        const kpi = $('kpiCambiosTotal'), sub = $('kpiCambiosSub');
        if (kpi) kpi.textContent = fmt(filas.length);
        if (sub) sub.textContent = filas.length
            ? conteo + (sinSap ? '' : ` · ${sinRespaldo} sin respaldo SAP`) + ` · últimos ${dias} días`
            : `sin cambios ni envíos en los últimos ${dias} días`;
        renderCambiosEnviosDiario(filas, dias);

        pintarFilas('tablaCambiosEnvios', filas.map(r => {
            const resp = respaldoSapDe(r);
            const confirmado = fueEntregado(r);
            const hora = r.FechaHoraEntrega ? ' ' + soloHora(r.FechaHoraEntrega) : '';
            const equipo = [r.Piloto, r.Ayudante].map(p => String(p || '').trim()).filter(Boolean).join(' / ');
            return tr([
                td(String(r.Fecha || '').slice(0, 10)),
                td(nodo('span', 'badge-clase', esCambio(r) ? 'Cambio' : 'Envío')),
                td(r.NumeroDocumento),
                td(r.NombreCliente),
                td(r.Agente),
                td([r.Vehiculo || SIN_DATO, nodo('br'), nodo('span', 'sub', equipo)]),
                num(fmt(r.Cajas)),
                td(r.DocumentoAcompanante ? r.DocumentoAcompanante + (r.CajasAcompanante ? ` (${fmt(r.CajasAcompanante)} cajas)` : '') : ''),
                td([r.NombreDespacho, r.DireccionDespacho].filter(Boolean).join(' — ')),
                td(sinSap ? 'Sin consultar' : (resp ? resp.Tabla + ' ' + resp.Documento : 'Sin respaldo SAP'), resp ? 'flag-confirmada' : 'flag-pendiente-despacho'),
                td(confirmado ? 'Confirmado' + hora : (esFalla(r) ? 'No entregado' : 'Sin confirmar'), confirmado ? 'flag-confirmada' : 'flag-pendiente-despacho'),
                nodo('td', '', [r.Motivo, r.Observaciones].filter(Boolean).join(' — '))
            ]);
        }), 12, `Sin cambios ni envíos en los últimos ${dias} días.`);
    }

    // Motivos que no le restan calificación al motorista, y peso de cada componente (suman 100).
    const MOTIVOS_NO_ATRIBUIBLES = ['CLIENTE CERRADO', 'CLIENTE RECHAZO PEDIDO', 'PRODUCTO NO SOLICITADO', 'PEDIDO INCORRECTO', 'FALTA ESPACIO', 'TIEMPO CLIENTE', 'TIEMPO RUTA'];
    const PESOS_SCORE = { conf: 45, fallas: 20, app: 20, liq: 15 };

    function vacio(v) {
        if (v === null || v === undefined) return true;
        const s = String(v).trim().toUpperCase();
        return s === '' || s === 'NULL' || s === 'N/A' || s === 'NAN';
    }

    function esVerdadero(v) {
        if (v === true) return true;
        const s = String(v === null || v === undefined ? '' : v).trim().toUpperCase();
        return s === '1' || s === 'TRUE' || s === 'Y' || s === 'S' || s === 'SI' || s === 'SÍ';
    }

    function respuestaDe(r) { return vacio(r.MoEntregaRaw) ? '' : String(r.MoEntregaRaw).trim().toUpperCase(); }
    function esFalla(r) { const m = respuestaDe(r); return m === 'NO ENTREGADO' || m === 'INCIDENCIA'; }
    function motivoDe(r) { return vacio(r.Motivo) ? 'SIN MOTIVO' : String(r.Motivo).trim().toUpperCase(); }
    function claveDoc(r) { return String(r.NumeroDocumento || r.NumeroFactura || r.NumeroTraslado || '').trim(); }
    function pct(a, b) { return b > 0 ? (a / b) * 100 : null; }

    function nivelScore(s) {
        if (s === null || s === undefined || isNaN(s)) return null;
        return s >= UMBRALES.scoreBueno ? 'good' : (s >= UMBRALES.scoreAlerta ? 'warn' : 'bad');
    }

    function filasVentana(dias) {
        return data.confirmacionMotoristas.filter(r => enVentana(r.Fecha, dias));
    }

    function estadoParada(p) {
        if (p.confirmada) return 'conf';
        if (p.normales.some(esFalla)) return 'falla';
        if (p.normales.every(r => !respuestaDe(r) && !fueEntregado(r))) return 'sinresp';
        return 'otro';
    }

    function motivoDeParada(p) {
        const r = p.normales.find(esFalla);
        return r ? motivoDe(r) : '';
    }

    function agruparRutas(filas) {
        const rutas = new Map();
        filas.forEach(r => {
            if (esClienteRecoge(r)) return;
            const clave = claveRuta(r);
            if (!rutas.has(clave)) rutas.set(clave, {
                IdRuta: r.IdRuta, EstadoRuta: r.EstadoRuta, Fecha: String(r.Fecha || '').slice(0, 10),
                Piloto: r.Piloto, Vehiculo: r.Vehiculo, HoraRegreso: null, Liquidado: false, FechaLiquidacion: null
            });
            const g = rutas.get(clave);
            if (!vacio(r.HoraRegreso)) g.HoraRegreso = r.HoraRegreso;
            if (esVerdadero(r.Liquidado)) g.Liquidado = true;
            if (!vacio(r.FechaLiquidacion) && !g.FechaLiquidacion) g.FechaLiquidacion = String(r.FechaLiquidacion).slice(0, 10);
        });
        return Array.from(rutas.values());
    }

    function calcularCalificaciones(filas) {
        const hoy = fechaFinVentana();
        const por = {};
        const get = p => por[p] || (por[p] = { Piloto: p, Aplica: 0, Conf: 0, Falla: 0, FallaAtrib: 0, SinResp: 0, Rutas: 0, ElegLiq: 0, LiqOk: 0, ElegHR: 0, ConHR: 0 });
        agruparParadas(filas).forEach(p => {
            if (p.clase) return;
            const g = get(p.Piloto || '—');
            g.Aplica++;
            const e = estadoParada(p);
            if (e === 'conf') g.Conf++;
            else if (e === 'falla') { g.Falla++; if (MOTIVOS_NO_ATRIBUIBLES.indexOf(motivoDeParada(p)) === -1) g.FallaAtrib++; }
            else if (e === 'sinresp') g.SinResp++;
        });
        agruparRutas(filas).forEach(rt => {
            const g = get(rt.Piloto || '—');
            g.Rutas++;
            const edad = diasEntreFechas(rt.Fecha, hoy);
            if (edad === null) return;
            if (edad >= UMBRALES.diasLiquidar) {
                g.ElegLiq++;
                const tardo = rt.FechaLiquidacion ? diasEntreFechas(rt.Fecha, rt.FechaLiquidacion) : 0;
                if (rt.Liquidado && tardo !== null && tardo <= UMBRALES.diasLiquidar) g.LiqOk++;
            }
            if (edad >= 1) { g.ElegHR++; if (rt.HoraRegreso) g.ConHR++; }
        });
        return Object.values(por).map(g => {
            const gm = grupoMotorista(g.Piloto);
            const c = {
                conf: pct(g.Conf, g.Aplica),
                fallas: g.Aplica ? 100 - (g.FallaAtrib / g.Aplica) * 100 : null,
                app: g.Aplica ? ((g.Aplica - g.SinResp) / g.Aplica) * 100 : null,
                liq: pct(g.LiqOk, g.ElegLiq)
            };
            let num = 0, den = 0;
            Object.keys(PESOS_SCORE).forEach(k => { if (c[k] !== null) { num += PESOS_SCORE[k] * c[k]; den += PESOS_SCORE[k]; } });
            const suficiente = g.Aplica >= UMBRALES.minParadasScore && den > 0;
            return Object.assign(g, {
                Grupo: gm.grupo, Empresa: gm.empresa, Comp: c,
                PorRuta: g.Rutas ? g.Aplica / g.Rutas : null,
                pHR: pct(g.ConHR, g.ElegHR),
                Suficiente: suficiente,
                Score: suficiente ? num / den : null
            });
        }).filter(g => g.Grupo !== 'CLIENTE' && (g.Aplica > 0 || g.Rutas > 0));
    }

    function renderScorecard() {
        const dias = diasTendencia;
        const todos = calcularCalificaciones(filasVentana(dias));
        const lista = todos.filter(g => (!filtroGrupoScore || g.Grupo === filtroGrupoScore) && g.Aplica > 0)
            .sort((a, b) => (a.Score === null) - (b.Score === null) || (b.Score || 0) - (a.Score || 0) || b.Aplica - a.Aplica);

        document.querySelectorAll('#filtrosScore button[data-grupo-score]').forEach(b => b.classList.toggle('active', b.dataset.grupoScore === filtroGrupoScore));
        const hint = $('scoreHint');
        if (hint) hint.textContent = `Calificación 0–100 = ${PESOS_SCORE.conf}% confirmación de paradas + ${PESOS_SCORE.fallas}% sin fallas atribuibles al motorista + ${PESOS_SCORE.app}% uso de la app (paradas con respuesta) + ${PESOS_SCORE.liq}% ruta liquidada a tiempo (${UMBRALES.diasLiquidar} días). Solo se califica con ${UMBRALES.minParadasScore}+ paradas en el período (últimos ${dias} días). No le restan: ${MOTIVOS_NO_ATRIBUIBLES.map(m => m.toLowerCase()).join(', ')}. Verde ≥ ${UMBRALES.scoreBueno}, ámbar ≥ ${UMBRALES.scoreAlerta}. "% H. regreso" es informativo (lo registra Logística). Los motoristas de GP llevan varias paradas por ruta; los proveedores casi una — compara dentro del mismo grupo.`;

        const calificados = todos.filter(g => g.Suficiente);
        const peso = sum(calificados, 'Aplica');
        const promedio = peso ? calificados.reduce((a, g) => a + g.Score * g.Aplica, 0) / peso : null;
        const kpi = $('kpiScore'), sub = $('kpiScoreSub');
        if (kpi) { kpi.textContent = promedio === null ? SIN_DATO : promedio.toFixed(0); marcarNivel(kpi, nivelScore(promedio)); }
        if (sub) {
            const rojos = calificados.filter(g => nivelScore(g.Score) === 'bad').length;
            const sinDatos = todos.filter(g => !g.Suficiente && g.Aplica > 0).length;
            sub.textContent = calificados.length
                ? `${calificados.length} ${plural(calificados.length, 'motorista calificado', 'motoristas calificados')} · ${rojos} en rojo (< ${UMBRALES.scoreAlerta})${sinDatos ? ' · ' + sinDatos + ' sin datos suficientes' : ''} · últimos ${dias} días`
                : `sin motoristas con ${UMBRALES.minParadasScore}+ paradas en los últimos ${dias} días`;
        }

        const porcentaje = v => num(fmtPct(v), effClass(v));
        pintarFilas('tablaScore', lista.map(g => tr([
            td(g.Piloto), td(g.Empresa), num(g.Aplica), num(g.Rutas), num(g.PorRuta === null ? '' : g.PorRuta.toFixed(1)),
            porcentaje(g.Comp.conf), porcentaje(g.Comp.fallas), porcentaje(g.Comp.app), porcentaje(g.Comp.liq),
            num(fmtPct(g.pHR)), num(g.Falla || ''), num(g.SinResp || ''),
            num(g.Suficiente
                ? nodo('span', 'score-pill score-' + nivelScore(g.Score), g.Score.toFixed(0))
                : nodo('span', 'score-pill score-na', 'n<' + UMBRALES.minParadasScore, `Menos de ${UMBRALES.minParadasScore} paradas en el período`))
        ])), 13, `Sin paradas para ese filtro en los últimos ${dias} días.`);
    }

    // Documentos que algún motorista sí entregó en los últimos 30 días: una falla con entrega posterior ya se resolvió.
    const documentosEntregados = () => new Set(data.confirmacionMotoristas.filter(fueEntregado).map(claveDoc));
    function renderMotivos() {
        const dias = diasTendencia;
        const filas = filasVentana(dias);
        const cuenta = {};
        let total = 0;
        agruparParadas(filas).forEach(p => {
            if (p.clase || estadoParada(p) !== 'falla') return;
            const motivo = motivoDeParada(p);
            cuenta[motivo] = (cuenta[motivo] || 0) + 1;
            total++;
        });
        const orden = Object.keys(cuenta).sort((a, b) => cuenta[b] - cuenta[a]);

        const entregados = documentosEntregados();
        const fallidos = new Set(filas.filter(r => esFalla(r) && !claseParada(r)).map(claveDoc).filter(Boolean));
        const resueltos = Array.from(fallidos).filter(d => entregados.has(d)).length;

        const kpi = $('kpiMotivos'), sub = $('kpiMotivosSub'), hint = $('motivosHint');
        if (kpi) kpi.textContent = fmt(total);
        if (sub) sub.textContent = total
            ? `paradas no entregadas/incidencia · motivo principal: ${orden[0].toLowerCase()} (${fmtPct(pct(cuenta[orden[0]], total))}) · ${resueltos} de ${fallidos.size} documentos se entregaron después · últimos ${dias} días`
            : `sin paradas no entregadas en los últimos ${dias} días`;
        if (hint) hint.textContent = `Paradas (ruta + cliente) con "No entregado" o "Incidencia" en los últimos ${dias} días, por motivo que anotó el motorista. "Atribuible" = el motivo no está en la lista de no atribuibles (${MOTIVOS_NO_ATRIBUIBLES.map(m => m.toLowerCase()).join(', ')}). ${resueltos} de ${fallidos.size} documentos con falla ya se entregaron en otra ruta.`;

        let acumulado = 0;
        pintarFilas('tablaMotivos', orden.map(motivo => {
            const n = cuenta[motivo];
            acumulado += n;
            const barra = nodo('span', 'barra-pareto');
            barra.style.width = Math.max(2, Math.round((n / cuenta[orden[0]]) * 100)) + '%';
            return tr([
                td(motivo), num(n), num(fmtPct(pct(n, total))), num(fmtPct(pct(acumulado, total))),
                td(MOTIVOS_NO_ATRIBUIBLES.includes(motivo) ? 'No' : 'Sí (motorista / sin motivo)'), td(barra)
            ]);
        }), 6, 'Sin fallas de entrega en el período.');
    }

    function estadisticasCiclo(items) {
        const dias = items.map(x => x.dias).sort((a, b) => a - b);
        const n = dias.length, medio = Math.floor(n / 2);
        return {
            n,
            mediana: !n ? null : (n % 2 ? dias[medio] : (dias[medio - 1] + dias[medio]) / 2),
            promedio: n ? dias.reduce((a, b) => a + b, 0) / n : null,
            enMeta: pct(dias.filter(d => d <= UMBRALES.cicloDiasMeta).length, n),
            tardias: pct(dias.filter(d => d >= 5).length, n)
        };
    }
    const nivelCiclo = p => p === null ? null : (p >= UMBRALES.cicloBueno ? 'good' : (p >= UMBRALES.cicloAlerta ? 'warn' : 'bad'));
    function renderCiclo() {
        const dias = diasTendencia;
        const fechaFactura = new Map(encabezadosHastaHoy().map(f => [String(f.NumeroFactura).trim(), f.FechaFactura]));
        const vistos = new Set();
        const items = [];
        filasVentana(dias).forEach(r => {
            const doc = claveDoc(r);
            if (grupoTipoParada(r) !== 'Facturas' || claseParada(r) || !fueEntregado(r) || vistos.has(doc) || !fechaFactura.has(doc)) return;
            vistos.add(doc);
            const transcurridos = diasEntreFechas(fechaFactura.get(doc), vacio(r.FechaHoraEntrega) ? r.Fecha : r.FechaHoraEntrega);
            if (transcurridos === null) return;
            const gm = grupoMotorista(r.Piloto);
            items.push({ dias: Math.max(0, transcurridos), grupo: gm.grupo, empresa: gm.empresa });
        });

        const total = estadisticasCiclo(items);
        const kpi = $('kpiCiclo'), sub = $('kpiCicloSub'), hint = $('cicloHint');
        if (kpi) {
            kpi.textContent = total.mediana === null ? SIN_DATO : `${total.mediana} ${plural(total.mediana, 'día', 'días')}`;
            marcarNivel(kpi, nivelCiclo(total.enMeta));
        }
        if (sub) sub.textContent = total.n
            ? `mediana de días entre la factura y la entrega · ${fmtPct(total.enMeta)} en ${UMBRALES.cicloDiasMeta} días o menos · ${fmt(total.n)} facturas entregadas · últimos ${dias} días`
            : `sin facturas entregadas con fecha de factura conocida (últimos ${dias} días)`;
        if (hint) hint.textContent = `Días entre la fecha de la factura (SAP) y el día de la entrega confirmada por el motorista, solo facturas locales ya entregadas (sin exportación ni cliente recoge). Meta propuesta: ${UMBRALES.cicloDiasMeta} días o menos (verde ≥ ${UMBRALES.cicloBueno}%, ámbar ≥ ${UMBRALES.cicloAlerta}%). No entran las facturas emitidas hace más de 30 días.`;

        const fila = (nombre, lista, clase) => {
            if (!lista.length) return [];
            const s = estadisticasCiclo(lista);
            return [tr([
                td(nombre), num(fmt(s.n)), num(s.mediana), num(s.promedio.toFixed(1)),
                num(fmtPct(s.enMeta), 'eff-' + nivelCiclo(s.enMeta)), num(fmtPct(s.tardias))
            ], clase)];
        };
        const proveedores = items.filter(x => x.grupo === 'PROVEEDOR');
        pintarFilas('tablaCiclo', [
            ...fila('TODOS', items, 'fila-grupo fila-total'),
            ...fila(NOMBRE_GRUPO.GP, items.filter(x => x.grupo === 'GP'), 'fila-grupo'),
            ...fila(NOMBRE_GRUPO.PROVEEDOR + ' (total)', proveedores, 'fila-grupo'),
            ...distintos(proveedores.map(x => x.empresa)).flatMap(e => fila(SANGRIA + e, proveedores.filter(x => x.empresa === e)))
        ], 6, 'Sin datos en el período.');
    }

    function pintarAlerta(id, nivel, cantidad, texto, filas, columnas) {
        const item = $('alertaItem_' + id);
        if (item) ['good', 'warn', 'bad'].forEach(n => item.classList.toggle('nivel-' + n, n === nivel));
        const numero = $('alertaNum_' + id), sub = $('alertaSub_' + id);
        if (numero) numero.textContent = fmt(cantidad);
        if (sub) sub.textContent = texto;
        pintarFilas('tablaAlerta_' + id, filas, columnas, 'Sin pendientes.');
        return nivel;
    }

    function alertaFacturasSinRuta() {
        const vencidas = facturasSinRuta(encabezadosHastaHoy())
            .filter(f => (f.Tipo === 'Local' || f.Tipo === 'Exportación') && (f.DiasSinRuta || 0) >= UMBRALES.diasMargenRuta)
            .sort((a, b) => (b.Cajas || 0) - (a.Cajas || 0));
        const locales = vencidas.filter(f => f.Tipo === 'Local').length;
        const mayor = vencidas.reduce((m, f) => Math.max(m, f.DiasSinRuta), 0);
        return pintarAlerta('sinruta', locales ? 'bad' : (vencidas.length ? 'warn' : 'good'), vencidas.length, vencidas.length
            ? `${fmt(sum(vencidas, 'Cajas'))} cajas con ${UMBRALES.diasMargenRuta}+ días sin ruta · la más antigua ${mayor} días · ${locales} locales, ${vencidas.length - locales} exportación`
            : `ninguna factura pasa de ${UMBRALES.diasMargenRuta} días sin ruta`,
        vencidas.map(f => tr([
            td(f.NumeroFactura), td(f.FechaFactura), td(tipoFacturaNodo(f.Tipo)), td(f.NombreCliente), num(fmt(f.Cajas)), num(f.DiasSinRuta, 'eff-bad')
        ])), 6);
    }
    function alertaNoEntregadas(filas, hoy) {
        const resueltos = documentosEntregados();
        const pendientes = [];
        filas.forEach(r => {
            const doc = claveDoc(r), fecha = String(r.Fecha || '').slice(0, 10);
            if (!esFalla(r) || claseParada(r) || !doc || !fecha || fecha >= hoy || resueltos.has(doc)) return;
            resueltos.add(doc);
            pendientes.push(Object.assign({}, r, { Fecha: fecha, Dias: diasEntreFechas(fecha, hoy) }));
        });
        pendientes.sort((a, b) => b.Dias - a.Dias || (b.Cajas || 0) - (a.Cajas || 0));
        return pintarAlerta('noentregadas', pendientes.length ? 'bad' : 'good', pendientes.length, pendientes.length
            ? `${fmt(sum(pendientes, 'Cajas'))} cajas en documentos que el motorista marcó "No entregado"/"Incidencia" y que no volvieron a salir entregados`
            : 'toda falla de entrega ya se resolvió en otra ruta',
        pendientes.map(p => tr([
            td(p.Fecha), td(p.Piloto), td(p.NombreCliente), td(claveDoc(p)), td(p.TipoDocumento), num(fmt(p.Cajas)), td(motivoDe(p)),
            num(p.Dias, p.Dias >= 5 ? 'eff-bad' : 'eff-warn')
        ])), 8);
    }
    function alertaUsoDeApp(filas) {
        const sinRespuesta = g => pct(g.SinResp, g.Aplica);
        const lista = calcularCalificaciones(filas.filter(r => enVentana(r.Fecha, UMBRALES.alertaAppDias)))
            .filter(g => g.Aplica >= UMBRALES.alertaAppMinParadas && sinRespuesta(g) > UMBRALES.alertaAppPctSinResp)
            .sort((a, b) => sinRespuesta(b) - sinRespuesta(a));
        return pintarAlerta('app', lista.length ? 'bad' : 'good', lista.length, lista.length
            ? `motoristas con más de ${UMBRALES.alertaAppPctSinResp}% de sus paradas sin respuesta en la app (últimos ${UMBRALES.alertaAppDias} días, mínimo ${UMBRALES.alertaAppMinParadas} paradas)`
            : `todos los motoristas están usando la app (últimos ${UMBRALES.alertaAppDias} días)`,
        lista.map(g => tr([td(g.Piloto), td(g.Empresa), num(g.Aplica), num(g.SinResp), num(fmtPct(sinRespuesta(g)), 'eff-bad')])), 5);
    }
    function alertaSinLiquidar(rutas, hoy) {
        const dias = rt => diasEntreFechas(rt.Fecha, hoy) || 0;
        const lista = rutas.filter(rt => !rt.Liquidado && dias(rt) >= UMBRALES.diasLiquidar).sort((a, b) => a.Fecha.localeCompare(b.Fecha));
        return pintarAlerta('liquidar', lista.length ? 'bad' : 'good', lista.length, lista.length
            ? `rutas con ${UMBRALES.diasLiquidar}+ días sin liquidar`
            : `todas las rutas de más de ${UMBRALES.diasLiquidar} días están liquidadas`,
        lista.map(rt => tr([
            td(rt.Fecha), td(rt.IdRuta), td(estadoRutaNodo(rt.EstadoRuta)), td(rt.Vehiculo), td(rt.Piloto), num(dias(rt), 'eff-bad')
        ])), 6);
    }
    function alertaSinHoraRegreso(rutas, hoy) {
        const terminadas = rutas.filter(rt => rt.Fecha && rt.Fecha < hoy);
        const porPiloto = new Map();
        terminadas.forEach(rt => {
            const piloto = rt.Piloto || SIN_DATO;
            if (!porPiloto.has(piloto)) porPiloto.set(piloto, { piloto, total: 0, fechas: [] });
            const x = porPiloto.get(piloto);
            x.total += 1;
            if (!rt.HoraRegreso) x.fechas.push(rt.Fecha);
        });
        const lista = Array.from(porPiloto.values()).filter(x => x.fechas.length).sort((a, b) => b.fechas.length - a.fechas.length);
        const faltan = lista.reduce((a, x) => a + x.fechas.length, 0);
        const porcentaje = pct(faltan, terminadas.length);
        const nivel = !faltan ? 'good' : (porcentaje > UMBRALES.hrRegresoPctAlerta ? 'bad' : 'warn');
        return pintarAlerta('hrregreso', nivel, faltan, faltan
            ? `${fmt(faltan)} de ${fmt(terminadas.length)} rutas (${fmtPct(porcentaje)}) sin hora de regreso registrada — Logística debe capturarla al cierre de cada ruta (sin ella no se puede medir la duración)`
            : 'todas las rutas tienen hora de regreso',
        lista.map(x => tr([
            td(x.piloto), num(x.total), num(x.fechas.length, 'eff-bad'), num(fmtPct(pct(x.fechas.length, x.total))), td(x.fechas.sort().slice(-6).join(', '))
        ])), 5);
    }
    function alertaDiasConBajaConfirmacion(filas, hoy) {
        const porDia = new Map();
        filas.forEach(r => {
            const fecha = String(r.Fecha || '').slice(0, 10);
            if (!fecha || fecha >= hoy || !enVentana(fecha, UMBRALES.alertaDiasConfirmacion)) return;
            if (!porDia.has(fecha)) porDia.set(fecha, []);
            porDia.get(fecha).push(r);
        });
        const lista = Array.from(porDia.keys()).sort().map(fecha => {
            const paradas = agruparParadas(porDia.get(fecha)).filter(p => !p.clase);
            const confirmadas = paradas.filter(p => p.confirmada).length;
            return {
                fecha, total: paradas.length, confirmadas, porcentaje: pct(confirmadas, paradas.length),
                sinRespuesta: paradas.filter(p => estadoParada(p) === 'sinresp').length
            };
        }).filter(d => d.total >= UMBRALES.alertaDiaMinParadas && d.porcentaje < UMBRALES.confirmacionDiaMin);
        return pintarAlerta('diaconf', !lista.length ? 'good' : (lista.some(d => d.porcentaje < 60) ? 'bad' : 'warn'), lista.length, lista.length
            ? `días con menos de ${UMBRALES.confirmacionDiaMin}% de paradas confirmadas (últimos ${UMBRALES.alertaDiasConfirmacion} días, sin contar hoy)`
            : `todos los días de los últimos ${UMBRALES.alertaDiasConfirmacion} se confirmaron al ${UMBRALES.confirmacionDiaMin}% o más`,
        lista.map(d => tr([
            td(d.fecha), num(d.total), num(d.confirmadas), num(fmtPct(d.porcentaje), d.porcentaje < 60 ? 'eff-bad' : 'eff-warn'), num(d.sinRespuesta)
        ])), 5);
    }
    function renderAlertas() {
        const hoy = fechaFinVentana();
        const filas = data.confirmacionMotoristas;
        const rutas = agruparRutas(filas);
        const niveles = [
            alertaFacturasSinRuta(), alertaNoEntregadas(filas, hoy), alertaUsoDeApp(filas),
            alertaSinLiquidar(rutas, hoy), alertaSinHoraRegreso(rutas, hoy), alertaDiasConBajaConfirmacion(filas, hoy)
        ];
        const rojas = niveles.filter(n => n === 'bad').length, ambar = niveles.filter(n => n === 'warn').length;
        const resumen = $('alertasResumen');
        if (!resumen) return;
        resumen.className = 'alertas-resumen nivel-' + (rojas ? 'bad' : (ambar ? 'warn' : 'good'));
        resumen.textContent = rojas || ambar
            ? `${rojas} ${plural(rojas, 'alerta crítica', 'alertas críticas')}${ambar ? ' · ' + ambar + ' de atención' : ''} · ${niveles.length - rojas - ambar} sin pendientes — clic en una alerta para ver el detalle`
            : 'Sin alertas activas';
    }

    function horaRegresoNodo(g) {
        const hora = soloHora(g.HoraRegreso);
        if (hora !== SIN_DATO || g.ClaseRuta || !g.Fecha || g.Fecha >= fechaFinVentana()) return hora;
        return nodo('span', 'flag-issue', '⚠ sin registrar', 'Esta ruta no tiene hora de regreso registrada. Logística debe capturarla al cerrar la ruta.');
    }

    // Ventas entre empresas del grupo: se mueven sin ruta.
    function esInterempresa(nombre) { return /ESCOCESA|BOLIK/i.test(String(nombre || '')); }
    // Serie de facturas emitidas después de la entrega; la ruta lleva la entrega.
    function esFacturaDeEntrega(numero) { return String(numero || '').trim().indexOf('99') === 0; }

    const LISTAS = [
        'facturas', 'facturasParaItems', 'facturasEncabezado', 'facturasConRuta', 'reserva', 'reservaLive', 'entregas', 'entregasParaItems',
        'trasladosParaItems', 'rutas', 'rutasPendientesAlDia', 'rutasPendientesLive', 'confirmacionMotoristas', 'cambiosEnvios', 'respaldoCambios'
    ];
    function setRawData(nuevaData) {
        data = Object.assign({}, nuevaData);
        LISTAS.forEach(nombre => { if (!Array.isArray(data[nombre])) data[nombre] = []; });
        construirPerfilesMotoristas();
        indexarLineas();
        rutasResumen = buildRutasResumen();
        poblarFiltrosRutas();
        revisarSeleccion();

        renderKpis(computeKpis());
        renderFacturadoConRuta();
        renderRutasTable();
        renderDetalleTable();
        renderReservaTable();
        renderEntregasPendientesTable();
        renderFacturasSinRuta();
        renderTendencias();
        renderAlertas();
    }
    function renderTendencias() {
        pintarBotonesVentana();
        renderConfirmacionMotoristasTable();
        renderCambiosEnviosTable();
        renderScorecard();
        renderMotivos();
        renderCiclo();
    }

    function setModoUnidad(modo) {
        modoUnidad = modo;
        renderKpis(computeKpis());
    }

    function setModoReserva(modo) {
        modoReserva = modo;
        renderReservaTable();
    }

    function setFiltro(nombre, valor) {
        filtros[nombre] = valor || '';
        revisarSeleccion();
        renderRutasTable();
        renderDetalleTable();
    }

    function applyPalette(empresa) {
        document.documentElement.setAttribute('data-empresa', empresa);
        const insignia = $('brandBadge');
        if (insignia) insignia.textContent = { GRACO: 'GP', BOLIK: 'BK', ESCOCESA: 'ES' }[empresa] || SIN_DATO;
    }

    function setGrupoMotorista(grupo) {
        filtroGrupoMotorista = grupo;
        if (grupo !== 'PROVEEDOR') filtroEmpresaMotorista = '';
        renderConfirmacionMotoristasTable();
        sincronizarKpisExpande();
    }

    // Las tres tarjetas de motoristas comparten una tabla: cada una la abre con su propio grupo.
    function alternarDetalle(kpi) {
        const card = $(kpi.dataset.expande);
        if (!card) return;
        const hayGrupo = kpi.hasAttribute('data-grupo');
        const abrir = !card.classList.contains('abierto') || (hayGrupo && filtroGrupoMotorista !== kpi.dataset.grupo);
        card.classList.toggle('abierto', abrir);
        if (abrir) card.classList.remove('colapsado');
        if (abrir && hayGrupo) setGrupoMotorista(kpi.dataset.grupo);
        else sincronizarKpisExpande();
        if (abrir) card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }

    function sincronizarKpisExpande() {
        document.querySelectorAll('.kpi-expande').forEach(k => {
            const card = $(k.dataset.expande);
            const abierto = !!card && card.classList.contains('abierto') &&
                (!k.hasAttribute('data-grupo') || filtroGrupoMotorista === k.dataset.grupo);
            k.classList.toggle('kpi-abierto', abierto);
            k.setAttribute('aria-expanded', abierto ? 'true' : 'false');
            let ayuda = k.querySelector('.kpi-expande-hint');
            if (!ayuda) k.appendChild(ayuda = nodo('div', 'kpi-expande-hint'));
            ayuda.textContent = abierto ? '▴ clic para ocultar la tabla' : '▾ clic para ver la tabla';
        });
    }

    function instalarEventos() {
        const alClic = (selector, accion) => document.querySelectorAll(selector).forEach(el => el.addEventListener('click', () => accion(el)));
        const alCambiar = (id, accion) => { const el = $(id); if (el) el.addEventListener('change', () => accion(el.value)); };

        alClic('#btnModoCajas', () => setModoUnidad('cajas'));
        alClic('#btnModoDocumentos', () => setModoUnidad('documentos'));
        alClic('#btnReservaAlDia', () => setModoReserva('aldia'));
        alClic('#btnReservaLive', () => setModoReserva('live'));
        alClic('.ventana-sel button[data-dias]', b => { diasTendencia = Number(b.dataset.dias); renderTendencias(); });
        alClic('#filtrosMotoristas button[data-grupo]', b => setGrupoMotorista(b.dataset.grupo));
        alClic('#filtrosScore button[data-grupo-score]', b => { filtroGrupoScore = b.dataset.grupoScore; renderScorecard(); });
        alClic('.kpi-expande', alternarDetalle);
        document.querySelectorAll('.kpi-expande').forEach(k => k.addEventListener('keydown', ev => {
            if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); alternarDetalle(k); }
        }));

        alCambiar('filtroVehiculo', v => setFiltro('vehiculo', v));
        alCambiar('filtroPiloto', v => setFiltro('piloto', v));
        alCambiar('filtroBodega', v => setFiltro('bodega', v));
        alCambiar('filtroTipoVehiculo', v => setFiltro('tipoVehiculo', v));
        alCambiar('filtroBodegaLinea', v => setFiltro('bodegaLinea', v));
        alCambiar('filtroDiasSinRuta', renderFacturasSinRuta);
        alCambiar('filtroEmpresaMotorista', empresa => {
            filtroEmpresaMotorista = empresa;
            if (empresa) filtroGrupoMotorista = 'PROVEEDOR';
            renderConfirmacionMotoristasTable();
            sincronizarKpisExpande();
        });
        sincronizarKpisExpande();
    }

    return {
        instalarEventos, setRawData, applyPalette, hoyLocal,
        __test: {
            cargar: nuevaData => { setRawData(nuevaData); return { kpis: computeKpis(), rutas: rutasResumen }; },
            fueEntregado, agruparParadas, calcularCalificaciones, facturasSinRuta, estadisticasCiclo, grupoMotorista,
            diasEntreFechas, soloHora, ESTADOS_RUTA, UMBRALES, PESOS_SCORE
        }
    };
})();

// Herramientas de tarjeta: Excel, minimizar y ordenar. El .xlsx se arma aquí, sin librerías externas.
const RutasFacturacionTools = (() => {
    'use strict';
    const TABLA_CRC = (() => {
        const t = new Uint32Array(256);
        for (let n = 0; n < 256; n++) {
            let c = n;
            for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
            t[n] = c >>> 0;
        }
        return t;
    })();
    function crc32(bytes) {
        let c = 0xFFFFFFFF;
        for (let i = 0; i < bytes.length; i++) c = TABLA_CRC[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
        return (c ^ 0xFFFFFFFF) >>> 0;
    }
    const enc = new TextEncoder();

    function crearZip(archivos) {
        const partes = [], central = [];
        let offset = 0;
        archivos.forEach(a => {
            const nombre = enc.encode(a.nombre);
            const crc = crc32(a.datos);
            const lh = new DataView(new ArrayBuffer(30));
            lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true);
            lh.setUint16(8, 0, true); lh.setUint16(10, 0, true); lh.setUint16(12, 0x21, true);
            lh.setUint32(14, crc, true); lh.setUint32(18, a.datos.length, true); lh.setUint32(22, a.datos.length, true);
            lh.setUint16(26, nombre.length, true); lh.setUint16(28, 0, true);
            partes.push(new Uint8Array(lh.buffer), nombre, a.datos);
            const ch = new DataView(new ArrayBuffer(46));
            ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true);
            ch.setUint16(10, 0, true); ch.setUint16(12, 0, true); ch.setUint16(14, 0x21, true);
            ch.setUint32(16, crc, true); ch.setUint32(20, a.datos.length, true); ch.setUint32(24, a.datos.length, true);
            ch.setUint16(28, nombre.length, true); ch.setUint32(42, offset, true);
            central.push(new Uint8Array(ch.buffer), nombre);
            offset += 30 + nombre.length + a.datos.length;
        });
        let tamCentral = 0;
        central.forEach(c => { tamCentral += c.length; });
        const eocd = new DataView(new ArrayBuffer(22));
        eocd.setUint32(0, 0x06054b50, true); eocd.setUint16(8, archivos.length, true); eocd.setUint16(10, archivos.length, true);
        eocd.setUint32(12, tamCentral, true); eocd.setUint32(16, offset, true);
        return new Blob([...partes, ...central, new Uint8Array(eocd.buffer)],
            { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    }

    function esc(t) {
        return String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
            .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
    }
    function colLetra(i) { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }

    function xmlHoja(filas) {
        const out = ['<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetData>'];
        filas.forEach((fila, r) => {
            out.push(`<row r="${r + 1}">`);
            fila.forEach((c, i) => {
                const ref = colLetra(i) + (r + 1);
                if (c.t === 'n') out.push(`<c r="${ref}"><v>${c.v}</v></c>`);
                else if (c.t === 'p') out.push(`<c r="${ref}" s="2"><v>${c.v}</v></c>`);
                else if (c.v === '' || c.v === null) out.push(`<c r="${ref}"/>`);
                else out.push(`<c r="${ref}" t="inlineStr"${c.b ? ' s="1"' : ''}><is><t xml:space="preserve">${esc(c.v)}</t></is></c>`);
            });
            out.push('</row>');
        });
        out.push('</sheetData></worksheet>');
        return out.join('');
    }

    function crearXlsx(hojas) {
        const nombres = [];
        const nombreUnico = n => {
            let base = (n || 'Hoja').replace(/[\[\]\*\?\/\\:]/g, ' ').trim().slice(0, 28) || 'Hoja', x = base, k = 2;
            while (nombres.includes(x)) x = base.slice(0, 26) + ' ' + (k++);
            nombres.push(x); return x;
        };
        const hs = hojas.map(h => ({ nombre: nombreUnico(h.nombre), filas: h.filas }));
        const u8 = t => enc.encode(t);
        const archivos = [
            { nombre: '[Content_Types].xml', datos: u8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' + hs.map((h, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') + '</Types>') },
            { nombre: '_rels/.rels', datos: u8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>') },
            { nombre: 'xl/workbook.xml', datos: u8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' + hs.map((h, i) => `<sheet name="${esc(h.nombre)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') + '</sheets></workbook>') },
            { nombre: 'xl/_rels/workbook.xml.rels', datos: u8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + hs.map((h, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') + `<Relationship Id="rId${hs.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`) },
            { nombre: 'xl/styles.xml', datos: u8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="10" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs></styleSheet>') }
        ];
        hs.forEach((h, i) => archivos.push({ nombre: `xl/worksheets/sheet${i + 1}.xml`, datos: u8(xmlHoja(h.filas)) }));
        return crearZip(archivos);
    }

    function textoCelda(td) {
        const c = td.cloneNode(true);
        c.querySelectorAll('br').forEach(b => b.replaceWith(' / '));
        return c.textContent.replace(/\s+/g, ' ').trim();
    }
    function celda(texto, esNumCol) {
        const t = texto.trim();
        if (/^-?[\d,]+(\.\d+)?$/.test(t) && (esNumCol || !/^0\d/.test(t)) && esNumCol) return { t: 'n', v: Number(t.replace(/,/g, '')) };
        if (/^-?[\d,]+(\.\d+)?%$/.test(t)) return { t: 'p', v: Number(t.replace(/[,%]/g, '')) / 100 };
        return { t: 's', v: t };
    }
    function filasDeTabla(tabla) {
        const filas = [];
        const ths = Array.from(tabla.querySelectorAll('thead th'));
        filas.push(ths.map(th => ({ t: 's', v: textoCelda(th), b: true })));
        const numCols = ths.map(th => th.classList.contains('num'));
        tabla.querySelectorAll('tbody tr').forEach(tr => {
            const tds = Array.from(tr.children);
            if (tds.length === 1 && Number(tds[0].getAttribute('colspan')) > 1) return;
            filas.push(tds.map((td, i) => celda(textoCelda(td), numCols[i])));
        });
        return filas;
    }
    function tituloDeTarjeta(card) {
        const h = card.querySelector('h3');
        return h ? h.textContent.replace(/\s+/g, ' ').trim() : 'Tabla';
    }
    function sufijoArchivo() {
        return document.getElementById('empresa').value + '_' + document.getElementById('fecha').value;
    }
    function nombreArchivo(base) {
        const limpio = base.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60);
        return `RutasVsFacturacion_${limpio}_${sufijoArchivo()}.xlsx`;
    }
    function descargar(blob, nombre) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = nombre;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
    }
    function exportarTarjeta(card) {
        const tabla = card.querySelector('table');
        if (!tabla) return;
        const titulo = tituloDeTarjeta(card);
        descargar(crearXlsx([{ nombre: titulo, filas: filasDeTabla(tabla) }]), nombreArchivo(titulo));
    }
    function exportarTodo() {
        const hojas = [];
        document.querySelectorAll('.card').forEach(card => {
            const tabla = card.querySelector('table');
            if (tabla) hojas.push({ nombre: tituloDeTarjeta(card), filas: filasDeTabla(tabla) });
        });
        if (hojas.length) descargar(crearXlsx(hojas), nombreArchivo('Todas_las_tablas'));
    }

    const CLAVE = 'rutasfacturacion.colapsados';
    function leerEstado() { try { return JSON.parse(localStorage.getItem(CLAVE) || '{}') || {}; } catch (e) { return {}; } }
    function guardarEstado(est) { try { localStorage.setItem(CLAVE, JSON.stringify(est)); } catch (e) {  } }

    function aplicar(el, colapsado, boton) {
        el.classList.toggle('colapsado', colapsado);
        if (boton) { boton.textContent = colapsado ? '▸' : '▾'; boton.setAttribute('aria-expanded', colapsado ? 'false' : 'true'); boton.title = colapsado ? 'Expandir' : 'Minimizar'; }
    }
    function crearBotonColapso(el, clave) {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'tool-btn tool-colapso';
        const est = leerEstado();
        aplicar(el, !!est[clave], b);
        b.addEventListener('click', ev => {
            ev.stopPropagation();
            const nuevo = !el.classList.contains('colapsado');
            aplicar(el, nuevo, b);
            const e2 = leerEstado(); if (nuevo) e2[clave] = 1; else delete e2[clave]; guardarEstado(e2);
        });
        return b;
    }
    function todo(colapsar) {
        const est = {};
        document.querySelectorAll('.bloque, .card').forEach(el => {
            const b = el.querySelector(':scope > .bloque-header .tool-colapso, :scope > .card-head .tool-colapso');
            if (b) aplicar(el, colapsar, b);
            if (colapsar && el.dataset.clave) est[el.dataset.clave] = 1;
        });
        guardarEstado(est);
    }

    function instalar() {
        document.querySelectorAll('.bloque').forEach(bl => {
            const h = bl.querySelector(':scope > .bloque-header');
            const t = bl.querySelector('.bloque-titulo');
            if (!h) return;
            bl.dataset.clave = 'bloque:' + (t ? t.textContent.trim() : '');
            h.insertBefore(crearBotonColapso(bl, bl.dataset.clave), h.firstChild);
        });
        document.querySelectorAll('.card').forEach(card => {
            const h3 = card.querySelector(':scope > h3');
            if (!h3) return;
            const head = document.createElement('div');
            head.className = 'card-head';
            card.insertBefore(head, h3);
            head.appendChild(h3);
            const tools = document.createElement('span');
            tools.className = 'card-tools';
            const clave = 'card:' + (h3.id || h3.textContent.trim().slice(0, 40));
            card.dataset.clave = clave;
            if (card.querySelector('table')) {
                const x = document.createElement('button');
                x.type = 'button'; x.className = 'tool-btn'; x.textContent = '⬇ Excel'; x.title = 'Descargar esta tabla como Excel (.xlsx)';
                x.addEventListener('click', ev => { ev.stopPropagation(); exportarTarjeta(card); });
                tools.appendChild(x);
            }
            tools.appendChild(crearBotonColapso(card, clave));
            head.appendChild(tools);
        });
        const barra = document.createElement('div');
        barra.className = 'tools-barra';
        [['⬇ Excel (todas las tablas)', exportarTodo], ['Minimizar todo', () => todo(true)], ['Expandir todo', () => todo(false)]]
            .forEach(([texto, accion]) => {
                const b = document.createElement('button');
                b.type = 'button'; b.className = 'tool-btn'; b.textContent = texto;
                b.addEventListener('click', accion);
                barra.appendChild(b);
            });
        document.getElementById('contenido').prepend(barra);
        instalarOrden();
    }

    const ordenes = new WeakMap();
    const observadores = new WeakMap();
    const filasDatos = tbody => Array.from(tbody.children).filter(tr => !(tr.children.length === 1 && Number(tr.children[0].getAttribute('colspan')) > 1));
    function claveOrden(td) {
        const t = (td ? td.textContent : '').replace(/\s+/g, ' ').trim();
        if (t === '' || t === '—' || t === '-') return { vacio: true };
        if (/^-?[\d,]*\.?\d+\s*%?$/.test(t)) return { n: Number(t.replace(/[,%\s]/g, '')) };
        const fr = t.match(/^(\d+)\/(\d+)$/);
        if (fr) return { n: Number(fr[2]) > 0 ? Number(fr[1]) / Number(fr[2]) : 0 };
        return { s: t };
    }
    function aplicarOrden(tabla) {
        const tbody = tabla.tBodies[0];
        if (!tbody) return;
        const filas = filasDatos(tbody);
        const est = ordenes.get(tabla);
        filas.forEach((tr, i) => { if (tr.dataset.o === undefined) tr.dataset.o = i; });
        let ordenadas;
        if (!est) {
            ordenadas = filas.slice().sort((a, b) => Number(a.dataset.o) - Number(b.dataset.o));
        } else {
            ordenadas = filas.slice().sort((a, b) => {
                const x = claveOrden(a.children[est.col]), y = claveOrden(b.children[est.col]);
                if (x.vacio || y.vacio) return x.vacio === y.vacio ? Number(a.dataset.o) - Number(b.dataset.o) : (x.vacio ? 1 : -1);
                let c;
                if (x.n !== undefined && y.n !== undefined) c = x.n - y.n;
                else if (x.n !== undefined) c = -1;
                else if (y.n !== undefined) c = 1;
                else c = x.s.localeCompare(y.s, 'es', { numeric: true, sensitivity: 'base' });
                return c * est.dir || Number(a.dataset.o) - Number(b.dataset.o);
            });
        }
        ordenadas.forEach(tr => tbody.appendChild(tr));
        const obs = observadores.get(tabla);
        if (obs) obs.takeRecords();
        tabla.querySelectorAll('thead th').forEach((th, i) => {
            th.classList.remove('sort-asc', 'sort-desc');
            th.removeAttribute('aria-sort');
            if (est && est.col === i) {
                th.classList.add(est.dir === 1 ? 'sort-asc' : 'sort-desc');
                th.setAttribute('aria-sort', est.dir === 1 ? 'ascending' : 'descending');
            }
        });
    }
    function instalarOrden() {
        document.querySelectorAll('table').forEach(tabla => {
            if (tabla.dataset.ordenable) return;
            const ths = tabla.querySelectorAll('thead th');
            if (!ths.length || tabla.querySelectorAll('thead tr').length > 1 || !tabla.tBodies[0]) return;
            tabla.dataset.ordenable = '1';
            ths.forEach((th, i) => {
                th.classList.add('ordenable');
                th.title = 'Clic para ordenar';
                th.addEventListener('click', ev => {
                    if (ev.target.closest && ev.target.closest('select, input, button')) return;
                    const est = ordenes.get(tabla);
                    if (!est || est.col !== i) ordenes.set(tabla, { col: i, dir: 1 });
                    else if (est.dir === 1) ordenes.set(tabla, { col: i, dir: -1 });
                    else ordenes.delete(tabla);
                    aplicarOrden(tabla);
                });
            });
            const obs = new MutationObserver(() => {

                const tb = tabla.tBodies[0];
                filasDatos(tb).forEach((tr, i) => { tr.dataset.o = i; });
                if (ordenes.get(tabla)) aplicarOrden(tabla);
            });
            obs.observe(tabla.tBodies[0], { childList: true });
            observadores.set(tabla, obs);
            filasDatos(tabla.tBodies[0]).forEach((tr, i) => { tr.dataset.o = i; });
        });
    }
    return { instalar, crearXlsx };
})();

// Consulta al servidor. La ventana "Cargando…" es la misma de Gerencia Comercial.
const RutasFacturacionPagina = (() => {
    'use strict';
    const $ = id => document.getElementById(id);
    let consulta = null;
    let espera = 0;

    function mostrarEstado(texto, esError) {
        $('status').textContent = texto;
        $('status').classList.toggle('status-error', !!esError);
        // Sin datos válidos se oculta todo: cifras de otra fecha o empresa, o en cero, engañarían.
        if (esError) $('contenido').hidden = true;
    }

    async function pedirDatos(fecha, empresa, signal) {
        const direccion = document.body.dataset.url + '?' + new URLSearchParams({ fecha, empresa });
        const respuesta = await fetch(direccion, { credentials: 'same-origin', cache: 'no-store', signal });
        if (respuesta.redirected && /\/login/i.test(respuesta.url)) {
            window.location.reload();
            throw new Error('La sesión terminó. Vuelve a iniciar sesión.');
        }
        let datos = null;
        try { datos = await respuesta.json(); } catch (error) { if (signal.aborted) throw error; }
        if (!respuesta.ok || !datos || datos.error) {
            throw new Error((datos && datos.error) || 'No fue posible consultar los datos. Intenta nuevamente o contacta a IT.');
        }
        return datos;
    }

    async function cargar() {
        clearTimeout(espera);
        if (consulta) consulta.abort();
        const propia = consulta = new AbortController();
        const fecha = $('fecha').value;
        if (!fecha) { mostrarEstado('Selecciona una fecha.', true); return; }

        const terminar = window.GerenciaComercialEspera.iniciar('Consultando rutas y facturación');
        mostrarEstado('Cargando…');
        $('contenido').classList.add('loading');
        try {
            const datos = await pedirDatos(fecha, $('empresa').value, propia.signal);
            if (propia !== consulta) return;
            RutasFacturacionDashboard.setRawData(datos);
            $('contenido').hidden = false;
            mostrarEstado('Actualizado ' + new Date().toLocaleTimeString('es-GT'));
        } catch (error) {
            if (propia !== consulta) return;
            console.error(error);
            mostrarEstado(error instanceof TypeError ? 'No hay conexión con el servidor. Intenta nuevamente.' : error.message, true);
        } finally {
            terminar();
            if (propia === consulta) $('contenido').classList.remove('loading');
        }
    }

    function iniciar() {
        RutasFacturacionDashboard.instalarEventos();
        RutasFacturacionTools.instalar();
        RutasFacturacionDashboard.applyPalette($('empresa').value);
        $('fecha').value = RutasFacturacionDashboard.hoyLocal();
        $('refresh').addEventListener('click', cargar);
        $('empresa').addEventListener('change', () => {
            RutasFacturacionDashboard.applyPalette($('empresa').value);
            cargar();
        });
        // Al teclear la fecha el navegador avisa en cada cifra: se espera a que quede completa.
        $('fecha').addEventListener('change', () => {
            clearTimeout(espera);
            if (!$('fecha').value || $('fecha').value >= '2015') espera = setTimeout(cargar, 600);
        });
        cargar();
    }
    return { iniciar, cargar };
})();

if (typeof document !== 'undefined') document.addEventListener('DOMContentLoaded', RutasFacturacionPagina.iniciar);
if (typeof module !== 'undefined' && module.exports) {
    module.exports = { RutasFacturacionDashboard, RutasFacturacionTools, RutasFacturacionPagina };
}
