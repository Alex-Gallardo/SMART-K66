/* =============================================================================
   Status MP — pantallas simplificadas (2026-12-30, rediseño pedido por Luigi)

   Cuatro pantallas sobre los mismos exports de SAP que ya usa el dashboard:
     1. Papel        — una fila por bobina, ordenada por urgencia; al abrirla,
                       curva de stock proyectado + curva recomendada + fechas
                       sugeridas para hacer pedidos.
     2. Pedido       — arma el pedido por proveedor (mínimos 50 t China /
                       10 t por ancho y gramaje y 20 t por pedido en Magna) y lo descarga en Excel.
     3. Producción   — cobertura de cada vaso contra su mínimo y meta, y plan
                       de producción descargable / copiable a un cuadro.
     4. Datos y supuestos — cargas, reglas editables y avisos.

   No calcula consumos por su cuenta: los toma de MPStockViz.getPlanBase()
   (histórico con migraciones, pronóstico 2027, esperado), de modo que las
   migraciones y el pronóstico siguen un solo cálculo. Lo que sí hace aquí:
   la demanda es la MAYOR de las tres fuentes, se anota cuál ganó (H/P/E), y
   se simulan llegadas de OC, quiebre, fechas de pedido, mínimos de proveedor,
   deuda de pedidos y corridas mínimas de producción.
   ============================================================================= */
const StatusMPPlan = (() => {
  'use strict';

  // ---------------------------------------------------------------- utilidades
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = s => String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');
  function pick(r, ...names) {
    const keys = Object.keys(r || {});
    for (const n of names) {
      const k = keys.find(k => norm(k) === norm(n));
      if (k !== undefined && r[k] !== null && r[k] !== '') return r[k];
    }
    return null;
  }
  const num = v => {
    if (v === null || v === undefined || v === '') return null;
    const x = typeof v === 'number' ? v : parseFloat(String(v).replace(/,/g, ''));
    return isFinite(x) ? x : null;
  };
  const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const DAY = 86400000;
  function utc(y, m, d) { return new Date(Date.UTC(y, m, d)); }
  function toDate(v) {
    if (v === null || v === undefined || v === '') return null;
    if (v instanceof Date) return isNaN(v) ? null : utc(v.getFullYear(), v.getMonth(), v.getDate());
    if (typeof v === 'number' && v > 20000 && v < 80000) return new Date(Date.UTC(1899, 11, 30) + Math.round(v) * DAY); // serial de Excel
    const s = String(v).trim();
    let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return utc(+m[1], +m[2] - 1, +m[3]);
    m = s.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})/);
    if (m) return utc(+m[3], +m[2] - 1, +m[1]);
    return null;
  }
  function hoyFecha() {
    if (window.__mpHoy) { const d = toDate(window.__mpHoy); if (d) return d; }
    const n = new Date(); return utc(n.getFullYear(), n.getMonth(), n.getDate());
  }
  let HOY = hoyFecha();
  const diasDesde = d => Math.round((d - HOY) / DAY);
  const sumaDias = (d, n) => new Date(d.getTime() + n * DAY);
  const iso = d => d.toISOString().slice(0, 10);
  function fd(d, conAnio) {
    if (!d) return '—';
    const dd = d instanceof Date ? d : toDate(d);
    if (!dd) return '—';
    const y = dd.getUTCFullYear();
    return dd.getUTCDate() + ' ' + MES[dd.getUTCMonth()] + ((conAnio || y !== HOY.getUTCFullYear()) ? ' ' + String(y).slice(2) : '');
  }
  const fdn = (n, conAnio) => fd(sumaDias(HOY, n), conAnio);
  const fmt = v => (v === null || v === undefined || !isFinite(v)) ? '—' : Math.round(v).toLocaleString('en-US');
  const fmt1 = v => (v === null || v === undefined || !isFinite(v)) ? '—' : (Math.round(v * 10) / 10).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const cajaRedondeo = (n, vpu) => (n > 0 && vpu > 0) ? Math.ceil(n / vpu - 1e-9) * vpu : 0;

  // ------------------------------------------------------------------- estado
  const CFG_DEF = {
    colchonDias: 21,       // colchón sobre el lead time de SAP (atrasos de puerto / naviera)
    papelMinMeses: 3,      // piso de papel al llegar un pedido
    papelMetaMeses: 4,     // meta de papel al llegar un pedido
    papelCicloMeses: 2,    // pedidos posteriores al primero: al menos estos meses de consumo
    chinaMinTon: 50,       // mínimo por PO (suma de bobinas) para proveedores de China
    magnaMinTon: 10,       // Magna (USA): mínimo por ancho y gramaje
    magnaPedidoTon: 20,    // Magna (USA): mínimo por pedido (suma de todos los anchos y gramajes)
    ptMinMeses: 2,         // vasos de inventario comprometido: piso
    ptMetaMeses: 3,        // vasos de inventario comprometido: meta
    genericoMin: 50000,    // vasos genéricos / sin impresión: mínimo en bodega (el mayor de meses o este)
    corridaMin: 25000,     // corrida mínima de producción (vasos)
    corridaEnA: false,     // aplicar la corrida mínima también a vasos "por pedido"
    loteMinTon: 5,         // pedidos posteriores al primero: lote mínimo por bobina (t)
    ventanaProxDias: 30,   // pedidos con entrega dentro de estos días cuentan como "próximos"
    lt_default: 125,       // lead time si SAP no lo trae
  };
  const CHINA = ['Wuzhou', 'Nanning', 'Kingdom'];
  const PROVEEDORES = ['Wuzhou', 'Nanning', 'Kingdom', 'Magna', 'Sin proveedor'];
  const S = {
    cfg: Object.assign({}, CFG_DEF),
    compras: [], stockPT: [], pedidos: [], opAbiertas: [],
    cargado: { compras: false, stockPT: false, pedidos: false, opAbiertas: false },
    base: null, papel: null, prod: null,
    ui: { tab: 'papel', papelTab: 'ya', papelBusca: '', papelAbre: null, pedProv: null, prodTab: 'accion', prodGrupo: 'todos', prodAbre: null, prodSub: 'cobertura', prodBusca: '' },
    ped: { manual: {}, incl: {}, prov: {}, swap: {}, ref: '' },
    plan: { items: {}, nota: '' },
    migra: { MP00020: 'MP00620' },   // papel que se deja de comprar -> papel que lo reemplaza (equivalentes; el actual solo se consume)
    asigna: {},                      // bobina sin tipo de vaso -> tipo de vaso asignado a mano
    provFila: { '8DW': 'Nanning' },   // proveedor preferido por requerimiento (vacío = automático)
    excluidos: {},          // pedidos de venta que el usuario marca como "no real" (cantidades proyectadas)
    root: null, legacy: null,
  };
  try { const g = JSON.parse(localStorage.getItem('statusmp_plan_cfg') || 'null'); if (g) Object.assign(S.cfg, g); } catch (e) { /* sin storage */ }
  try { const g = JSON.parse(localStorage.getItem('statusmp_plan_provfila') || 'null'); if (g) Object.assign(S.provFila, g); } catch (e) { /* sin storage */ }
  try { const g = JSON.parse(localStorage.getItem('statusmp_plan_migra') || 'null'); if (g) S.migra = g; } catch (e) { /* sin storage */ }
  try { const g = JSON.parse(localStorage.getItem('statusmp_plan_asigna') || 'null'); if (g) S.asigna = g; } catch (e) { /* sin storage */ }
  // Tipo de vaso de una bobina: el del mapeo, el asignado a mano ('-' = no contar) o, si es de fondo, el de su especificación
  function filaDeBobina(b) {
    if (b.fila) return { fk: b.fila.key, how: 'mapeo' };
    const a = S.asigna[b.code];
    if (a === '-') return { fk: null, how: 'excluida' };
    if (a) return { fk: a, how: 'manual' };
    const au = b.ancho && b.gsm ? AUTO_FONDO[specDe(b.desc)] : null;
    return au ? { fk: au, how: 'spec' } : { fk: null, how: 'ninguna' };
  }
  function guardarMigra() { try { localStorage.setItem('statusmp_plan_migra', JSON.stringify(S.migra)); localStorage.setItem('statusmp_plan_asigna', JSON.stringify(S.asigna)); } catch (e) { /* sin storage */ } }
  const estadoEf = b => (S.migra[b.code] && b.estado !== 'DESCONTINUADO' && b.estado !== 'DUPLICADO') ? 'TRANSICION' : b.estado;
  function guardarProvFila() { try { localStorage.setItem('statusmp_plan_provfila', JSON.stringify(S.provFila)); } catch (e) { /* sin storage */ } }
  function guardarCfg() { try { localStorage.setItem('statusmp_plan_cfg', JSON.stringify(S.cfg)); } catch (e) { /* sin storage */ } }

  // -------------------------------------------------------- entradas de datos
  let tRecalc = null;
  function programar() { clearTimeout(tRecalc); tRecalc = setTimeout(recalcular, 40); }
  // rows = null: la consulta falló. Una lista vacía sí es un dato (no hay nada pendiente).
  function setComprasRows(rows) { S.compras = rows || []; S.cargado.compras = Array.isArray(rows); programar(); }
  function setStockPTRows(rows) { S.stockPT = rows || []; S.cargado.stockPT = Array.isArray(rows); programar(); }
  function setPedidosRows(rows) { S.pedidos = rows || []; S.cargado.pedidos = Array.isArray(rows); programar(); }
  function setProdAbiertaRows(rows) { S.opAbiertas = rows || []; S.cargado.opAbiertas = Array.isArray(rows); programar(); }
  function notificarBase() { programar(); }   // los demás loaders (stock MP, consumo, parámetros, pronóstico) pasan por MPStockViz

  // ---------------------------------------------------------------- papel
  function proveedorCorto(n) {
    n = String(n || '').toUpperCase();
    if (n.includes('MAGNA')) return 'Magna';
    if (n.includes('WUZHOU')) return 'Wuzhou';
    if (n.includes('NANNING')) return 'Nanning';
    if (n.includes('KINGDOM')) return 'Kingdom';
    return null;
  }
  // Bobina equivalente de otro proveedor: mismo tipo de vaso (o grupo de fondos) y mismo ancho, vigente (no transición).
  function equivalenteEn(r, prov) {
    const P = S.papel; if (!P || !r.filaRef) return null;
    const c = P.rows.filter(x => x !== r && x.filaRef === r.filaRef && x.ancho === r.ancho && !x.transicion && x.prov === prov);
    c.sort((a, b) => ((b.D > 0 ? 1 : 0) - (a.D > 0 ? 1 : 0)) || (b.D - a.D) || ((b.stock + b.enc) - (a.stock + a.enc)));
    return c[0] || null;
  }
  // Tipos de vaso a los que se puede asignar una bobina (los fondos van agrupados por bebida)
  function opcionesFila() {
    const out = [], usadas = new Set();
    ((S.base && S.base.filas) || []).forEach(d => {
      const g = FONDO_GRUPOS.find(x => x.filas.includes(d.key));
      if (!g) out.push({ key: d.key, label: d.label });
      else if (!usadas.has(g.key)) { usadas.add(g.key); out.push({ key: g.filas[0], label: g.label }); }
    });
    return out;
  }
  function provEfectivo(r) { return S.ped.prov[r.code] || r.prov || 'Sin proveedor'; }

  // Llegadas esperadas de OC (líneas abiertas) y último proveedor por código.
  function indexarCompras() {
    const prov = new Map(), ultima = new Map(), llegadas = new Map();
    S.compras.forEach(r => {
      const code = String(pick(r, 'ItemCode') || '').trim(); if (!code) return;
      const fp = toDate(pick(r, 'FechaPedido')) || utc(2000, 0, 1);
      if (!ultima.has(code) || fp >= ultima.get(code)) { ultima.set(code, fp); prov.set(code, pick(r, 'NombreProveedor')); }
      const est = String(pick(r, 'EstadoLinea') || 'O').toUpperCase();
      const pend = num(pick(r, 'CantidadPendiente')) || 0;
      if (est === 'O' && pend > 0) {
        const fe = toDate(pick(r, 'FechaEntregaEsperada')) || sumaDias(HOY, S.cfg.lt_default);
        if (!llegadas.has(code)) llegadas.set(code, []);
        llegadas.get(code).push({ date: fe, day: diasDesde(fe), qty: Math.round(pend), oc: pick(r, 'OrdenNumero', 'OrdenDocEntry') });
      }
    });
    llegadas.forEach(l => l.sort((a, b) => a.day - b.day));
    return { prov, llegadas };
  }

  // Proyección de stock (MTS) a "day" días desde hoy; las llegadas vencidas cuentan como ya recibidas.
  function proyectar(r, day, extra) {
    let s = r.stock - (r.D / 30.4) * day;
    for (const a of r.arr) if (a.day <= day) s += a.qty;
    if (extra) for (const a of extra) if (a.llega <= day) s += a.qty;
    return s;
  }

  // Fechas recomendadas de pedido: se pide el día en que, de no hacerlo, el stock proyectado al
  // llegar el pedido (día + lead time + colchón) quedaría bajo el piso. Primer pedido: lo necesario
  // para llegar a la meta; los siguientes, al menos "ciclo" meses de consumo.
  function simularPedidos(r, cfg) {
    const T = 426, ords = [];
    if (!(r.D > 0)) return ords;
    const minD = cfg.papelMinMeses * r.D, metaD = cfg.papelMetaMeses * r.D, extra = [];
    for (let day = 0; day <= T && ords.length < 5; day++) {
      const llega = day + r.lte;
      const pa = proyectar(r, llega, extra);
      if (pa < minD) {
        let need = metaD - pa;
        if (ords.length) {
          need = Math.max(need, cfg.papelCicloMeses * r.D);
          if (r.kgm && r.unidad !== 'kg') need = Math.max(need, cfg.loteMinTon * 1000 / r.kgm);
        }
        const o = { day, llega, qty: Math.round(need), primero: ords.length === 0 };
        ords.push(o); extra.push(o);
      }
    }
    return ords;
  }

  function kgPorMetro(b) {
    if (!b.ancho || !b.gsm) return null;
    return (b.ancho / 1000) * ((b.gsm || 0) + (b.pe1 || 0) + (b.pe2 || 0)) / 1000;
  }

  // Fondos (bottom stock): el papel se "slitea" (se corta a anchos menores), así que los fondos son
  // intercambiables por especificación de papel, no por ancho. Dos familias: bebida caliente (8oz y 12/16oz
  // SW/DW) y bebida fría (CC). El 8oz BA tiene fondo propio y no se mezcla.
  const FONDO_GRUPOS = [
    { key: 'FH', label: 'Fondo bebida caliente', sub: 'fondo · 8oz y 12/16oz SW/DW', filas: ['F8', 'F1216'], bebida: 'caliente' },
    { key: 'FC', label: 'Fondo bebida fría', sub: 'fondo · 12, 16, 21 y 30 CC', filas: ['F12CC', 'F16CC', 'F21CC', 'F30CC'], bebida: 'fria' },
  ];
  const FONDO_SPEC = { '16/210/22': 'FC', '17.6/229.5/23.4': 'FH' };
  // Bobinas sin tipo de vaso en el mapeo cuya especificación es de fondo: cuentan como fondo (se slitean al ancho que haga falta)
  const AUTO_FONDO = { '16/210/22': 'F12CC', '17.6/229.5/23.4': 'F8', '17/220/23': 'F8', '14/220/26': 'F8' };
  const BEBIDA_FRIA = new Set(['12CC', '16CC', '21CC', '30CC']);
  function specDe(desc) {
    const m = /\(\s*([\d.]+)\s*PE\s*\+\s*([\d.]+)\s*GSM\s*\+\s*([\d.]+)\s*PE\s*\)/i.exec(desc || '');
    return m ? (+m[1]) + '/' + (+m[2]) + '/' + (+m[3]) : null;
  }
  function grupoDe(fk, desc) {
    if (!fk) return null;
    const g = FONDO_GRUPOS.find(x => x.filas.includes(fk));
    if (!g) return fk;
    return FONDO_SPEC[specDe(desc)] || g.key;
  }
  const ROL_TXT = { Interior: 'pared interior', Exterior: 'pared exterior', Fondo: 'fondo (bottom stock)' };

  // Cobertura, quiebre y fechas de pedido de una unidad de planeación (bobina suelta o tipo de vaso).
  function evaluarPlan(r) {
    const cfg = S.cfg, dd = r.D / 30.4;
    r.quiebreDia = null;
    if (dd > 0) for (let day = 0; day <= 730; day++) { if (proyectar(r, day) <= 0) { r.quiebreDia = day; break; } }
    const alLlegar = proyectar(r, r.lte);
    r.mesAlLlegar = r.D > 0 ? alLlegar / r.D : null;
    r.cobMes = r.D > 0 ? r.stock / r.D : null;
    r.cobConEnc = r.D > 0 ? (r.stock + r.enc) / r.D : null;
    r.riesgo = r.quiebreDia !== null && r.quiebreDia < r.lte;
    r.ords = simularPedidos(r, cfg);
    const o1 = r.ords[0];
    r.fechaPedidoDia = o1 ? o1.day : null;
    r.pedQty = o1 ? o1.qty : 0;
    if (r.D <= 0) r.acc = 'revisar';
    else if (!o1) r.acc = 'ok';
    else if (o1.day <= 0) r.acc = 'ya';
    else if (o1.day <= 30) r.acc = 'pronto';
    else r.acc = 'ok';
  }

  function calcPapel() {
    const cfg = S.cfg, base = S.base;
    const res = { rows: [], sinConsumo: [], sinPeso: [], filas: [] };
    if (!base || !base.bobinas.length) return res;
    const { prov, llegadas } = indexarCompras();
    const filaLabel = new Map((base.filas || []).map(f => [f.key, f.label]));
    FONDO_GRUPOS.forEach(g => filaLabel.set(g.key, g.label));
    res.descont = [];
    base.bobinas.forEach(b => {
      if (b.estado === 'DESCONTINUADO' || b.estado === 'DUPLICADO') {
        const kg0 = kgPorMetro(b), dem = Math.max(b.H, b.P, b.E), llegs = (llegadas.get(b.code) || []).reduce((a, x) => a + x.qty, 0);
        if (b.stock > 0 || dem > 0 || llegs > 0) res.descont.push({ code: b.code, desc: b.desc, stockT: kg0 ? b.stock * kg0 / 1000 : null, stock: Math.round(b.stock), dem: Math.round(dem), enc: Math.round(llegs) });
        return;
      }
      const arr = (llegadas.get(b.code) || []).slice();
      const enc = arr.reduce((a, x) => a + x.qty, 0);
      let D = Math.max(b.H, b.P, b.E);
      // En empate gana el histórico: sin parámetros cargados, «esperado» es una copia del histórico.
      let src = D === b.H ? 'H' : (D === b.P ? 'P' : 'E');
      if (D <= 0 && b.stock <= 0 && !arr.length) return;
      const kgm = kgPorMetro(b);
      const fd = filaDeBobina(b), fk = fd.fk, gk = grupoDe(fk, b.desc), asignada = fd.how === 'manual', porSpec = fd.how === 'spec', excluida = fd.how === 'excluida';
      if (D <= 0 && !arr.length) { res.sinConsumo.push({ code: b.code, desc: b.desc, stock: Math.round(b.stock), kgm, ancho: b.ancho, gsm: b.gsm, fila: fk, grupo: gk, transicion: estadoEf(b) === 'TRANSICION', migraA: S.migra[b.code] || null, asignada, porSpec, excluida, motivo: b.motivoSinFila || null, filaLabel: gk ? filaLabel.get(gk) : '', enc: 0, arr: [], D: 0, H: 0, P: 0, E: 0, lt: b.lt || cfg.lt_default }); return; }
      if (D <= 0) D = 0;
      const lt = b.lt || cfg.lt_default, lte = lt + cfg.colchonDias;
      const r = {
        code: b.code, desc: b.desc, prov: proveedorCorto(prov.get(b.code)), provFull: prov.get(b.code) || '',
        lt, lte, stock: Math.round(b.stock), enc, arr, D, src, H: b.H, P: b.P, E: b.E, kgm,
        ancho: b.ancho, gsm: b.gsm, pe: (b.pe1 || 0) + (b.pe2 || 0), usoP: b.usoP, estado: b.estado,
        fila: fk, grupo: gk, transicion: estadoEf(b) === 'TRANSICION', migraA: S.migra[b.code] || null, asignada, porSpec, excluida, motivo: b.motivoSinFila || null, filaLabel: gk ? filaLabel.get(gk) : '', unidad: 'mts',
      };
      evaluarPlan(r);
      const tot = b.grupos.reduce((a, g) => a + g.peso, 0) || 1;
      r.usos = b.grupos.slice().sort((x, y) => y.peso - x.peso).filter(g => g.peso / tot >= 0.02).slice(0, 5).map(g => ({ l: g.label, p: Math.round(100 * g.peso / tot) }));
      if (kgm === null) res.sinPeso.push(r.code);
      res.rows.push(r);
    });
    res.filas = calcFilas(res, base);
    res.pesoEstimado = res.rows.filter(r => r.kgmEstimado).map(r => r.code);
    res.sinPeso = res.sinPeso.filter(c => !res.pesoEstimado.includes(c));
    autoPedido(res.rows, res.filas);
    return res;
  }

  // Planeación por tipo de vaso (fila fija de cobertura): el requerimiento es la demanda de ese tipo de
  // vaso en kg de papel; las bobinas de una fila son proveedores/variantes de la misma capa, así que su
  // stock, OC y demanda se SUMAN (la fuente más alta se elige sobre el total, no bobina por bobina).
  // Una bobina sin consumo solo cuenta si tiene el mismo ancho que una activa de la fila (equivalente).
  function calcFilas(res, base) {
    const cfg = S.cfg, filas = [];
    const defs = [], usadas = new Set();
    (base.filas || []).forEach(d => {
      const g = FONDO_GRUPOS.find(x => x.filas.includes(d.key));
      if (!g) defs.push({ key: d.key, label: d.label, roles: d.roles, bebida: BEBIDA_FRIA.has(d.key) ? 'fria' : 'caliente' });
      else if (!usadas.has(g.key)) { usadas.add(g.key); defs.push({ key: g.key, label: g.label, roles: ['Fondo'], sub: g.sub, bebida: g.bebida, fungible: true }); }
    });
    defs.forEach(def => {
      const act = res.rows.filter(r => r.grupo === def.key);
      const idle = res.sinConsumo.filter(x => x.grupo === def.key);
      if (!act.length && !idle.length) return;
      const pesoPorAncho = new Map();
      act.concat(idle).forEach(r => { if (r.kgm && r.ancho) pesoPorAncho.set(r.ancho, r.kgm); });
      const kOf = r => r.kgm || (r.ancho && pesoPorAncho.get(r.ancho)) || null;
      const anchosAct = new Set(act.filter(r => r.D > 0).map(r => r.ancho).filter(Boolean));
      const miembros = [], fuera = [];
      act.forEach(r => {
        r.kPool = kOf(r); r.kEst = (!r.kgm && r.kPool) ? r.kPool : null;
        if (r.kEst) { r.kgm = r.kEst; r.kgmEstimado = true; }
        if (!r.kPool) fuera.push({ r, motivo: 'sin ancho/gramaje: no se puede pasar a kg' });
        else if (r.D > 0 || anchosAct.has(r.ancho) || def.fungible) miembros.push(r);
        else fuera.push({ r, motivo: 'sin consumo y de otro ancho' });
      });
      idle.forEach(x => {
        x.kPool = kOf(x); x.kEst = null;
        if (x.kPool && (anchosAct.has(x.ancho) || def.fungible)) miembros.push(x); else fuera.push({ r: x, motivo: 'sin consumo y de otro ancho' });
      });
      if (!miembros.some(m => m.D > 0)) { if (fuera.length || miembros.length) filas.push({ key: def.key, code: def.key, desc: def.label, label: def.label, rolTxt: def.sub || ROL_TXT[def.roles[0]], bebida: def.bebida, fungible: !!def.fungible, sinDemanda: true, miembros, fuera }); return; }
      const f = { key: def.key, code: def.key, desc: def.label, label: def.label, rolTxt: def.sub || ROL_TXT[def.roles[0]], bebida: def.bebida, fungible: !!def.fungible, unidad: 'kg', kgm: 1, miembros, fuera, enc: 0, arr: [] };
      f.trans = miembros.filter(m => m.transicion && m.stock > 0); f.transKg = f.trans.reduce((a, m) => a + m.stock * m.kPool, 0);
      f.stock = Math.round(miembros.reduce((a, m) => a + m.stock * m.kPool, 0));
      miembros.forEach(m => m.arr.forEach(a => f.arr.push({ date: a.date, day: a.day, qty: Math.round(a.qty * m.kPool), oc: a.oc, code: m.code })));
      f.arr.sort((a, b) => a.day - b.day); f.enc = f.arr.reduce((a, x) => a + x.qty, 0);
      f.H = miembros.reduce((a, m) => a + m.H * m.kPool, 0); f.P = miembros.reduce((a, m) => a + m.P * m.kPool, 0); f.E = miembros.reduce((a, m) => a + m.E * m.kPool, 0);
      f.sumaBobinas = { H: f.H, P: f.P, E: f.E };
      // Demanda del tipo de vaso = vasos por mes de cada PT x kg de papel por vaso (relación vaso -> papel).
      // Cada PT cuenta UNA vez, aunque haya usado varios papeles alternos o uno ya descontinuado: de los
      // papeles sale solo el factor de consumo (metros por vaso), no su demanda propia.
      const pv = demandaPorVaso(def.key, base, pesoPorAncho);
      if (pv && (pv.H > 0 || pv.P > 0 || pv.E > 0)) { f.H = pv.H; f.P = pv.P; f.E = pv.E; f.nPT = pv.n; f.demandaPorVaso = true; f.pvv = { H: pv.vH, P: pv.vP, E: pv.vE }; }
      f.D = Math.max(f.H, f.P, f.E);
      f.src = f.D === f.H ? 'H' : (f.D === f.P ? 'P' : 'E');
      if (f.pvv) { f.vasosMes = f.pvv[f.src]; f.kgVaso = f.vasosMes > 0 ? f.D / f.vasosMes : null; }
      // lo que cada miembro aporta a la demanda (para repartir los pedidos): su propia demanda en kg
      const dk = miembros.map(m => (m.D > 0 ? m.D * m.kPool : 0)), dkT = dk.reduce((a, x) => a + x, 0) || 1;
      miembros.forEach((m, i) => { m.share = dk[i] / dkT; m.filaRef = f; m.cobAncho = null; });
      // papeles que migran: su parte de la demanda pasa al papel que los reemplaza (también para el lead time del pedido)
      miembros.forEach(m => { const d = S.migra[m.code] && miembros.find(x => x.code === S.migra[m.code]); if (d && d !== m) { d.share += m.share; m.share = 0; } });
      const grandes = miembros.filter(m => m.share >= 0.2), ltBase = grandes.length ? grandes : miembros;
      f.lt = Math.max(...ltBase.map(m => m.lt || cfg.lt_default)); f.lte = f.lt + cfg.colchonDias;
      f.usoTxt = f.label;
      evaluarPlan(f);
      f.completoKg = Math.max(0, f.D * (f.lte / 30.4 + cfg.papelMetaMeses) - (f.stock + f.enc));
      // equivalentes: mismo ancho = misma capa de papel, de proveedores distintos
      const porAncho = new Map();
      miembros.forEach(m => { const k = m.ancho || m.code; if (!porAncho.has(k)) porAncho.set(k, []); porAncho.get(k).push(m); });
      f.anchos = Array.from(porAncho.entries()).map(([k, L]) => {
        const st = L.reduce((a, m) => a + m.stock * m.kPool, 0), en = L.reduce((a, m) => a + m.arr.reduce((x, y) => x + y.qty, 0) * m.kPool, 0);
        const dgr = L.reduce((a, m) => a + (m.D > 0 ? m.D * m.kPool : 0), 0);
        const dEsc = f.D * dgr / dkT;
        const g = { ancho: L[0].ancho, miembros: L.sort((a, b) => b.share - a.share), stockKg: st, encKg: en, dKg: dEsc, cobM: dEsc > 0 ? (st + en) / dEsc : null, share: dgr / dkT };
        L.forEach(m => { m.cobAncho = g.cobM; });
        return g;
      }).sort((a, b) => b.dKg - a.dKg);
      filas.push(f);
    });
    filas.sort((a, b) => ((a.sinDemanda ? 1 : 0) - (b.sinDemanda ? 1 : 0)) || ((a.quiebreDia === null ? 9999 : a.quiebreDia) - (b.quiebreDia === null ? 9999 : b.quiebreDia)) || ((a.fechaPedidoDia === null ? 9999 : a.fechaPedidoDia) - (b.fechaPedidoDia === null ? 9999 : b.fechaPedidoDia)) || ((b.D || 0) - (a.D || 0)));
    return filas;
  }

  // kg de papel por mes que pide un tipo de vaso: suma, por PT, (vasos/mes) x (kg de papel por vaso).
  // El kg por vaso sale de la bobina con la que ese PT se hace hoy: se prefiere un papel vigente, luego uno
  // en transición y al final uno descontinuado.
  function demandaPorVaso(grupoKey, base, pesoPorAncho) {
    if (!base.ptsVasos) return null;
    const rango = e => (e === 'DESCONTINUADO' || e === 'DUPLICADO') ? 2 : (e === 'TRANSICION' ? 1 : 0);
    const mejor = new Map();
    base.bobinas.forEach(b => {
      if (grupoDe(filaDeBobina(b).fk, b.desc) !== grupoKey || !b.pts) return;
      const k = kgPorMetro(b) || (b.ancho && pesoPorAncho.get(b.ancho)) || null; if (!k) return;
      b.pts.forEach(x => {
        const c = { kgv: x.rv * k, rk: rango(b.estado), w: x.mp * x.rv };
        const cur = mejor.get(x.pt);
        if (!cur || c.rk < cur.rk || (c.rk === cur.rk && c.w > cur.w)) mejor.set(x.pt, c);
      });
    });
    const out = { H: 0, P: 0, E: 0, n: 0, vH: 0, vP: 0, vE: 0 };
    mejor.forEach((c, pt) => {
      const v = base.ptsVasos[pt]; if (!v) return;
      out.H += v.H * c.kgv; out.P += v.P * c.kgv; out.E += v.E * c.kgv; out.n++;
      out.vH += v.H; out.vP += v.P; out.vE += v.E;
    });
    return out;
  }

  // Reparte un pedido de la fila (kg) entre sus anchos según su consumo; dentro de un ancho, el pedido va
  // al papel de mayor consumo (los demás son equivalentes de otros proveedores).
  function asignarFila(f, kg) {
    if (!f || !f.anchos || !(kg > 0)) return [];
    const tot = f.anchos.reduce((a, g) => a + g.dKg, 0); if (!(tot > 0)) return [];
    // los papeles en TRANSICIÓN se consumen, no se reponen: el pedido va a un papel vigente del mismo ancho
    return f.anchos.filter(g => g.dKg > 0).map(g => {
      const vig = g.miembros.filter(m => !m.transicion);
      let L = vig.length ? vig : g.miembros;
      // fondos: se prefiere el papel de la especificación principal del grupo (p. ej. 229.5 GSM en fondo caliente)
      if (f.fungible) { const sp = L.filter(m => FONDO_SPEC[specDe(m.desc)] === f.key); if (sp.length) L = sp; }
      // proveedor preferido para este requerimiento (si algún papel vigente de este ancho es suyo)
      const pref = S.provFila[f.key]; if (pref) { const pp = L.filter(m => m.prov === pref); if (pp.length) L = pp; }
      return { r: L.find(m => m.D > 0 && m.prov) || L.find(m => m.prov) || L.find(m => m.D > 0) || L[0], kg: kg * g.dKg / tot, pct: Math.round(100 * g.dKg / tot), soloTrans: !vig.length };
    });
  }

  // Magna agrupa por ancho y gramaje (no por código): dos códigos con el mismo ancho y gramaje suman juntos.
  function claveAG(r) { return (r.ancho && r.gsm) ? r.ancho + 'x' + r.gsm : r.code; }

  // Cantidad a pedir (toneladas) con los mínimos de proveedor. Se recalcula cada vez porque el
  // usuario puede reasignar proveedor en la pantalla de pedido. Los pedidos nacen de las filas de tipo de
  // vaso (kg de papel) y se reparten entre las bobinas de cada fila; las bobinas sin fila van solas.
  function autoPedido(rows, filas) {
    const cfg = S.cfg; filas = filas || [];
    rows.forEach(r => { r.pedT = null; r.pedMts = null; r.nota = null; r.relleno = false; r.rellenoT = 0; });
    const suma = (r, kg, nota) => {
      const k = r.kPool || r.kgm; if (!k) return;
      r.pedT = (r.pedT || 0) + kg / 1000; r.pedMts = Math.round(r.pedT * 1000 / k);
      r.nota = nota + (r.kEst ? ' · peso estimado como el de su ancho' : '');
    };
    filas.forEach(f => {
      f.ordenada = false;
      if (f.sinDemanda || !(f.pedQty > 0) || !(f.acc === 'ya' || f.acc === 'pronto')) return;
      f.ordenada = true;
      asignarFila(f, f.pedQty).forEach(a => suma(a.r, a.kg, f.label + ' · ' + a.pct + '% del consumo' + (a.soloTrans ? ' · solo hay papel en transición en este ancho: confirma el código vigente' : '')));
    });
    // bobinas sin fila: planeación individual
    rows.filter(r => !r.fila).forEach(r => {
      if (!(r.pedQty > 0 && (r.acc === 'ya' || r.acc === 'pronto'))) return;
      r.pedMts = r.pedQty; if (r.kgm) r.pedT = r.pedQty * r.kgm / 1000;
    });
    const pide = r => r.pedT > 0;
    // relleno: candidatos de filas que todavía no piden, de menor cobertura, con lo que les falta para la meta
    const candidatos = (L, claves) => {
      const out = [];
      filas.filter(f => !f.sinDemanda && !f.ordenada && f.completoKg > 0).sort((a, b) => (a.mesAlLlegar === null ? 99 : a.mesAlLlegar) - (b.mesAlLlegar === null ? 99 : b.mesAlLlegar)).forEach(f => {
        f.miembros.filter(m => m.D > 0 && m.kPool && L.includes(m) && (!claves || claves.has(claveAG(m)))).forEach(m => out.push({ r: m, kg: f.completoKg * m.share, f }));
      });
      rows.filter(r => !r.fila && !pide(r) && r.D > 0 && r.kgm && L.includes(r)).forEach(r => out.push({ r, kg: Math.max(0, r.D * (r.lte / 30.4 + cfg.papelMetaMeses) - (r.stock + r.enc)) * r.kgm, f: null }));
      return out;
    };
    // Magna (USA): mínimo por ancho y gramaje y mínimo por pedido (suma de todos los anchos y gramajes)
    {
      const M = rows.filter(r => provEfectivo(r) === 'Magna');
      const ped = M.filter(pide);
      if (ped.length) {
        const grupos = new Map();
        ped.forEach(r => { const k = claveAG(r); if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(r); });
        grupos.forEach(L => {
          const tot = L.reduce((a, r) => a + r.pedT, 0);
          const g = L.filter(r => r.kPool || r.kgm).reduce((m, r) => !m || r.D > m.D ? r : m, null);
          if (tot < cfg.magnaMinTon && g) { suma(g, (cfg.magnaMinTon - tot) * 1000, 'Mínimo Magna ' + cfg.magnaMinTon + ' t por ancho y gramaje'); }
        });
        let falta = cfg.magnaPedidoTon - ped.reduce((a, r) => a + r.pedT, 0);
        if (falta > 0) {
          const claves = new Set(ped.map(claveAG));
          for (const c of candidatos(M, claves)) {
            if (falta <= 0) break;
            const add = Math.min(c.kg / 1000, falta); if (add <= 0) continue;
            suma(c.r, add * 1000, 'Relleno hasta ' + cfg.magnaPedidoTon + ' t del pedido'); c.r.relleno = true; falta -= add;
          }
          if (falta > 0) {
            const g = ped.filter(r => r.kPool || r.kgm).reduce((m, r) => !m || r.D > m.D ? r : m, null);
            if (g) suma(g, falta * 1000, 'Incluye relleno hasta ' + cfg.magnaPedidoTon + ' t del pedido');
          }
        }
      }
    }
    CHINA.forEach(p => {
      const L = rows.filter(r => provEfectivo(r) === p);
      const ya = L.filter(pide);
      if (!ya.length) return;
      let falta = cfg.chinaMinTon - ya.reduce((a, r) => a + r.pedT, 0);
      if (falta <= 0) return;
      for (const c of candidatos(L, null)) {
        if (falta <= 0) break;
        const add = Math.min(c.kg / 1000, falta); if (add <= 0) continue;
        suma(c.r, add * 1000, 'Relleno hasta ' + cfg.chinaMinTon + ' t del proveedor'); c.r.relleno = true; c.r.rellenoT += add; falta -= add;
      }
      if (falta > 0) {
        const conPeso = ya.filter(r => r.kPool || r.kgm); if (!conPeso.length) return;
        const grande = conPeso.reduce((a, r) => r.D > a.D ? r : a, conPeso[0]);
        suma(grande, falta * 1000, 'Incluye relleno hasta ' + cfg.chinaMinTon + ' t'); grande.rellenoT += falta;
      }
    });
  }

  // --------------------------------------------------------------- producción
  const RE_TAPA = /\bTAPA\b|\bHIPS\b|\bIPS\s+\d+\s*MM/;
  const RE_GENERICO = /SIN\s+IMPRESI|GENERICO|GENÉRICO/;
  const PATRON_B = ['Mensual regular', 'Estacional'];

  function calcProd() {
    const cfg = S.cfg, base = S.base;
    const res = { rows: [], sinPedidos: !S.cargado.pedidos, sinOP: !S.cargado.opAbiertas, descartados: { sinVpu: 0 } };
    if (!base || !S.stockPT.length) return res;
    const params = base.params || {};
    // migraciones confirmadas al 100%: el código anterior ya no se produce
    const migrados = new Set(base.migraciones.filter(m => m.pct >= 0.999).map(m => m.de));
    // patrón heredado por migración (el código nuevo sigue el patrón del anterior)
    const herencia = new Map();
    for (let pasada = 0; pasada < 3; pasada++) {
      base.migraciones.forEach(m => {
        const pa = (params[m.de] && PATRON_B.includes(params[m.de].patron)) ? params[m.de].patron : (herencia.has(m.de) ? herencia.get(m.de).patron : null);
        if (pa && !herencia.has(m.a)) herencia.set(m.a, { patron: pa, de: m.de });
      });
    }
    // pedidos pendientes y producción abierta por código (en vasos)
    const pedPorCodigo = new Map(), opPorCodigo = new Map();
    S.pedidos.forEach((r, i) => {
      const code = String(pick(r, 'ItemCode') || '').trim(); const t = base.pts[code]; if (!code || !t || !t.vpu) return;
      const q = num(pick(r, 'CantidadPendiente', 'OpenQtyInvUom')) || 0; if (q <= 0) return;
      const fe = toDate(pick(r, 'FechaEntrega', 'ShipDate', 'DocDueDate')) || HOY;
      const key = code + '|' + (pick(r, 'PedidoNumero', 'DocNum') || i) + '|' + iso(fe);
      if (!pedPorCodigo.has(code)) pedPorCodigo.set(code, []);
      pedPorCodigo.get(code).push({ key, pedido: pick(r, 'PedidoNumero', 'DocNum'), cli: pick(r, 'NombreCliente', 'CardName') || '', fecha: fe, dia: diasDesde(fe), qty: q * t.vpu });
    });
    S.opAbiertas.forEach(r => {
      const code = String(pick(r, 'ItemCode') || '').trim(); const t = base.pts[code]; if (!code || !t || !t.vpu) return;
      const pend = num(pick(r, 'Pendiente'));
      const q = pend !== null ? pend : Math.max(0, (num(pick(r, 'CantidadOT')) || 0) - (num(pick(r, 'CantidadEntregada')) || 0));
      if (q <= 0) return;
      const fe = toDate(pick(r, 'FechaEntrega', 'LIEFERDATUM', 'FechaOrden')) || HOY;
      if (!opPorCodigo.has(code)) opPorCodigo.set(code, []);
      opPorCodigo.get(code).push({ ot: pick(r, 'OrdenNumero', 'BELNR_ID'), fecha: fe, dia: diasDesde(fe), qty: q * t.vpu });
    });

    S.stockPT.forEach(sr => {
      const code = String(pick(sr, 'ItemCode') || '').trim(); if (!code) return;
      const desc = String(pick(sr, 'Descripcion') || '');
      const udm = String(pick(sr, 'UnidadInventario') || '');
      const p = params[code] || {};
      const estado = p.estado || 'Activo';
      if (estado === 'Descontinuado' || estado === 'Duplicado') return;
      if (RE_TAPA.test(desc.toUpperCase())) return;
      if (migrados.has(code)) return;
      if (!/^CAJA/i.test(udm)) return;
      const t = base.pts[code]; if (!t || !t.vpu) { res.descartados.sinVpu++; return; }
      // demanda: la mayor de las fuentes; un esperado de 0 en un código Activo no lo anula
      const cand = { H: t.H, P: t.P }; if (t.E > 0) cand.E = t.E;
      let src = Object.keys(cand).reduce((a, k) => cand[k] > cand[a] ? k : a, 'H'); let D = cand[src];
      let patron = p.patron || null; let heredado = null;
      if (!patron && herencia.has(code)) { patron = herencia.get(code).patron; heredado = herencia.get(code).de; }
      if (patron === 'Estacional') { src = 'P'; D = t.P; }
      const stock = (num(pick(sr, 'StockActual')) || 0) * t.vpu;
      if (D <= 0 && stock <= 0) return;
      const grupo = PATRON_B.includes(patron) ? 'B' : 'A';
      let gen = RE_GENERICO.test(desc.toUpperCase());
      if (p.generico) gen = p.generico.startsWith('s');
      const peds = (pedPorCodigo.get(code) || []).filter(x => !S.excluidos[x.key]).sort((a, b) => a.dia - b.dia);
      const pedsTodos = (pedPorCodigo.get(code) || []).sort((a, b) => a.dia - b.dia);
      const ops = (opPorCodigo.get(code) || []);
      const deuda = peds.filter(x => x.dia < 0).reduce((a, x) => a + x.qty, 0);
      const prox = peds.filter(x => x.dia >= 0 && x.dia <= cfg.ventanaProxDias).reduce((a, x) => a + x.qty, 0);
      const p3 = peds.filter(x => x.dia >= 0 && x.dia <= 90).reduce((a, x) => a + x.qty, 0);
      const wip = ops.reduce((a, x) => a + x.qty, 0);
      const corrida = (p.corridaMin !== null && p.corridaMin !== undefined) ? p.corridaMin : cfg.corridaMin;
      const rec = {
        code, desc, grupo, patron: patron || 'Sin patrón', heredado, gen, D, src, H: t.H, P: t.P, E: t.E, vpu: t.vpu, stock, deuda, prox, p3, wip,
        peds: pedsTodos, ops, corrida, udm, estadoVida: estado, qty: 0, excedente: 0, fl: null, est: 'ok', cobMes: null,
      };
      if (grupo === 'B') {
        const D3 = Math.max(D * 3, p3), Dm = D3 / 3, piso = gen ? cfg.genericoMin : 0;
        const mn = Math.max(cfg.ptMinMeses * Dm, piso), mt = Math.max(cfg.ptMetaMeses * Dm, piso);
        const pos = stock - deuda + wip;
        Object.assign(rec, { Dm, min: mn, meta: mt, pos, cobMes: Dm > 0 ? pos / Dm : null });
        if (pos < mn) {
          rec.qty = cajaRedondeo(Math.max(mt - pos, corrida), t.vpu);
          if (deuda > 0 && stock < deuda) { const vencida = peds.filter(x => x.dia < 0); rec.fl = Math.min(...vencida.map(x => x.dia)); rec.est = 'vencido'; }
          else { rec.fl = 0; rec.est = 'ya'; }
        } else {
          const dias = Dm > 0 ? (pos - mn) / (Dm / 30.4) : 9999;
          rec.fl = Math.floor(dias); rec.est = dias <= 30 ? 'pronto' : 'ok';
          if (rec.est === 'pronto') rec.qty = cajaRedondeo(Math.max(mt - pos, corrida), t.vpu);
        }
      } else {
        const exig = deuda + prox, need = Math.max(0, exig - stock - wip);
        Object.assign(rec, { exig, need });
        if (need > 0) {
          const q0 = cajaRedondeo(need, t.vpu), q1 = cajaRedondeo(Math.max(need, corrida), t.vpu);
          rec.qty = cfg.corridaEnA ? q1 : q0; rec.excedente = q1 - q0;
          let disp = stock + wip, fl = null;
          for (const b of peds) { if (b.dia > cfg.ventanaProxDias) break; disp -= b.qty; if (disp < 0) { fl = b.dia; break; } }
          rec.fl = fl === null ? 0 : fl; rec.est = rec.fl < 0 ? 'vencido' : 'ya';
        }
      }
      res.rows.push(rec);
    });
    const ord = { vencido: 0, ya: 1, pronto: 2, ok: 3 };
    res.rows.sort((a, b) => (ord[a.est] - ord[b.est]) || ((a.fl === null ? 9999 : a.fl) - (b.fl === null ? 9999 : b.fl)) || (b.D - a.D));
    return res;
  }

  function recalcular() {
    HOY = hoyFecha();
    try { S.base = (typeof MPStockViz !== 'undefined' && MPStockViz.getPlanBase) ? MPStockViz.getPlanBase() : null; } catch (e) { console.error(e); S.base = null; }
    S.papel = calcPapel();
    S.prod = calcProd();
    render();
  }

  // ================================================================= vistas
  const SRC_TIP = { H: 'H = histórico real de BEAS (12 meses, con migraciones)', P: 'P = pronóstico 2027', E: 'E = esperado (tabla de parámetros)' };
  const srcTag = s => `<span class="pl-src ${s}" title="${esc(SRC_TIP[s] || '')}">${s}</span>`;
  const chip = (kind, label) => `<span class="pl-chip ${kind}">${esc(label)}</span>`;
  const ACC_LABEL = { ya: 'Pedir ya', pronto: 'Pedir pronto', ok: 'OK', revisar: 'Revisar' };
  const vacio = msg => `<div class="pl-vacio">${msg}</div>`;
  function head(titulo, sub, pills) {
    return `<div class="pl-head"><div><h2 class="pl-h2">${titulo}</h2><div class="pl-sub">${sub}</div></div><div class="pl-pills">${pills || ''}</div></div>`;
  }
  const trChip = r => r && r.migraA ? ` <span class="pl-chip trans" title="Se deja de comprar: las compras pasan a ${esc(r.migraA)}. Su stock y sus OC cuentan igual.">Migra → ${esc(r.migraA)}</span>` : (r && r.transicion ? ' <span class="pl-chip trans" title="Papel en transición: se consume y no se repone">Transición</span>' : '');
  const pill = (t, fuerte) => `<span class="pl-pill${fuerte ? ' strong' : ''}">${t}</span>`;
  const usoTxt = r => r.filaLabel ? r.filaLabel : r.usos && r.usos.length ? (r.usos[0].l + (r.usos.length > 1 ? ' +' + (r.usos.length - 1) + ' más' : '')) : (r.usoP || '—');
  const tonTxt = (r, mts) => r.kgm ? fmt1(mts * r.kgm / 1000) + ' t' : '— t';

  // ------------------------------------------------------------ PAPEL
  const tK = kg => fmt1(kg / 1000) + ' t';
  function filtrarFilas(L) {
    const q = norm(S.ui.papelBusca); if (!q) return L;
    return L.filter(f => norm(f.label + ' ' + f.rolTxt + ' ' + f.miembros.map(m => m.code + ' ' + m.desc + ' ' + (m.prov || '')).join(' ')).includes(q));
  }
  function vistaPapel() {
    const P = S.papel;
    if (!P || (!P.filas.length && !P.rows.length)) return vacio('No hay datos de papel. Actualiza la página; si sigue igual, avisa a IT.');
    const F = P.filas.filter(f => !f.sinDemanda);
    const otras = P.rows.filter(r => !r.fila);
    const cuenta = k => F.filter(f => f.acc === k).length;
    const tab = S.ui.papelTab === 'sinc' ? 'otras' : S.ui.papelTab;
    let cuerpo = '';
    if (tab === 'otras') {
      const sinC = P.sinConsumo.slice().sort((a, b) => b.stock - a.stock);
      const filaDe = x => { const f = x.grupo && P.filas.find(g => g.key === x.grupo); if (!f) return x.grupo ? '—' : (x.excluida ? 'No cuenta' : 'Sin fila asignada'); return f.miembros.includes(x) ? 'Cuenta en ' + esc(f.label) : 'Fuera de ' + esc(f.label) + ' (otro ancho)'; };
      cuerpo = (otras.length ? `<h3 class="pl-h3">Bobinas con consumo que no están en ninguna fila de tipo de vaso (se planean solas)</h3><table class="pl-t"><thead><tr><th style="width:19%">Bobina</th><th style="width:10%">Uso</th><th class="num" style="width:8%">Stock (MTS)</th><th style="width:9%">En camino</th><th style="width:8%">Cobertura</th><th style="width:13%">Se acaba</th><th class="num" style="width:9%">Demanda / mes</th><th style="width:8%">Pedir antes de</th><th class="num" style="width:7%">Pedir</th><th style="width:9%">Estado</th></tr></thead><tbody>${filtrarCodigos(otras).map(filaCodigo).join('')}</tbody></table>` : '') +
        `<h3 class="pl-h3">Bobinas con stock y sin consumo ni OC abierta <span class="pl-n">${sinC.length}</span> <span class="pl-mini">${fmt1(sinC.reduce((a, x) => a + (x.kgm ? x.stock * x.kgm / 1000 : 0), 0))} t con peso conocido</span></h3><table class="pl-t"><thead><tr><th style="width:13%">Código</th><th style="width:33%">Descripción</th><th class="num" style="width:9%">Stock (MTS)</th><th class="num" style="width:8%">Toneladas</th><th style="width:20%">En el cálculo</th><th style="width:17%">Asignar a tipo de vaso</th></tr></thead><tbody>` +
        sinC.map(x => { const sinFila = !x.grupo; const opc = sinFila || x.asignada || x.porSpec ? `<select class="pl-sel" data-act="asigna" data-v="${esc(x.code)}"><option value="">${x.asignada ? 'Quitar asignación' : (x.porSpec ? 'Por especificación' : (x.excluida ? 'Volver a automático' : 'Sin asignar'))}</option>${x.excluida ? '' : '<option value="-">No contar</option>'}${opcionesFila().map(o => `<option value="${esc(o.key)}"${S.asigna[x.code] === o.key ? ' selected' : ''}>${esc(o.label)}</option>`).join('')}</select>` : '<span class="pl-mini">tiene tipo de vaso</span>';
          return `<tr><td><b>${esc(x.code)}</b>${trChip(x)}</td><td>${esc(x.desc)}</td><td class="num">${fmt(x.stock)}</td><td class="num">${x.kgm ? fmt1(x.stock * x.kgm / 1000) : '—'}</td><td class="pl-mini">${filaDe(x)}${sinFila && x.motivo ? '<div>' + esc(x.motivo) + '</div>' : ''}${x.asignada ? '<div>asignada por ti</div>' : ''}${x.porSpec ? '<div>cuenta como fondo por su especificación (se slitea al ancho que haga falta)</div>' : ''}${x.excluida ? '<div>marcada por ti como «no contar»</div>' : ''}${!x.kgm ? '<div>sin ancho/gramaje: no se pasa a kg</div>' : ''}</td><td>${opc}</td></tr>`; }).join('') + `</tbody></table>`;
    } else {
      const rows = filtrarFilas(F.filter(f => tab === 'ok' ? (f.acc === 'ok' || f.acc === 'revisar') : f.acc === tab));
      const thead = `<thead><tr><th style="width:21%">Tipo de vaso</th><th class="num" style="width:10%">Demanda / mes</th><th class="num" style="width:8%">Stock</th><th style="width:10%">En camino</th><th style="width:9%">Cobertura</th><th style="width:13%">Se acaba</th><th style="width:9%">Pedir antes de</th><th class="num" style="width:11%">Pedir</th><th style="width:9%">Estado</th></tr></thead>`;
      const seccion = (titulo, nota, L) => L.length ? `<h3 class="pl-h3">${titulo} <span class="pl-n">${L.length}</span> <span class="pl-mini">${nota}</span></h3><table class="pl-t">${thead}<tbody>${L.map(filaFila).join('')}</tbody></table>` : '';
      cuerpo = seccion('Bebida caliente', 'vasos SW/DW y sus fondos', rows.filter(f => f.bebida !== 'fria')) + seccion('Bebida fría', 'vasos CC y sus fondos', rows.filter(f => f.bebida === 'fria')) ||
        `<table class="pl-t">${thead}<tbody><tr><td colspan="9" class="pl-vacio-td">Sin tipos de vaso en esta categoría.</td></tr></tbody></table>`;
    }
    const riesgo = F.filter(f => f.riesgo && (f.acc === 'ya' || f.acc === 'pronto')).length;
    const tabs = [['ya', 'Pedir ya', cuenta('ya')], ['pronto', 'Pedir pronto', cuenta('pronto')], ['ok', 'OK', cuenta('ok') + cuenta('revisar')], ['otras', 'Otras bobinas', otras.length + P.sinConsumo.length]]
      .map(([k, l, n]) => `<button class="pl-tab${tab === k ? ' on' : ''}" data-act="papelTab" data-v="${k}">${l}<span class="pl-n">${n}</span></button>`).join('');
    const nPap = F.reduce((a, f) => a + f.miembros.length, 0);
    return head('Papel: qué pedir y cuándo', `Datos al ${fd(HOY, true)} · se planea por tipo de vaso y capa de papel: ${F.length} requerimientos con ${nPap} bobinas equivalentes sumadas · lead time SAP + ${S.cfg.colchonDias} días`,
      pill('Demanda: la mayor de ' + srcTag('P') + ' pronóstico ' + srcTag('H') + ' histórico ' + srcTag('E') + ' esperado, sobre el total del tipo de vaso') + pill('Piso ' + S.cfg.papelMinMeses + ' meses · meta ' + S.cfg.papelMetaMeses + ' meses al llegar', true)) +
      `<div class="pl-bar"><div class="pl-tabs2">${tabs}</div>${riesgo ? `<span class="pl-aviso"><i class="pl-sq"></i>${riesgo} tipos de vaso se quedarían sin papel antes de que llegue un pedido nuevo</span>` : ''}<input class="pl-busca" data-act="papelBusca" placeholder="Buscar tipo de vaso, bobina o proveedor…" value="${esc(S.ui.papelBusca)}"></div>
      <div class="pl-card">${cuerpo}</div>
      <div class="pl-foot"><span>${tab === 'otras' ? 'Las bobinas sin consumo solo cuentan en un tipo de vaso si son del mismo ancho que una bobina con consumo (equivalentes de otro proveedor).' : 'Ordenados por la fecha en que se queda sin papel. Toca una fila para ver la curva, las fechas de pedido y los papeles equivalentes.'}</span><button class="pl-btn" data-act="goTab" data-v="pedido">Armar pedido por proveedor →</button></div>`;
  }
  function filtrarCodigos(L) {
    const q = norm(S.ui.papelBusca);
    return L.filter(r => !q || norm(r.code + ' ' + r.desc + ' ' + (r.prov || '') + ' ' + usoTxt(r)).includes(q)).sort((a, b) => ((a.quiebreDia === null ? 9999 : a.quiebreDia) - (b.quiebreDia === null ? 9999 : b.quiebreDia)) || (b.D - a.D));
  }
  function filaFila(f) {
    const abierto = S.ui.papelAbre === f.key;
    const primera = f.arr.length ? f.arr[0] : null;
    const quiebre = f.quiebreDia === null ? '> 2 años' : fdn(f.quiebreDia);
    const pedirAntes = f.fechaPedidoDia === null ? '—' : (f.fechaPedidoDia <= 0 ? 'hoy' : fdn(f.fechaPedidoDia));
    const kind = f.acc === 'revisar' ? 'rev' : f.acc;
    const reparto = f.pedQty > 0 && f.ordenada ? asignarFila(f, f.pedQty).reduce((m, a) => { const pv = provEfectivo(a.r); m[pv] = (m[pv] || 0) + a.kg; return m; }, {}) : {};
    const repTxt = Object.keys(reparto).map(k => k + ' ' + fmt1(reparto[k] / 1000)).join(' · ');
    return `<tr class="pl-row${abierto ? ' open' : ''}" data-act="papelAbre" data-v="${esc(f.key)}">
<td><div class="pl-cod">${esc(f.label)}</div><div class="pl-desc">${esc(f.rolTxt)} · ${f.miembros.length} bobina${f.miembros.length === 1 ? '' : 's'}${f.trans && f.trans.length ? ` <span class="pl-chip trans">${tK(f.transKg)} en transición</span>` : ''}${f.anchos.length < f.miembros.length ? ' (' + f.anchos.length + ' ancho' + (f.anchos.length === 1 ? '' : 's') + ')' : ''}</div></td>
<td class="num">${tK(f.D)} ${srcTag(f.src)}</td>
<td class="num">${tK(f.stock)}</td>
<td>${f.enc ? tK(f.enc) + `<div class="pl-mini">llega ${fdn(primera.day)}</div>` : '—'}</td>
<td>${f.cobMes === null ? '—' : fmt1(f.cobMes) + ' m'}<div class="pl-mini">con camino ${fmt1(f.cobConEnc)}</div></td>
<td><b>${quiebre}</b>${f.riesgo ? `<div><span class="pl-chip riesgo">Faltante antes de llegar</span></div>` : ''}</td>
<td>${pedirAntes}</td>
<td class="num"><b>${f.pedQty > 0 ? tK(f.pedQty) : '—'}</b><div class="pl-mini">${esc(repTxt)}</div></td>
<td>${chip(kind, ACC_LABEL[f.acc])}</td></tr>${abierto ? `<tr class="pl-detail-row"><td colspan="9">${detalleFila(f)}</td></tr>` : ''}`;
  }
  function detalleFila(f) {
    const ords = f.ords.map((p, i) => `<li><b>${p.day <= 0 ? 'Pedir hoy' : 'Pedir el ' + fdn(p.day, true)}</b> · llega ~${fdn(p.llega, true)} · ${tK(p.qty)}</li>`).join('') || '<li>Sin pedidos necesarios en los próximos 14 meses.</li>';
    const fuente = (k, v) => `<tr class="${f.src === k ? 'gana' : ''}"><td>${srcTag(k)}</td><td>${{ H: 'Histórico real (12 m, con migraciones)', P: 'Pronóstico 2027', E: 'Esperado (parámetros)' }[k]}</td><td class="num">${tK(v)}</td></tr>`;
    const piso = S.cfg.papelMinMeses;
    const filasP = f.anchos.map(g => {
      const corto = !f.fungible && g.cobM !== null && g.cobM < piso;
      const cab = `<tr class="pl-grp-h"><td colspan="6"><b>${g.ancho ? g.ancho + ' mm' : 'Ancho sin dato'}</b> · ${g.miembros.length > 1 ? g.miembros.length + ' papeles equivalentes de distintos proveedores' : '1 papel'} · ${Math.round(100 * g.share)}% del consumo del tipo de vaso · cubre ${g.cobM === null ? '—' : fmt1(g.cobM) + ' m'}${corto ? ' <span class="pl-chip riesgo">Este ancho queda corto</span>' : ''}</td></tr>`;
      return cab + g.miembros.map(m => `<tr><td><b>${esc(m.code)}</b> ${m.prov ? `<span class="pl-prov">${esc(m.prov)}</span>` : ''}${trChip(m)}<div class="pl-desc">${esc(m.desc)}</div></td><td>${m.gsm ? m.gsm + ' g' : '—'}${m.kgmEstimado ? '<div class="pl-mini">peso estimado</div>' : ''}</td><td class="num">${tK(m.stock * m.kPool)}</td><td class="num">${m.arr.length ? tK(m.arr.reduce((a, x) => a + x.qty, 0) * m.kPool) : '—'}</td><td class="num">${m.D > 0 ? Math.round(100 * m.share) + '%' : '—'}</td><td class="num">${m.pedT > 0 ? '<b>' + fmt1(m.pedT) + ' t</b>' : '—'}</td></tr>`).join('');
    }).join('');
    const fuera = f.fuera.length ? `<div class="pl-mini" style="margin-top:8px">No cuentan en este tipo de vaso: ${f.fuera.map(x => `${esc(x.r.code)} (${x.r.ancho || '—'} mm${x.r.stock ? ', ' + fmt1(x.r.stock * (x.r.kgm || 0) / 1000) + ' t' : ''}; ${esc(x.motivo)})`).join(' · ')}.</div>` : '';
    return `<div class="pl-det"><div class="pl-det-chart">${graficaPapel(f)}
<div class="pl-leg"><span><i class="pl-k sin"></i>Stock sin pedidos nuevos</span><span><i class="pl-k con"></i>Stock siguiendo los pedidos recomendados</span><span><i class="pl-k ord"></i>Fecha de pedido</span><span><i class="pl-k arr"></i>Llegada del pedido</span><span><i class="pl-k oc"></i>OC abierta</span><span><i class="pl-k q"></i>Se acaba</span></div>
<h4 style="margin-top:14px">Papeles equivalentes que suman en este requerimiento</h4>${f.fungible ? '<div class="pl-mini" style="margin:-2px 0 6px">Los fondos se cortan (sliteado) a anchos menores: todos los anchos de la misma especificación suman en un solo requerimiento.</div>' : ''}
<table class="pl-t pl-t-s"><thead><tr><th style="width:46%">Papel</th><th style="width:9%">Gramaje</th><th class="num" style="width:11%">Stock</th><th class="num" style="width:12%">En camino</th><th class="num" style="width:10%">Consumo</th><th class="num" style="width:12%">Pedido sugerido</th></tr></thead><tbody>${filasP}</tbody></table>${fuera}</div>
<div class="pl-det-side">
<h4>Fechas para hacer pedidos</h4><ol class="pl-ol">${ords}</ol>
<div class="pl-mini" style="margin-bottom:6px">Pedir a: <select class="pl-sel" data-act="filaProv" data-v="${esc(f.key)}"><option value="">Automático</option>${['Wuzhou', 'Nanning', 'Kingdom', 'Magna'].map(pv => `<option${S.provFila[f.key] === pv ? ' selected' : ''}>${pv}</option>`).join('')}</select></div>
<div class="pl-mini">Un pedido hecho hoy llega ~${fdn(f.lte, true)} (${f.lt} días de SAP + ${S.cfg.colchonDias} de colchón). El primer pedido sube el papel a ${S.cfg.papelMetaMeses} meses al llegar; los siguientes, al menos ${S.cfg.papelCicloMeses} meses de consumo. Se reparte entre los anchos según su consumo.</div>
<h4>Demanda de papel por mes</h4><table class="pl-mt">${fuente('P', f.P)}${fuente('H', f.H)}${fuente('E', f.E)}</table>
<div class="pl-mini">${f.demandaPorVaso ? 'Vasos por mes de ' + f.nPT + ' PT x kg de papel por vaso (relación vaso → papel); cada PT cuenta una sola vez aunque haya usado varios papeles.' : 'Suma de las bobinas del tipo de vaso.'} La fuente más alta se elige sobre el total.</div>
${f.arr.length ? `<h4>OC abiertas</h4><div>${f.arr.map(a => `${fd(a.date, true)}: ${tK(a.qty)} <span class="pl-mini">${esc(a.code)}${a.oc ? ' · OC ' + esc(a.oc) : ''}</span>`).join('<br>')}</div>` : ''}
</div></div>`;
  }

  function filaCodigo(r) {
    const abierto = S.ui.papelAbre === r.code;
    const primeraLleg = r.arr.length ? r.arr[0] : null;
    const quiebre = r.quiebreDia === null ? '> 2 años' : fdn(r.quiebreDia);
    const pedirAntes = r.fechaPedidoDia === null ? '—' : (r.fechaPedidoDia <= 0 ? 'hoy' : fdn(r.fechaPedidoDia));
    const pedir = r.pedT ? fmt1(r.pedT) + ' t' : (r.pedMts ? fmt(r.pedMts) : '—');
    const kind = r.acc === 'revisar' ? 'rev' : r.acc;
    return `<tr class="pl-row${abierto ? ' open' : ''}" data-act="papelAbre" data-v="${esc(r.code)}">
<td><div class="pl-cod">${esc(r.code)}${r.prov ? ` <span class="pl-prov">${esc(r.prov)}</span>` : ''}${trChip(r)}</div><div class="pl-desc">${esc(r.desc)}</div></td>
<td>${esc(usoTxt(r))}</td>
<td class="num">${fmt(r.stock)}<div class="pl-mini">${r.kgm ? fmt1(r.stock * r.kgm / 1000) + ' t' : '— t'}</div></td>
<td>${r.enc ? fmt(r.enc) + `<div class="pl-mini">llega ${fdn(primeraLleg.day)}</div>` : '—'}</td>
<td>${r.cobMes === null ? '—' : fmt1(r.cobMes) + ' m'}<div class="pl-mini">con camino ${fmt1(r.cobConEnc)}</div></td>
<td><b>${quiebre}</b>${r.riesgo ? `<div><span class="pl-chip riesgo">Faltante antes de llegar</span></div>` : ''}</td>
<td class="num">${fmt(r.D)} ${srcTag(r.src)}</td>
<td>${pedirAntes}</td>
<td class="num"><b>${pedir}</b><div class="pl-mini">${!r.pedT && r.pedMts ? 'MTS · ' : ''}${esc(provEfectivo(r))}</div></td>
<td>${chip(kind, ACC_LABEL[r.acc])}</td></tr>${abierto ? `<tr class="pl-detail-row"><td colspan="10">${detalleCodigo(r)}</td></tr>` : ''}`;
  }

  function graficaPapel(r) {
    const cfg = S.cfg, W = 820, H = 236, L = 14, Rm = 14, Tp = 18, Bt = 30, T = 426, pw = W - L - Rm, ph = H - Tp - Bt;
    const sin = [], con = [];
    const uq = (q) => r.unidad === 'kg' ? fmt1(q / 1000) + ' t' : fmt(q) + ' MTS';
    for (let t = 0; t <= T; t += 3) { sin.push([t, proyectar(r, t)]); con.push([t, proyectar(r, t, r.ords)]); }
    const minD = cfg.papelMinMeses * r.D, metaD = cfg.papelMetaMeses * r.D;
    const vmax = Math.max(...con.map(p => p[1]), ...sin.map(p => p[1]), metaD * 1.15, 1) * 1.05, vmin = -0.1 * vmax;
    const X = t => L + t / T * pw, Y = v => Tp + (vmax - Math.max(v, vmin)) / (vmax - vmin) * ph, z = Y(0);
    const pts = a => a.map(p => X(p[0]).toFixed(1) + ',' + Y(p[1]).toFixed(1)).join(' ');
    let o = `<svg class="pl-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Stock proyectado de ${esc(r.code)} a 14 meses con y sin pedidos recomendados">`;
    o += `<rect x="${L}" y="${z.toFixed(1)}" width="${pw}" height="${Math.max(0, Y(vmin) - z).toFixed(1)}" class="pl-neg"/>`;
    o += `<polygon points="${X(0).toFixed(1)},${z.toFixed(1)} ${pts(sin)} ${X(T).toFixed(1)},${z.toFixed(1)}" class="pl-area"/>`;
    o += `<line x1="${L}" x2="${W - Rm}" y1="${z.toFixed(1)}" y2="${z.toFixed(1)}" class="pl-zero"/>`;
    [[minD, 'Piso ' + cfg.papelMinMeses + ' m', 'pl-gmin'], [metaD, 'Meta ' + cfg.papelMetaMeses + ' m', 'pl-gmeta']].forEach(([v, lab, cl]) => {
      if (v > 0 && v < vmax) o += `<line x1="${L}" x2="${W - Rm}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" class="${cl}"/><text x="${W - Rm - 2}" y="${(Y(v) - 3).toFixed(1)}" text-anchor="end" class="pl-gtxt">${lab}</text>`;
    });
    o += `<polyline points="${pts(sin)}" class="pl-sin"/><polyline points="${pts(con)}" class="pl-con"/>`;
    r.arr.forEach(a => { const d = Math.max(0, a.day); if (d <= T) o += `<polygon points="${X(d) - 5},${z + 10} ${X(d) + 5},${z + 10} ${X(d)},${z + 2}" class="pl-oc"><title>OC ${esc(a.oc || '')}: llega ${fd(a.date)}, ${uq(a.qty)}${a.code ? ' · ' + esc(a.code) : ''}</title></polygon>`; });
    r.ords.forEach((p, i) => {
      if (p.day > T) return;
      const x1 = X(p.day), x2 = X(Math.min(p.llega, T)), yb = z - 7;
      o += `<line x1="${x1.toFixed(1)}" x2="${x2.toFixed(1)}" y1="${yb}" y2="${yb}" class="pl-lt"/>`;
      o += `<rect x="${(x1 - 4.5).toFixed(1)}" y="${yb - 4.5}" width="9" height="9" transform="rotate(45 ${x1.toFixed(1)} ${yb})" class="pl-ord"><title>Pedir ${fdn(p.day)}</title></rect>`;
      if (p.llega <= T) o += `<polygon points="${x2 - 5},${z - 1} ${x2 + 5},${z - 1} ${x2},${z - 10}" class="pl-arr"><title>Llega ~${fdn(p.llega)}</title></polygon>`;
      o += `<text x="${Math.min(x1, W - 56).toFixed(1)}" y="${Tp - 4 + (i % 2) * 11}" class="pl-otxt">${p.day <= 0 ? 'Pedir hoy' : 'Pedir ' + fdn(p.day)}</text>`;
    });
    if (r.quiebreDia !== null && r.quiebreDia <= T) o += `<circle cx="${X(r.quiebreDia).toFixed(1)}" cy="${z.toFixed(1)}" r="5" class="pl-q"><title>Se acaba ${fdn(r.quiebreDia)} sin pedidos nuevos</title></circle>`;
    for (let k = 0; k <= 14; k++) {
      const d = utc(HOY.getUTCFullYear(), HOY.getUTCMonth() + k, 1); const t = Math.max(0, diasDesde(d)); if (t > T) break; if (k > 0 && t < 22) continue;
      o += `<text x="${X(t).toFixed(1)}" y="${H - 6}" text-anchor="${k === 0 ? 'start' : 'middle'}" class="pl-ax">${k === 0 ? 'hoy' : MES[d.getUTCMonth()] + (d.getUTCMonth() === 0 ? ' ' + String(d.getUTCFullYear()).slice(2) : '')}</text>`;
    }
    return o + '</svg>';
  }

  function detalleCodigo(r) {
    const ords = r.ords.map((p, i) => {
      const mts = i === 0 && r.pedMts ? r.pedMts : p.qty;
      return `<li><b>${p.day <= 0 ? 'Pedir hoy' : 'Pedir el ' + fdn(p.day, true)}</b> · llega ~${fdn(p.llega, true)} · ${r.kgm ? fmt1(mts * r.kgm / 1000) + ' t · ' : ''}${fmt(mts)} MTS${i === 0 && r.nota ? `<div class="pl-mini">${esc(r.nota)}</div>` : ''}</li>`;
    }).join('') || '<li>Sin pedidos necesarios en los próximos 14 meses.</li>';
    const fuente = (k, v) => `<tr class="${r.src === k ? 'gana' : ''}"><td>${srcTag(k)}</td><td>${{ H: 'Histórico real (12 m, con migraciones)', P: 'Pronóstico 2027', E: 'Esperado (parámetros)' }[k]}</td><td class="num">${fmt(v)}</td></tr>`;
    return `<div class="pl-det"><div class="pl-det-chart">${graficaPapel(r)}
<div class="pl-leg"><span><i class="pl-k sin"></i>Stock sin pedidos nuevos</span><span><i class="pl-k con"></i>Stock siguiendo los pedidos recomendados</span><span><i class="pl-k ord"></i>Fecha de pedido</span><span><i class="pl-k arr"></i>Llegada del pedido</span><span><i class="pl-k oc"></i>OC abierta</span><span><i class="pl-k q"></i>Se acaba</span></div></div>
<div class="pl-det-side">
<h4>Fechas para hacer pedidos</h4><ol class="pl-ol">${ords}</ol>
<div class="pl-mini">Un pedido hecho hoy llega ~${fdn(r.lte, true)} (${r.lt} días de SAP + ${S.cfg.colchonDias} de colchón). El primer pedido sube el papel a ${S.cfg.papelMetaMeses} meses al llegar; los siguientes, al menos ${S.cfg.papelCicloMeses} meses de consumo.</div>
<h4>Demanda mensual (MTS)</h4><table class="pl-mt">${fuente('P', r.P)}${fuente('H', r.H)}${fuente('E', r.E)}</table>
<h4>Se usa en</h4><div>${r.usos.map(u => `${esc(u.l)} <span class="pl-mini">${u.p}%</span>`).join(' · ') || '—'}</div>
<h4>Proveedor y peso</h4><div>${esc(r.provFull || 'Sin historial de OC')}${r.kgm ? ` · ${r.ancho} mm · ${r.gsm} g + ${fmt1(r.pe)} PE · ${(r.kgm * 1000).toFixed(0)} g/m` : ' · <b>sin ancho/gramaje en la descripción: toneladas no calculables</b>'}</div>
${r.arr.length ? `<h4>OC abiertas</h4><div>${r.arr.map(a => `${fd(a.date, true)}: ${fmt(a.qty)} MTS${a.oc ? ' <span class="pl-mini">OC ' + esc(a.oc) + '</span>' : ''}`).join('<br>')}</div>` : ''}
</div></div>`;
  }

  // ------------------------------------------------------------ PEDIDO
  function lineasPedido() {
    const P = S.papel; if (!P) return [];
    autoPedido(P.rows, P.filas);
    const cfg = S.cfg, out = [];
    P.rows.forEach(r => {
      const inc = S.ped.incl[r.code];
      const sugerido = r.pedT > 0 || (!r.kgm && r.pedMts > 0);
      if (!(inc === true || (inc !== false && sugerido))) return;
      let t = r.pedT, mts = r.pedMts, nota = r.nota;
      if (t === null && mts === null) {   // agregada a mano sin sugerencia: reponer a la meta
        const fr = r.filaRef, k = r.kgm || r.kPool;
        const completo = (fr && k) ? fr.completoKg * r.share / k : Math.max(0, r.D * (r.lte / 30.4 + cfg.papelMetaMeses) - (r.stock + r.enc));
        mts = Math.round(Math.max(completo, r.D * cfg.papelCicloMeses)); t = r.kgm ? mts * r.kgm / 1000 : null; nota = 'Agregada a mano';
      }
      const man = S.ped.manual[r.code];
      if (man !== undefined && man !== null) { if (r.kgm) { t = man; mts = Math.round(man * 1000 / r.kgm); } else { mts = man; t = null; } nota = (nota ? nota + ' · ' : '') + 'cantidad editada'; }
      const sw = S.ped.swap[r.code]; if (sw) nota = 'equivalente de ' + sw.from + ' (' + sw.prov + ')';
      const prov = provEfectivo(r), aviso = (r.prov && prov !== r.prov && S.ped.prov[r.code]) ? 'No hay código equivalente de ' + prov + ': el pedido sigue con el código de ' + r.prov : '';
      out.push({ r, prov, t, mts, nota, aviso });
    });
    // El relleno hasta el mínimo de China baja si las demás líneas del proveedor (por ejemplo, una que se cambió de proveedor) ya lo cumplen
    CHINA.forEach(pv => {
      const L = out.filter(l => l.prov === pv); let exceso = L.reduce((a, l) => a + (l.t || 0), 0) - cfg.chinaMinTon;
      L.filter(l => l.t !== null && l.r.rellenoT > 0 && (S.ped.manual[l.r.code] === undefined || S.ped.manual[l.r.code] === null)).forEach(l => {
        if (exceso <= 0.05) return; const red = Math.min(exceso, l.r.rellenoT, l.t), k = l.r.kPool || l.r.kgm;
        l.t -= red; exceso -= red; if (k) l.mts = Math.round(l.t * 1000 / k); l.nota = (l.nota ? l.nota + ' · ' : '') + 'relleno reducido: el proveedor ya cumple el mínimo con otras líneas';
      });
    });
    return out.filter(l => !(l.t !== null && l.t < 0.05 && l.r.rellenoT > 0 && (S.ped.manual[l.r.code] === undefined || S.ped.manual[l.r.code] === null)));
  }
  // Subtotales de Magna por ancho y gramaje (solo líneas con peso)
  function gruposMagna(lineas) {
    const m = new Map();
    lineas.filter(l => l.prov === 'Magna' && l.t !== null).forEach(l => { const k = claveAG(l.r); const g = m.get(k) || { k, t: 0, lineas: [] }; g.t += l.t; g.lineas.push(l); m.set(k, g); });
    return Array.from(m.values());
  }
  // Cobertura esperada con el pedido: meses y vasos que se pueden formar con el papel que hay (stock), el que viene
  // (OC abiertas) y el pedido nuevo. Es por tipo de vaso (todas las bobinas equivalentes suman).
  const vasosTxt = v => v === null || !isFinite(v) ? '—' : (v >= 1e6 ? fmt1(v / 1e6) + ' M' : fmt(v / 1e3) + ' mil');
  function coberturaLinea(l, lineas) {
    const r = l.r, f = r.filaRef, cfg = S.cfg;
    let st, en, dem, kgv, etiqueta, nuevoEsta = 0, nuevoOtros = 0, lt;
    if (f && !f.sinDemanda && f.D > 0) {
      lineas.filter(x => x.r.filaRef === f && x.t !== null).forEach(x => { if (x.prov === l.prov) nuevoEsta += x.t * 1000; else nuevoOtros += x.t * 1000; });
      st = f.stock; en = f.enc; dem = f.D; kgv = f.kgVaso; etiqueta = f.label; lt = f.lte;
    } else if (r.D > 0 && r.kgm) {
      const k = r.kgm; nuevoEsta = (l.t || 0) * 1000;
      st = r.stock * k; en = r.enc * k; dem = r.D * k; kgv = null; etiqueta = r.desc.slice(0, 40); lt = r.lte;
    } else return null;
    const m = kg => kg / dem, v = kg => kgv ? kg / kgv : null;
    const tot = st + en + nuevoEsta + nuevoOtros, alLlegar = tot / dem - lt / 30.4;
    return { etiqueta, demT: dem, demV: kgv ? dem / kgv : null, items: [['Stock', st], ['En camino', en], ['Nuevo', nuevoEsta]].map(([n, kg]) => ({ n, m: m(kg), v: v(kg) })), otros: nuevoOtros > 0 ? { m: m(nuevoOtros), v: v(nuevoOtros) } : null, tot: { m: m(tot), v: v(tot) }, alLlegar, cls: alLlegar >= cfg.papelMetaMeses - 0.05 ? 'ok' : (alLlegar >= cfg.papelMinMeses ? 'warn' : 'low') };
  }
  function celdaCobertura(c) {
    if (!c) return '<td class="pl-cv">—<div class="pl-mini">sin consumo para calcular</div></td>';
    const it = x => `<div><span>${x.n}</span><b>${fmt1(x.m)} m</b><i>${x.v === null ? '' : vasosTxt(x.v)}</i></div>`;
    return `<td class="pl-cv"><div class="pl-cv-g">${c.items.map(it).join('')}<div class="tot ${c.cls}"><span>Total</span><b>${fmt1(c.tot.m)} m</b><i>${c.tot.v === null ? '' : vasosTxt(c.tot.v) + ' vasos'}</i></div></div>
<div class="pl-mini">${esc(c.etiqueta)} · al llegar quedan ≈ ${fmt1(c.alLlegar)} m${c.otros ? ' · incluye +' + fmt1(c.otros.m) + ' m de otros proveedores' : ''}</div></td>`;
  }
  // Cambia el proveedor de una línea: si hay bobina equivalente de ese proveedor, la línea pasa a su código (mismas toneladas)
  function cambiarProveedorLinea(code, nuevo) {
    const lin = lineasPedido().find(x => x.r.code === code); if (!lin || lin.prov === nuevo) return;
    const eq = nuevo === 'Sin proveedor' ? null : equivalenteEn(lin.r, nuevo);
    if (eq) {
      const t = lin.t, origen = S.ped.swap[code] ? S.ped.swap[code].from : code, provOrigen = S.ped.swap[code] ? S.ped.swap[code].prov : lin.prov;
      S.ped.incl[code] = false; delete S.ped.manual[code]; delete S.ped.prov[code]; delete S.ped.swap[code];
      S.ped.incl[eq.code] = true; delete S.ped.prov[eq.code];
      if (eq.kgm && t !== null) S.ped.manual[eq.code] = Math.round(t * 10) / 10; else if (lin.mts) S.ped.manual[eq.code] = lin.mts; else delete S.ped.manual[eq.code];
      S.ped.swap[eq.code] = { from: origen, prov: provOrigen };
    } else {
      S.ped.prov[code] = nuevo;
      if (lin.t !== null && lin.r.kgm) S.ped.manual[code] = Math.round(lin.t * 10) / 10;
    }
    S.ui.pedProv = nuevo;
  }
  // OC abiertas en SAP del proveedor seleccionado (solo lectura, para ver lo que ya viene)
  function ocAbiertas(prov) {
    const P = S.papel, filas = [];
    const rowDe = new Map((P ? P.rows : []).map(r => [r.code, r]));
    S.compras.forEach(c => {
      const est = String(pick(c, 'EstadoLinea') || 'O').toUpperCase(), pend = num(pick(c, 'CantidadPendiente')) || 0;
      if (est !== 'O' || pend <= 0 || proveedorCorto(pick(c, 'NombreProveedor')) !== prov) return;
      const code = String(pick(c, 'ItemCode') || '').trim(), r = rowDe.get(code), fe = toDate(pick(c, 'FechaEntregaEsperada'));
      const kgm = r && r.kgm ? r.kgm : null;
      filas.push({ oc: pick(c, 'OrdenNumero', 'OrdenDocEntry'), code, desc: String(pick(c, 'Descripcion') || (r && r.desc) || ''), mts: pend, t: kgm ? pend * kgm / 1000 : null, fe, dia: fe ? diasDesde(fe) : null, uso: r ? usoTxt(r) : '' });
    });
    filas.sort((a, b) => (a.dia === null ? 9999 : a.dia) - (b.dia === null ? 9999 : b.dia));
    if (!filas.length) return `<div class="pl-card"><div class="pl-card-h"><div><b>OC abiertas en SAP · ${prov}</b> · ninguna</div></div></div>`;
    const tt = filas.reduce((a, x) => a + (x.t || 0), 0);
    return `<div class="pl-card"><div class="pl-card-h"><div><b>OC abiertas en SAP · ${prov}</b> · ${filas.length} línea${filas.length === 1 ? '' : 's'} · <b>${fmt1(tt)} t</b> por recibir</div><div class="pl-mini">Ya están contadas como «en camino» en la cobertura. Es solo para ver lo que viene.</div></div>
<table class="pl-t"><thead><tr><th style="width:9%">OC</th><th style="width:44%">Bobina</th><th style="width:15%">Uso</th><th class="num" style="width:11%">Pendiente MTS</th><th class="num" style="width:9%">Toneladas</th><th style="width:12%">Llega</th></tr></thead><tbody>${filas.map(x => `<tr><td>${esc(String(x.oc))}</td><td><b>${esc(x.code)}</b><div class="pl-desc">${esc(x.desc)}</div></td><td>${esc(x.uso)}</td><td class="num">${fmt(x.mts)}</td><td class="num">${x.t === null ? '—' : fmt1(x.t)}</td><td>${x.fe ? fdn(x.dia) : '—'}${x.dia !== null && x.dia < 0 ? '<div class="pl-mini">atrasada</div>' : ''}</td></tr>`).join('')}</tbody></table></div>`;
  }
  function totalesProv(lineas) {
    const tot = {}; PROVEEDORES.forEach(p => { tot[p] = { n: 0, t: 0, sinPeso: 0, bajoMin: 0 }; });
    lineas.forEach(l => { const x = tot[l.prov] || (tot[l.prov] = { n: 0, t: 0, sinPeso: 0, bajoMin: 0 }); x.n++; if (l.t !== null) x.t += l.t; else x.sinPeso++; });
    const gm = gruposMagna(lineas); tot.Magna.bajoMin = gm.filter(g => g.t < S.cfg.magnaMinTon - 0.05).length;
    return tot;
  }
  function vistaPedido() {
    const P = S.papel;
    if (!P || !P.rows.length) return vacio('No hay datos de papel para armar un pedido. Actualiza la página; si sigue igual, avisa a IT.');
    const lineas = lineasPedido(), tot = totalesProv(lineas), cfg = S.cfg;
    let prov = S.ui.pedProv; if (!prov || !PROVEEDORES.includes(prov)) prov = PROVEEDORES.find(p => tot[p].n) || 'Wuzhou';
    S.ui.pedProv = prov;
    const sumaTotal = PROVEEDORES.reduce((a, p) => a + tot[p].t, 0);
    const tarjetas = PROVEEDORES.map(p => {
      const x = tot[p]; const esChina = CHINA.includes(p);
      const ok = esChina ? x.t >= cfg.chinaMinTon - 0.05 : (p === 'Magna' ? (x.bajoMin === 0 && (x.n === 0 || x.t >= cfg.magnaPedidoTon - 0.05)) : true);
      const esMagna = p === 'Magna'; const pct = esChina ? Math.min(100, x.t / cfg.chinaMinTon * 100) : (esMagna ? Math.min(100, x.t / cfg.magnaPedidoTon * 100) : 100);
      return `<button class="pl-prv${prov === p ? ' on' : ''}" data-act="pedProv" data-v="${p}"><div class="pl-prv-n">${p}</div><div class="pl-prv-t">${fmt1(x.t)} t</div><div class="pl-mini">${x.n} línea${x.n === 1 ? '' : 's'}${x.sinPeso ? ' · ' + x.sinPeso + ' sin peso' : ''}</div>${esChina ? `<div class="pl-meter"><i style="width:${pct.toFixed(0)}%" class="${ok ? 'ok' : 'falta'}"></i></div><div class="pl-mini">${x.n ? (ok ? 'cumple mínimo ' + cfg.chinaMinTon + ' t' : 'faltan ' + fmt1(cfg.chinaMinTon - x.t) + ' t') : 'mínimo ' + cfg.chinaMinTon + ' t'}</div>` : (esMagna ? `<div class="pl-meter"><i style="width:${pct.toFixed(0)}%" class="${ok ? 'ok' : 'falta'}"></i></div><div class="pl-mini">${!x.n ? 'mín. ' + cfg.magnaPedidoTon + ' t por pedido · ' + cfg.magnaMinTon + ' t por ancho y gramaje' : (x.t < cfg.magnaPedidoTon - 0.05 ? 'faltan ' + fmt1(cfg.magnaPedidoTon - x.t) + ' t al pedido' : 'cumple ' + cfg.magnaPedidoTon + ' t') + (x.bajoMin ? ' · ' + x.bajoMin + ' ancho/gramaje bajo ' + cfg.magnaMinTon + ' t' : '')}</div>` : '<div class="pl-mini">asigna proveedor a cada línea</div>')}</button>`;
    }).join('');
    const L = lineas.filter(l => l.prov === prov).sort((a, b) => (a.r.mesAlLlegar === null ? 99 : a.r.mesAlLlegar) - (b.r.mesAlLlegar === null ? 99 : b.r.mesAlLlegar));
    const x = tot[prov] || { n: 0, t: 0 };
    const esChina = CHINA.includes(prov), esMagna = prov === 'Magna';
    const gAG = new Map(gruposMagna(lineas).map(g => [g.k, g.t]));
    const filas = L.map(l => {
      const r = l.r, cob = coberturaLinea(l, lineas), bajo = prov === 'Magna' && l.t !== null && (gAG.get(claveAG(r)) || 0) < cfg.magnaMinTon - 0.05;
      const entrada = r.kgm ? `<input class="pl-in" type="number" step="0.1" min="0" data-act="pedQty" data-v="${esc(r.code)}" value="${l.t === null ? '' : (Math.round(l.t * 10) / 10)}"> t` : `<input class="pl-in" type="number" step="100" min="0" data-act="pedQty" data-v="${esc(r.code)}" value="${l.mts === null ? '' : Math.round(l.mts)}"> MTS`;
      return `<tr><td><b>${esc(r.code)}</b>${trChip(r)}<div class="pl-desc">${esc(r.desc)}</div>${l.nota ? `<div class="pl-nota">${esc(l.nota)}</div>` : ''}${l.aviso ? `<div class="pl-nota warn">${esc(l.aviso)}</div>` : ''}</td>
${celdaCobertura(cob)}
<td class="num">${cob && r.filaRef && cob.demV !== null ? tK(cob.demT) + ' ' + srcTag(r.filaRef.src) + '<div class="pl-mini">' + vasosTxt(cob.demV) + ' vasos</div>' : fmt(r.D) + ' ' + srcTag(r.src)}</td>
<td>${entrada}${bajo ? '<div class="pl-nota warn">su ancho y gramaje suma menos de ' + cfg.magnaMinTon + ' t</div>' : ''}</td><td class="num">${fmt(l.mts)}</td>
<td>${fdn(r.lte)}</td>
<td><select class="pl-sel" data-act="pedProvLinea" data-v="${esc(r.code)}">${PROVEEDORES.map(p => { const q = (p !== l.prov && p !== 'Sin proveedor') ? equivalenteEn(r, p) : null; return `<option value="${p}"${p === l.prov ? ' selected' : ''}>${p}${q ? ' → ' + q.code : ''}</option>`; }).join('')}</select></td>
<td><button class="pl-x" title="Quitar del pedido" data-act="pedQuita" data-v="${esc(r.code)}">Quitar</button></td></tr>`;
    }).join('');
    const disponibles = P.rows.filter(r => !lineas.some(l => l.r.code === r.code)).sort((a, b) => (a.mesAlLlegar === null ? 99 : a.mesAlLlegar) - (b.mesAlLlegar === null ? 99 : b.mesAlLlegar));
    const minPO = esChina ? cfg.chinaMinTon : (esMagna ? cfg.magnaPedidoTon : 0);
    const falta = minPO ? Math.max(0, minPO - x.t) : 0;
    const gBajo = esMagna ? gruposMagna(lineas).filter(g => g.t < cfg.magnaMinTon - 0.05) : [];
    const completable = falta > 0 || gBajo.length > 0;
    return head('Pedido a proveedor', `Un pedido por proveedor · ${fmt1(sumaTotal)} t en total · llegada estimada = hoy + lead time SAP + ${cfg.colchonDias} días`,
      pill('China e India (Kingdom): mínimo ' + cfg.chinaMinTon + ' t por pedido (suma de bobinas)') + pill('Magna: ' + cfg.magnaMinTon + ' t por ancho y gramaje · ' + cfg.magnaPedidoTon + ' t por pedido', true)) +
      `<div class="pl-prvs">${tarjetas}</div>
<div class="pl-card"><div class="pl-card-h"><div><b>${prov}</b> · ${x.n} línea${x.n === 1 ? '' : 's'} · <b>${fmt1(x.t)} t</b>${minPO ? ` · ${falta > 0 ? `<span class="warn">faltan ${fmt1(falta)} t para el mínimo de ${minPO} t</span>` : (gBajo.length ? '' : '<span class="okt">cumple el mínimo</span>')}` : ''}${gBajo.length ? ` · <span class="warn">${gBajo.length} ancho${gBajo.length === 1 ? '' : 's'}/gramaje${gBajo.length === 1 ? '' : 's'} bajo ${cfg.magnaMinTon} t</span>` : ''}</div>
<div class="pl-acts"><label class="pl-lab">Referencia / OC <input class="pl-in w" data-act="pedRef" value="${esc(S.ped.ref)}" placeholder="opcional"></label>
${(esChina || esMagna) && completable ? `<button class="pl-btn" data-act="pedCompleta">Completar al mínimo</button>` : ''}
<button class="pl-btn prim" data-act="pedXlsx" data-v="${esc(prov)}"${x.n ? '' : ' disabled'}>Descargar Excel de ${prov}</button><button class="pl-btn" data-act="pedXlsx" data-v="*">Descargar todos</button><button class="pl-btn" data-act="pedCob" title="Archivo interno con la cobertura de cada línea; no es para el proveedor">Cobertura (interno)</button><button class="pl-btn" data-act="pedReset">Restablecer</button></div></div>
<table class="pl-t pl-tped"><thead><tr><th style="width:20%">Bobina</th><th style="width:32%">Cobertura esperada con el pedido (meses · vasos)</th><th class="num" style="width:9%">Demanda / mes</th><th style="width:11%">Cantidad a pedir</th><th class="num" style="width:7%">MTS</th><th style="width:6%">Llega ~</th><th style="width:8%">Proveedor</th><th style="width:7%"></th></tr></thead><tbody>${filas || `<tr><td colspan="9" class="pl-vacio-td">No hay líneas para ${prov}. Agrega una bobina abajo o cambia de proveedor.</td></tr>`}</tbody></table>
<div class="pl-add"><select class="pl-sel w" id="plAddSel"><option value="">Agregar otra bobina al pedido…</option>${disponibles.map(r => `<option value="${esc(r.code)}">${esc(r.code)} · ${esc(r.desc.slice(0, 48))} · cob. ${r.cobMes === null ? '—' : fmt1(r.cobMes)} m</option>`).join('')}</select><button class="pl-btn" data-act="pedAgrega">Agregar</button></div></div>
${ocAbiertas(prov)}
<div class="pl-foot"><span>Las líneas vienen de las bobinas en «Pedir ya» y «Pedir pronto», con los mínimos de cada proveedor. Puedes editar cantidades, cambiar de proveedor o quitar líneas; el Excel sale con lo que ves aquí.${P.sinPeso.length ? ' <b>' + P.sinPeso.length + ' bobinas sin peso</b> (no se pueden convertir a toneladas): ' + esc(P.sinPeso.join(', ')) + '.' : ''}</span></div>`;
  }

  function hojaPedido(prov, lineas) {
    const L = lineas.filter(l => l.prov === prov).sort((a, b) => (a.r.mesAlLlegar === null ? 99 : a.r.mesAlLlegar) - (b.r.mesAlLlegar === null ? 99 : b.r.mesAlLlegar));
    const aoa = [['Solicitud de pedido — ' + prov], ['Graco Pack de Centroamérica, S.A. (K-66)'], ['Fecha', fd(HOY, true)], ['Referencia / OC', S.ped.ref || ''], [],
      ['#', 'Código', 'Descripción', 'Ancho (mm)', 'Gramaje (g/m²)', 'PE (g/m²)', 'Metros (MTS)', 'Toneladas', 'Llegada estimada', 'Uso / tipo de vaso', 'Observaciones']];
    let tt = 0, tm = 0;
    L.forEach((l, i) => {
      const r = l.r; tt += l.t || 0; tm += l.mts || 0;
      aoa.push([i + 1, r.code, r.desc, r.ancho || '', r.gsm || '', r.pe || '', Math.round(l.mts || 0), l.t === null ? '' : Math.round(l.t * 10) / 10, fdn(r.lte, true), usoTxt(r), '']);
    });
    aoa.push([]); aoa.push(['', '', 'TOTAL', '', '', '', Math.round(tm), Math.round(tt * 10) / 10, '', '', '']);
    return { name: prov, aoa, widths: [5, 11, 58, 11, 13, 10, 14, 11, 16, 24, 38] };
  }
  // Archivo interno (no para el proveedor): cobertura esperada de cada línea del pedido
  function exportarCobertura() {
    const lineas = lineasPedido(); if (!lineas.length) { alert('No hay líneas en el pedido.'); return; }
    const m1 = x => x === null || x === undefined || !isFinite(x) ? '' : Math.round(x * 10) / 10;
    const aoa = [['Cobertura esperada con el pedido — USO INTERNO, no enviar al proveedor'], ['Fecha', fd(HOY, true)], ['La cobertura es por tipo de vaso: suma las bobinas equivalentes, las OC abiertas y los pedidos de esta pantalla.'], [],
      ['Proveedor', 'Código', 'Descripción', 'Tipo de vaso', 'Pedido (t)', 'Demanda (t/mes)', 'Fuente', 'Stock (meses)', 'Stock (vasos)', 'En camino (meses)', 'En camino (vasos)', 'Pedido nuevo (meses)', 'Pedido nuevo (vasos)', 'Total (meses)', 'Total (vasos)', 'Meses al llegar', 'Llegada estimada']];
    lineas.slice().sort((a, b) => (a.prov > b.prov ? 1 : a.prov < b.prov ? -1 : 0)).forEach(l => {
      const r = l.r, c = coberturaLinea(l, lineas), it = c ? c.items : [{}, {}, {}], vv = x => x && x.v !== null && x.v !== undefined ? Math.round(x.v) : '';
      aoa.push([l.prov, r.code, r.desc, c ? c.etiqueta : usoTxt(r), l.t === null ? '' : m1(l.t), c ? m1(c.demT / 1000) : '', r.filaRef ? r.filaRef.src : (r.src || ''),
        c ? m1(it[0].m) : '', vv(it[0]), c ? m1(it[1].m) : '', vv(it[1]), c ? m1(it[2].m) : '', vv(it[2]), c ? m1(c.tot.m) : '', c ? vv(c.tot) : '', c ? m1(c.alLlegar) : '', fdn(r.lte, true)]);
    });
    descargar('Cobertura_pedido_papel_interno_' + iso(HOY) + '.xlsx', [{ name: 'Cobertura', aoa, widths: [11, 11, 56, 24, 10, 13, 8, 12, 14, 14, 16, 16, 18, 12, 14, 13, 16] }]);
  }
  function exportarPedido(que) {
    const lineas = lineasPedido(), tot = totalesProv(lineas);
    const provs = que === '*' ? PROVEEDORES.filter(p => tot[p] && tot[p].n) : [que];
    if (!provs.length) { alert('No hay líneas en el pedido.'); return; }
    const hojas = provs.map(p => hojaPedido(p, lineas));
    descargar((que === '*' ? 'Pedido_papel_todos' : 'Pedido_papel_' + que) + '_' + iso(HOY) + '.xlsx', hojas);
  }

  // ------------------------------------------------------------ PRODUCCIÓN
  const EST_LABEL = { vencido: 'Vencido', ya: 'Producir ya', pronto: 'Pronto', ok: 'OK' };
  function filtrarProd() {
    const q = norm(S.ui.prodBusca), g = S.ui.prodGrupo;
    return S.prod.rows.filter(r => (g === 'todos' || r.grupo === g) && (!q || norm(r.code + ' ' + r.desc).includes(q)));
  }
  function barraB(r) {
    const Dm = r.Dm || 0; if (!(Dm > 0)) return `<div class="pl-mini">sin demanda</div>`;
    const minM = r.min / Dm, metaM = r.meta / Dm, cob = r.cobMes === null ? 0 : r.cobMes;
    const max = Math.max(5, metaM * 1.55, Math.max(cob, 0) * 1.1), W = 100;
    const p = m => Math.max(0, Math.min(W, m / max * W));
    let ticks = ''; for (let m = 0; m <= Math.floor(max); m++) ticks += `<span style="left:${p(m)}%">${m} m</span>`;
    return `<div class="pl-bb"><div class="pl-bb-rail"><i class="r" style="left:0;width:${p(minM)}%"></i><i class="a" style="left:${p(minM)}%;width:${p(metaM) - p(minM)}%"></i><i class="g" style="left:${p(metaM)}%;width:${W - p(metaM)}%"></i>
<i class="cob" style="width:${p(Math.max(0, cob))}%"></i><b class="dia" style="left:${p(Math.max(0, cob))}%" title="Cobertura hoy: ${fmt1(cob)} meses"></b></div><div class="pl-bb-ax">${ticks}</div></div>`;
  }
  function barraA(r) {
    const total = Math.max(r.deuda + r.prox, r.stock + r.wip, 1), w = v => (v / total * 100).toFixed(1) + '%';
    return `<div class="pl-ba"><div class="pl-ba-row"><i class="d" style="width:${w(r.deuda)}"></i><i class="p" style="width:${w(r.prox)}"></i><span>pedidos ${r.deuda ? fmt(r.deuda) + ' vencidos' : ''}${r.deuda && r.prox ? ' + ' : ''}${r.prox ? fmt(r.prox) + ' próx. ' + S.cfg.ventanaProxDias + ' d' : ''}${!r.deuda && !r.prox ? '0' : ''}</span></div>
<div class="pl-ba-row"><i class="s" style="width:${w(r.stock)}"></i><i class="w" style="width:${w(r.wip)}"></i><span>hay ${fmt(r.stock)}${r.wip ? ' + ' + fmt(r.wip) + ' en proceso' : ''}</span></div></div>`;
  }
  function vistaProd() {
    const R = S.prod;
    if (!R || !R.rows.length) return vacio('No hay datos de vasos. Actualiza la página; si sigue igual, avisa a IT.');
    const sub = S.ui.prodSub, rows = filtrarProd();
    const c = k => rows.filter(r => r.est === k).length;
    const tab = S.ui.prodTab;
    const vis = rows.filter(r => tab === 'accion' ? (r.est === 'vencido' || r.est === 'ya') : tab === 'todos' ? true : r.est === tab);
    const tabs = [['accion', 'Producir (vencido + ya)', c('vencido') + c('ya')], ['pronto', 'Pronto (30 d)', c('pronto')], ['ok', 'OK', c('ok')], ['todos', 'Todos', rows.length]]
      .map(([k, l, n]) => `<button class="pl-tab${tab === k ? ' on' : ''}" data-act="prodTab" data-v="${k}">${l}<span class="pl-n">${n}</span></button>`).join('');
    const grp = [['todos', 'A y B'], ['B', 'B inventario'], ['A', 'A por pedido']].map(([k, l]) => `<button class="pl-chipb${S.ui.prodGrupo === k ? ' on' : ''}" data-act="prodGrupo" data-v="${k}">${l}</button>`).join('');
    const nPlan = Object.keys(S.plan.items).length;
    const avisos = (R.sinPedidos ? `<div class="pl-warnbar"><b>Sin pedidos pendientes cargados:</b> la deuda y las entregas próximas cuentan como 0. Actualiza la página; si sigue igual, avisa a IT o carga el archivo de respaldo en Datos y supuestos.</div>` : '') +
      (R.sinOP ? `<div class="pl-warnbar"><b>Sin producción abierta cargada:</b> lo que ya está en máquina no se resta. Actualiza la página; si sigue igual, avisa a IT o carga el archivo de respaldo en Datos y supuestos.</div>` : '');
    const subtabs = `<div class="pl-subtabs"><button class="pl-st${sub === 'cobertura' ? ' on' : ''}" data-act="prodSub" data-v="cobertura">Cobertura por vaso</button><button class="pl-st${sub === 'plan' ? ' on' : ''}" data-act="prodSub" data-v="plan">Plan de producción<span class="pl-n">${nPlan}</span></button></div>`;
    const encabezado = head('Producción: cobertura de cada vaso', `Stock real al ${fd(HOY, true)} · demanda = la mayor de ${srcTag('P')} ${srcTag('H')} ${srcTag('E')} · prioridad por fecha límite`,
      pill('B inventario comprometido: mín. ' + S.cfg.ptMinMeses + ' m · meta ' + S.cfg.ptMetaMeses + ' m') + pill('Corrida mínima ' + fmt(S.cfg.corridaMin) + ' · redondeo a caja', true));
    if (sub === 'plan') return encabezado + subtabs + avisos + vistaPlan();
    const filas = vis.map(r => {
      const abierto = S.ui.prodAbre === r.code, enPlan = !!S.plan.items[r.code];
      const fl = r.est === 'ok' ? (r.fl !== null && r.fl < 9999 ? 'llega al mínimo ' + fdn(r.fl) : '—') : (r.fl !== null ? (r.fl < 0 ? 'vencido ' + fdn(r.fl) : 'límite ' + (r.fl === 0 ? 'hoy' : fdn(r.fl))) : '');
      return `<div class="pl-pr${abierto ? ' open' : ''}" data-act="prodAbre" data-v="${esc(r.code)}">
<div class="pl-pr-a"><div class="pl-cod">${esc(r.code)} <span class="pl-grp ${r.grupo}">${r.grupo}</span>${r.gen ? ' <span class="pl-grp g" title="Genérico / sin impresión: mínimo ' + fmt(S.cfg.genericoMin) + ' vasos">gen</span>' : ''}</div><div class="pl-desc">${esc(r.desc)}</div><div class="pl-mini">${esc(r.patron)} · ${fmt(r.D)}/mes ${srcTag(r.src)}</div></div>
<div class="pl-pr-b">${r.grupo === 'B' ? barraB(r) : barraA(r)}</div>
<div class="pl-pr-c"><div class="pl-qty">${r.qty ? fmt(r.qty) : '—'}</div><div class="pl-mini">${r.qty ? 'vasos · ' + fmt(r.qty / r.vpu) + ' cajas' : 'sin producción'}${r.qty ? '<br>' + fl : ''}${r.grupo === 'A' && r.excedente > 0 ? `<br><span class="warn">corrida mín. deja +${fmt(r.excedente)}</span>` : ''}</div></div>
<div class="pl-pr-d">${chip(r.est, EST_LABEL[r.est])}${r.qty ? `<button class="pl-btn sm${enPlan ? ' on' : ''}" data-act="planToggle" data-v="${esc(r.code)}">${enPlan ? 'En el plan ✓' : '+ Plan'}</button>` : ''}</div>
</div>${abierto ? `<div class="pl-pr-det">${detalleProd(r)}</div>` : ''}`;
    }).join('');
    return encabezado + subtabs + avisos +
      `<div class="pl-bar"><div class="pl-tabs2">${tabs}</div><div class="pl-chips">${grp}</div><input class="pl-busca" data-act="prodBusca" placeholder="Buscar vaso o código…" value="${esc(S.ui.prodBusca)}"></div>
<div class="pl-leyb"><span><i class="r"></i>bajo el mínimo</span><span><i class="a"></i>hasta la meta</span><span><i class="g"></i>meta cumplida</span><span><b class="dia"></b>cobertura hoy (stock + en proceso − deuda)</span><span class="x">A: rojo = vencido, ámbar = próximos, azul = lo que hay</span></div>
<div class="pl-card pl-prlist">${filas || '<div class="pl-vacio-td">Sin vasos en esta categoría.</div>'}</div>
<div class="pl-foot"><span>Toca un vaso para ver de dónde sale el número. <b>+ Plan</b> lo agrega al plan de producción, que puedes ajustar, descargar o copiar.</span><button class="pl-btn" data-act="planSugeridos">Agregar todos los sugeridos al plan</button></div>`;
  }
  function detalleProd(r) {
    const f = (k, v, t) => `<tr class="${r.src === k ? 'gana' : ''}"><td>${srcTag(k)}</td><td>${t}</td><td class="num">${fmt(v)}</td></tr>`;
    const peds = r.peds.length ? `<table class="pl-mt"><thead><tr><th>Entrega</th><th>Cliente</th><th class="num">Vasos</th><th>¿Real?</th></tr></thead><tbody>${r.peds.map(p => `<tr class="${S.excluidos[p.key] ? 'excl' : ''}"><td>${fd(p.fecha, true)}${p.dia < 0 ? ' <span class="warn">vencido</span>' : ''}</td><td>${esc(String(p.cli).slice(0, 32))}${p.pedido ? ' <span class="pl-mini">PV ' + esc(p.pedido) + '</span>' : ''}</td><td class="num">${fmt(p.qty)}</td><td><label class="pl-lab"><input type="checkbox" data-act="exclPed" data-v="${esc(p.key)}"${S.excluidos[p.key] ? '' : ' checked'}> cuenta</label></td></tr>`).join('')}</tbody></table><div class="pl-mini">Desmarca un pedido si la cantidad es proyectada y no se va a entregar: sale de la deuda y de las entregas próximas.</div>` : '<div class="pl-mini">Sin pedidos pendientes.</div>';
    const ops = r.ops.length ? r.ops.map(o => `OT ${esc(o.ot || '')}: ${fmt(o.qty)} vasos · entrega ${fd(o.fecha, true)}`).join('<br>') : '<span class="pl-mini">Sin producción abierta.</span>';
    const calc = r.grupo === 'B'
      ? `Mínimo = ${S.cfg.ptMinMeses} m × ${fmt(r.Dm)}/mes${r.gen ? ' (genérico: no menos de ' + fmt(S.cfg.genericoMin) + ')' : ''} = <b>${fmt(r.min)}</b> · meta = ${S.cfg.ptMetaMeses} m = <b>${fmt(r.meta)}</b><br>Posición = stock ${fmt(r.stock)} − deuda ${fmt(r.deuda)} + en proceso ${fmt(r.wip)} = <b>${fmt(r.pos)}</b> (${r.cobMes === null ? '—' : fmt1(r.cobMes)} meses)<br>${r.qty ? `Producir = meta − posición (mínimo la corrida de ${fmt(r.corrida)}), a caja completa = <b>${fmt(r.qty)}</b>` : 'No hace falta producir todavía.'}${r.p3 > r.D * 3 ? '<br><span class="pl-mini">Los pedidos de 90 días superan 3 meses de demanda: se usan en lugar del pronóstico.</span>' : ''}`
      : `Por pedido: se produce deuda ${fmt(r.deuda)} + próximas ${fmt(r.prox)} − stock ${fmt(r.stock)} − en proceso ${fmt(r.wip)} = <b>${fmt(r.need || 0)}</b>${r.qty ? `, a caja completa = <b>${fmt(r.qty)}</b>` : ''}.${r.excedente > 0 ? `<br>La corrida mínima de ${fmt(r.corrida)} dejaría <b>+${fmt(r.excedente)}</b> vasos de excedente; tú decides si producirlos.` : ''}`;
    return `<div class="pl-pdet"><div><h4>Cómo se calculó</h4><div class="pl-calc">${calc}</div>${r.heredado ? `<div class="pl-mini">El patrón «${esc(r.patron)}» viene del código anterior ${esc(r.heredado)} (migración confirmada).</div>` : ''}
<h4>Demanda mensual (vasos)</h4><table class="pl-mt">${f('P', r.P, 'Pronóstico 2027 (próx. 3 meses)')}${f('H', r.H, 'Histórico real, con migraciones')}${f('E', r.E, 'Esperado (parámetros)')}</table></div>
<div><h4>Pedidos pendientes</h4>${peds}<h4>Producción abierta</h4><div>${ops}</div></div></div>`;
  }

  // -------------------------------------------------------- plan de producción
  function itemPlanDefault(rec) {
    return { cajas: Math.round(rec.qty / rec.vpu), fecha: rec.fl === null || rec.fl > 365 ? '' : iso(sumaDias(HOY, rec.fl)), maq: '', nota: rec.grupo === 'A' && rec.excedente > 0 ? 'Corrida mínima dejaría +' + fmt(rec.excedente) + ' vasos' : '' };
  }
  function planOrdenado() {
    const rows = (S.prod ? S.prod.rows : []).filter(r => S.plan.items[r.code]);
    const ord = { vencido: 0, ya: 1, pronto: 2, ok: 3 };
    return rows.sort((a, b) => {
      const fa = S.plan.items[a.code].fecha || '9999', fb = S.plan.items[b.code].fecha || '9999';
      return (ord[a.est] - ord[b.est]) || (fa < fb ? -1 : fa > fb ? 1 : 0) || (b.D - a.D);
    });
  }
  const PLAN_HEAD = ['Prioridad', 'Código', 'Descripción', 'Grupo', 'Cajas', 'Vasos', 'Fecha límite', 'Stock (vasos)', 'Deuda vencida', 'Próx. entregas', 'Demanda/mes', 'Fuente', 'Máquina', 'Notas'];
  function filasPlan() {
    return planOrdenado().map((r, i) => {
      const it = S.plan.items[r.code];
      return [i + 1, r.code, r.desc, r.grupo === 'A' ? 'A por pedido' : 'B inventario', it.cajas, Math.round(it.cajas * r.vpu), it.fecha ? fd(toDate(it.fecha), true) : '', Math.round(r.stock), Math.round(r.deuda), Math.round(r.prox), Math.round(r.D), r.src, it.maq || '', it.nota || ''];
    });
  }
  function vistaPlan() {
    const rows = planOrdenado();
    const totV = rows.reduce((a, r) => a + S.plan.items[r.code].cajas * r.vpu, 0), totC = rows.reduce((a, r) => a + S.plan.items[r.code].cajas, 0);
    const cuerpo = rows.map((r, i) => {
      const it = S.plan.items[r.code];
      return `<tr><td class="num">${i + 1}</td><td><b>${esc(r.code)}</b> <span class="pl-grp ${r.grupo}">${r.grupo}</span><div class="pl-desc">${esc(r.desc)}</div></td>
<td class="num"><input class="pl-in f" type="number" min="0" step="1" data-act="planCajas" data-v="${esc(r.code)}" value="${it.cajas}"></td><td class="num">${fmt(it.cajas * r.vpu)}</td>
<td><input class="pl-in f" type="date" data-act="planFecha" data-v="${esc(r.code)}" value="${esc(it.fecha)}"></td>
<td class="num">${fmt(r.stock)}</td><td class="num">${r.deuda ? fmt(r.deuda) : '—'}</td><td class="num">${fmt(r.D)} ${srcTag(r.src)}</td>
<td><input class="pl-in f" data-act="planMaq" data-v="${esc(r.code)}" value="${esc(it.maq)}" placeholder="máquina"></td>
<td><input class="pl-in f" data-act="planNota" data-v="${esc(r.code)}" value="${esc(it.nota)}" placeholder="notas"></td>
<td><button class="pl-x" data-act="planToggle" data-v="${esc(r.code)}">Quitar</button></td></tr>`;
    }).join('');
    return `<div class="pl-card"><div class="pl-card-h"><div><b>${rows.length}</b> vasos en el plan · <b>${fmt(totC)}</b> cajas · <b>${fmt(totV)}</b> vasos</div>
<div class="pl-acts"><button class="pl-btn" data-act="planSugeridos">Agregar sugeridos (vencido + ya)</button><button class="pl-btn" data-act="planSugeridosPronto">+ los de «pronto»</button><button class="pl-btn" data-act="planVacia">Vaciar</button>
<button class="pl-btn" data-act="planCopia"${rows.length ? '' : ' disabled'}>Copiar al portapapeles</button><button class="pl-btn prim" data-act="planXlsx"${rows.length ? '' : ' disabled'}>Descargar Excel</button></div></div>
<table class="pl-t"><thead><tr><th class="num" style="width:3%">#</th><th style="width:20%">Vaso</th><th class="num" style="width:9%">Cajas</th><th class="num" style="width:8%">Vasos</th><th style="width:14%">Fecha límite</th><th class="num" style="width:7%">Stock</th><th class="num" style="width:6%">Deuda</th><th class="num" style="width:8%">Demanda / mes</th><th style="width:9%">Máquina</th><th style="width:9%">Notas</th><th style="width:7%"></th></tr></thead>
<tbody>${cuerpo || `<tr><td colspan="11" class="pl-vacio-td">El plan está vacío. Usa «+ Plan» en la lista de cobertura o agrega todos los sugeridos.</td></tr>`}</tbody></table></div>
<div class="pl-foot"><span>El orden es por urgencia (vencido, producir ya, pronto) y fecha límite. «Copiar» deja las columnas separadas por tabulador, listas para pegar en tu cuadro de producción; el Excel trae las mismas columnas. Máquina y notas son libres.</span></div>`;
  }
  function agregarSugeridos(conPronto) {
    (S.prod ? S.prod.rows : []).forEach(r => { if (r.qty > 0 && (r.est === 'vencido' || r.est === 'ya' || (conPronto && r.est === 'pronto')) && !S.plan.items[r.code]) S.plan.items[r.code] = itemPlanDefault(r); });
  }
  function exportarPlan() {
    const aoa = [['Plan de producción — vasos de papel'], ['Graco Pack de Centroamérica, S.A. (K-66)'], ['Generado', fd(HOY, true)], [], PLAN_HEAD, ...filasPlan()];
    const f = filasPlan(); aoa.push([]); aoa.push(['', '', 'TOTAL', '', f.reduce((a, x) => a + x[4], 0), f.reduce((a, x) => a + x[5], 0)]);
    descargar('Plan_produccion_vasos_' + iso(HOY) + '.xlsx', [{ name: 'Plan', aoa, widths: [9, 11, 52, 13, 9, 12, 13, 13, 13, 13, 13, 8, 14, 38] }]);
  }
  function copiarPlan() {
    const txt = [PLAN_HEAD, ...filasPlan()].map(f => f.map(c => String(c).replace(/[\t\r\n]+/g, ' ')).join('\t')).join('\n');
    copiar(txt, 'Plan copiado: pégalo en tu cuadro de producción.');
  }

  // ------------------------------------------------------- descargas / portapapeles
  function descargar(nombre, hojas) {
    if (typeof XLSX !== 'undefined' && XLSX.utils && XLSX.utils.aoa_to_sheet) {
      const wb = XLSX.utils.book_new();
      hojas.forEach(h => { const ws = XLSX.utils.aoa_to_sheet(h.aoa); if (h.widths) ws['!cols'] = h.widths.map(w => ({ wch: w })); XLSX.utils.book_append_sheet(wb, ws, h.name.slice(0, 31)); });
      XLSX.writeFile(wb, nombre);
      return;
    }
    // sin la librería de Excel: CSV de la primera hoja
    const csv = hojas[0].aoa.map(f => f.map(c => { const s = String(c == null ? '' : c); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',')).join('\r\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' })); a.download = nombre.replace(/\.xlsx$/, '.csv'); document.body.appendChild(a); a.click(); a.remove();
  }
  function aviso(msg) {
    let t = $('plToast'); if (!t) { t = document.createElement('div'); t.id = 'plToast'; t.className = 'pl-toast'; document.body.appendChild(t); }
    t.textContent = msg; t.classList.add('on'); clearTimeout(aviso._t); aviso._t = setTimeout(() => t.classList.remove('on'), 3200);
  }
  function copiar(txt, msg) {
    const fallback = () => { const ta = document.createElement('textarea'); ta.value = txt; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); aviso(msg); } catch (e) { aviso('No se pudo copiar; usa Descargar Excel.'); } ta.remove(); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(() => aviso(msg), fallback); else fallback();
  }

  // ------------------------------------------------------ DATOS Y SUPUESTOS
  const CFG_CAMPOS = [
    ['Papel', [['colchonDias', 'Colchón sobre el lead time (días)', 1], ['papelMinMeses', 'Piso de papel al llegar un pedido (meses)', 0.5], ['papelMetaMeses', 'Meta de papel al llegar un pedido (meses)', 0.5], ['papelCicloMeses', 'Pedidos posteriores: al menos (meses de consumo)', 0.5], ['loteMinTon', 'Lote mínimo por bobina en pedidos posteriores (t)', 1], ['chinaMinTon', 'Mínimo China e India (Kingdom) por pedido (t)', 1], ['magnaMinTon', 'Mínimo Magna por ancho y gramaje (t)', 1], ['magnaPedidoTon', 'Mínimo Magna por pedido (t)', 1], ['lt_default', 'Lead time si SAP no lo trae (días)', 1]]],
    ['Vasos', [['ptMinMeses', 'Inventario comprometido: piso (meses)', 0.5], ['ptMetaMeses', 'Inventario comprometido: meta (meses)', 0.5], ['genericoMin', 'Genéricos / sin impresión: mínimo (vasos)', 1000], ['corridaMin', 'Corrida mínima de producción (vasos)', 1000], ['ventanaProxDias', 'Entregas próximas: ventana (días)', 1]]],
  ];
  // Papeles que se dejan de comprar y su reemplazo: se tratan como equivalentes (mismo tipo de vaso), el viejo solo se consume
  function tarjetaMigra() {
    const P = S.papel, filasConPapel = P ? P.filas.filter(f => !f.sinDemanda).flatMap(f => f.miembros.map(m => ({ m, f }))) : [];
    const nom = c => { const x = P && (P.rows.find(r => r.code === c) || P.sinConsumo.find(r => r.code === c)); return x ? x.desc : ''; };
    const pares = Object.entries(S.migra).map(([a, b]) => `<tr><td><b>${esc(a)}</b><div class="pl-desc">${esc(nom(a))}</div></td><td class="pl-mini">→</td><td><b>${esc(b)}</b><div class="pl-desc">${esc(nom(b))}</div></td><td><button class="pl-x" data-act="migraDel" data-v="${esc(a)}">Quitar</button></td></tr>`).join('');
    const opt = filasConPapel.sort((x, y) => x.m.code < y.m.code ? -1 : 1).map(({ m, f }) => `<option value="${esc(m.code)}">${esc(m.code)} · ${esc(f.label)} · ${esc(m.desc.slice(0, 44))}</option>`).join('');
    return `<div class="pl-card"><div class="pl-card-h"><div><b>Migración de papeles</b><div class="pl-mini">El papel de la izquierda se deja de comprar: su stock y sus OC abiertas cuentan igual en la cobertura del tipo de vaso, pero los pedidos nuevos van al papel de la derecha (mismo tipo de vaso y mismo ancho).</div></div></div>
<table class="pl-t pl-t-s"><colgroup><col style="width:42%"><col style="width:4%"><col style="width:42%"><col></colgroup><tbody>${pares || '<tr><td colspan="4" class="pl-mini">Sin migraciones.</td></tr>'}</tbody></table>
<div class="pl-add"><select class="pl-sel w" id="plMigDe"><option value="">Papel que se deja de comprar…</option>${opt}</select><select class="pl-sel w" id="plMigA"><option value="">Papel que lo reemplaza…</option>${opt}</select><button class="pl-btn" data-act="migraAdd">Agregar</button></div></div>`;
  }
  function vistaDatos() {
    const B = S.base, P = S.papel, R = S.prod;
    const fila = (ok, nombre, detalle) => `<tr><td class="${ok ? 'okt' : 'warn'}">${ok ? '✓' : '—'}</td><td>${nombre}</td><td class="pl-mini">${detalle}</td></tr>`;
    const estado = [
      fila(B && B.bobinas.length > 0, 'Stock de bobinas y consumo BEAS', B ? B.bobinas.length + ' bobinas' : 'sin cargar'),
      fila(S.cargado.compras, 'Órdenes de compra de papel', S.cargado.compras ? S.compras.length + ' líneas (llegadas y proveedor)' : 'sin cargar: no hay llegadas ni proveedor'),
      fila(S.cargado.stockPT, 'Stock de vasos PT', S.cargado.stockPT ? S.stockPT.length + ' códigos' : 'sin cargar'),
      fila(B && B.hayPronostico, 'Pronóstico 2027', B && B.hayPronostico ? 'cargado' : 'sin cargar: la fuente P queda en 0'),
      fila(B && Object.keys(B.params).length > 0, 'Parámetros PT (patrón, estado, esperado, migraciones)', B && Object.keys(B.params).length ? Object.keys(B.params).length + ' códigos · ' + B.migraciones.length + ' migraciones confirmadas' : 'sin cargar: todos los vasos caen en «por pedido»'),
      fila(S.cargado.pedidos, 'Pedidos pendientes de clientes', S.cargado.pedidos ? S.pedidos.length + ' líneas' : 'sin cargar: deuda = 0'),
      fila(S.cargado.opAbiertas, 'Producción abierta (BEAS)', S.cargado.opAbiertas ? S.opAbiertas.length + ' órdenes' : 'sin cargar: no se resta lo que está en máquina'),
    ].join('');
    const av = [];
    if (P && P.rows && P.filas) {
      const tr = P.filas.filter(f => f.trans && f.trans.length);
      if (tr.length) av.push('Papeles en TRANSICIÓN (se consumen y no se reponen; el pedido va a un papel vigente): ' + esc(tr.map(f => f.label + ' ' + tK(f.transKg)).join(' · ')) + '. Cuando cambies la descripción a (DESCONTINUADO) salen del tablero.');
    }
    if (P && P.descont && P.descont.length) {
      const conS = P.descont.filter(d => d.stock > 0 || d.enc > 0);
      if (conS.length) av.push('Papeles DESCONTINUADOS con stock u OC abierta que no cuentan en el tablero: ' + esc(conS.map(d => d.code + (d.stock ? ' ' + fmt(d.stock) + ' MTS' : '') + (d.enc ? ' +' + fmt(d.enc) + ' en OC' : '')).join(', ')) + '.');
    }
    if (P && P.pesoEstimado && P.pesoEstimado.length) av.push(`${P.pesoEstimado.length} bobinas sin ancho/gramaje en la descripción (${esc(P.pesoEstimado.join(', '))}) usan el peso de una bobina del mismo ancho y tipo de vaso (estimado).`);
    if (P && P.sinPeso.length) av.push(`${P.sinPeso.length} bobinas sin ancho/gramaje en la descripción (${esc(P.sinPeso.join(', '))}): no se pueden convertir a toneladas.`);
    if (R && R.descartados.sinVpu) av.push(`${R.descartados.sinVpu} vasos sin «vasos por caja»: no se pueden convertir y no aparecen en Producción.`);
    if (P && P.rows.some(r => r.acc === 'revisar')) av.push('Hay bobinas con OC abierta y sin consumo (estado «Revisar»): ' + esc(P.rows.filter(r => r.acc === 'revisar').map(r => r.code).join(', ')) + '.');
    if (S.compras.length && P && P.rows.some(r => !r.prov)) av.push(`${P.rows.filter(r => !r.prov).length} bobinas sin historial de OC: asigna su proveedor en la pantalla de pedido.`);
    const campos = CFG_CAMPOS.map(([t, L]) => `<div class="pl-cfg-g"><h4>${t}</h4>${L.map(([k, l, st]) => `<label class="pl-cfg"><span>${l}</span><input class="pl-in" type="number" step="${st}" data-act="cfg" data-v="${k}" value="${S.cfg[k]}"></label>`).join('')}${t === 'Vasos' ? `<label class="pl-cfg"><span>Aplicar la corrida mínima también a vasos «por pedido»</span><input type="checkbox" data-act="cfgChk" data-v="corridaEnA"${S.cfg.corridaEnA ? ' checked' : ''}></label>` : ''}</div>`).join('');
    return `<div class="pl-card"><div class="pl-card-h"><b>Estado de los datos</b></div><table class="pl-t pl-t-s"><colgroup><col style="width:44px"><col style="width:42%"><col></colgroup><tbody>${estado}</tbody></table>${av.length ? `<div class="pl-avisos"><h4>Avisos</h4><ul>${av.map(a => `<li>${a}</li>`).join('')}</ul></div>` : ''}</div>
${tarjetaMigra()}
<div class="pl-card"><div class="pl-card-h"><div><b>Supuestos</b><div class="pl-mini">Los supuestos, los archivos cargados, las migraciones y los proveedores elegidos se guardan solo en este navegador. Otra persona puede tener valores distintos y ver otras cantidades sugeridas.</div></div><div class="pl-acts"><button class="pl-btn" data-act="cfgReset">Restablecer valores</button></div></div><div class="pl-cfg-grid">${campos}</div>
<div class="pl-reglas"><h4>Reglas que usa el cálculo</h4><ul>
<li><b>Demanda:</b> la mayor entre pronóstico 2027 (P), histórico real con migraciones (H) y esperado de la tabla de parámetros (E); se anota cuál ganó. Un esperado de 0 en un código Activo no lo anula; los Descontinuados sí quedan fuera.</li>
<li><b>Papel:</b> se planea por tipo de vaso y capa de papel (8oz SW, 12/16oz DW, fondos, etc.), en kg. Las bobinas de un mismo tipo de vaso son equivalentes entre proveedores: su stock, sus OC y su demanda se suman, y la fuente más alta (P, H o E) se elige sobre el total. Se pide el día en que, sin pedido, el papel proyectado al llegar (hoy + lead time SAP + colchón) quedaría bajo el piso; el pedido sube el papel a la meta al llegar y se reparte entre los anchos según su consumo. Una bobina sin consumo solo suma si es del mismo ancho que una con consumo. Las OC abiertas cuentan en su fecha esperada.</li>
<li><b>Toneladas:</b> ancho × (gramaje + PE) × metros, con los datos de la descripción de cada bobina.</li>
<li><b>Vasos B (mensual regular y estacional):</b> piso y meta en meses de demanda; los genéricos nunca bajan del mínimo en vasos. Los pedidos de clientes no se suman al pronóstico: cuenta el mayor de los dos; la deuda vencida siempre se resta.</li>
<li><b>Vasos A (por pedido y sin patrón):</b> se produce deuda + entregas próximas − stock − producción en proceso. Siempre se usa el stock físico, no el «disponible».</li>
<li><b>Cantidades:</b> redondeadas a caja completa; la corrida mínima se aplica a B y, si lo activas, a A (si no, solo se marca el excedente).</li></ul></div></div>`;
  }

  // ---------------------------------------------------------------- render / eventos
  const TABS = [['papel', 'Papel'], ['pedido', 'Pedido a proveedor'], ['prod', 'Producción'], ['datos', 'Datos y supuestos'], ['legacy', 'Detalle anterior']];
  function badge(k) {
    const P = S.papel, R = S.prod;
    if (k === 'papel' && P) { const n = P.filas.filter(f => !f.sinDemanda && f.acc === 'ya').length + P.rows.filter(r => !r.fila && r.acc === 'ya').length; return n ? `<span class="pl-nb crit">${n}</span>` : ''; }
    if (k === 'pedido' && P) { const n = lineasPedido().length; return n ? `<span class="pl-nb">${n}</span>` : ''; }
    if (k === 'prod' && R) { const n = R.rows.filter(r => r.est === 'vencido' || r.est === 'ya').length; return n ? `<span class="pl-nb crit">${n}</span>` : ''; }
    return '';
  }
  function render() {
    if (!S.root) return;
    const act = document.activeElement, memo = act && act.dataset && act.dataset.act ? { a: act.dataset.act, v: act.dataset.v, s: act.selectionStart } : null;
    const nav = $('plNav'); if (nav) nav.innerHTML = TABS.filter(([k]) => k !== 'legacy' || S.legacy).map(([k, l]) => `<button class="pl-nt${S.ui.tab === k ? ' on' : ''}" data-act="goTab" data-v="${k}">${l}${badge(k)}</button>`).join('');
    TABS.forEach(([k]) => { const p = $('plPane-' + k); if (p) p.classList.toggle('on', S.ui.tab === k); });
    try {
      if (S.ui.tab === 'papel') $('plPane-papel').innerHTML = vistaPapel();
      else if (S.ui.tab === 'pedido') $('plPane-pedido').innerHTML = vistaPedido();
      else if (S.ui.tab === 'prod') $('plPane-prod').innerHTML = vistaProd();
      else if (S.ui.tab === 'datos') $('plDatosDyn').innerHTML = vistaDatos();
    } catch (e) { console.error(e); const p = $('plPane-' + S.ui.tab); if (p && S.ui.tab !== 'datos') p.innerHTML = '<div class="pl-vacio">Error al calcular la vista: ' + esc(e.message) + '</div>'; }
    if (memo) { const el = [...S.root.querySelectorAll('[data-act="' + memo.a + '"]')].find(e => (e.dataset.v || '') === (memo.v || '')); if (el && el.classList.contains('pl-busca')) { el.focus(); try { el.setSelectionRange(memo.s, memo.s); } catch (e) { /* tipo sin selección */ } } }
  }
  function manejar(ev) {
    const el = ev.target.closest('[data-act]'); if (!el) return;
    const a = el.dataset.act, v = el.dataset.v, tipo = ev.type;
    const soloClick = ['goTab', 'papelTab', 'papelAbre', 'pedProv', 'pedQuita', 'pedAgrega', 'pedCompleta', 'pedXlsx', 'pedCob', 'migraAdd', 'migraDel', 'pedReset', 'prodTab', 'prodGrupo', 'prodSub', 'prodAbre', 'planToggle', 'planSugeridos', 'planSugeridosPronto', 'planVacia', 'planCopia', 'planXlsx', 'cfgReset'];
    if (tipo === 'click' && soloClick.includes(a)) {
      if (el.tagName === 'BUTTON' && el.disabled) return;
      switch (a) {
        case 'goTab': S.ui.tab = v; break;
        case 'papelTab': S.ui.papelTab = v; S.ui.papelAbre = null; break;
        case 'papelAbre': S.ui.papelAbre = S.ui.papelAbre === v ? null : v; break;
        case 'pedProv': S.ui.pedProv = v; break;
        case 'pedQuita': S.ped.incl[v] = false; delete S.ped.manual[v]; break;
        case 'pedAgrega': { const s = $('plAddSel'); if (s && s.value) { S.ped.incl[s.value] = true; delete S.ped.manual[s.value]; const r = S.papel.rows.find(x => x.code === s.value); if (r) S.ui.pedProv = provEfectivo(r); } break; }
        case 'pedCompleta': {
          const LL = lineasPedido().filter(l => l.prov === S.ui.pedProv && l.t !== null); if (!LL.length) break;
          const mayor = arr => arr.reduce((m, l) => l.r.D > m.r.D ? l : m, arr[0]);
          const suma = arr => arr.reduce((a, l) => a + l.t, 0);
          const sube = (l, extra) => { S.ped.manual[l.r.code] = Math.round((l.t + extra) * 10) / 10; l.t += extra; };
          if (S.ui.pedProv === 'Magna') {
            gruposMagna(LL).forEach(g => { if (g.t < S.cfg.magnaMinTon - 0.05) sube(mayor(g.lineas), S.cfg.magnaMinTon - g.t); });
            const f2 = S.cfg.magnaPedidoTon - suma(LL); if (f2 > 0) sube(mayor(LL), f2);
          } else {
            const falta = S.cfg.chinaMinTon - suma(LL); if (falta > 0) sube(mayor(LL), falta);
          }
          break;
        }
        case 'migraAdd': { const de = $('plMigDe'), a = $('plMigA'); if (de && a && de.value && a.value && de.value !== a.value) { S.migra[de.value] = a.value; guardarMigra(); recalcular(); } return; }
        case 'migraDel': delete S.migra[v]; guardarMigra(); recalcular(); return;
        case 'pedXlsx': exportarPedido(v); return;
        case 'pedCob': exportarCobertura(); return;
        case 'pedReset': S.ped = { manual: {}, incl: {}, prov: {}, swap: {}, ref: S.ped.ref }; break;
        case 'prodTab': S.ui.prodTab = v; S.ui.prodAbre = null; break;
        case 'prodGrupo': S.ui.prodGrupo = v; break;
        case 'prodSub': S.ui.prodSub = v; break;
        case 'prodAbre': if (ev.target.closest('button,input,label')) return; S.ui.prodAbre = S.ui.prodAbre === v ? null : v; break;
        case 'planToggle': { const rec = S.prod.rows.find(r => r.code === v); if (S.plan.items[v]) delete S.plan.items[v]; else if (rec) S.plan.items[v] = itemPlanDefault(rec); break; }
        case 'planSugeridos': agregarSugeridos(false); break;
        case 'planSugeridosPronto': agregarSugeridos(true); break;
        case 'planVacia': S.plan.items = {}; break;
        case 'planCopia': copiarPlan(); return;
        case 'planXlsx': exportarPlan(); return;
        case 'cfgReset': S.cfg = Object.assign({}, CFG_DEF); guardarCfg(); recalcular(); return;
      }
      render(); return;
    }
    if (tipo === 'input' && (a === 'papelBusca' || a === 'prodBusca')) { if (a === 'papelBusca') S.ui.papelBusca = el.value; else S.ui.prodBusca = el.value; render(); return; }
    if (tipo === 'change') {
      switch (a) {
        case 'pedQty': { const x = num(el.value); if (x === null || x < 0) delete S.ped.manual[v]; else S.ped.manual[v] = x; break; }
        case 'pedProvLinea': cambiarProveedorLinea(v, el.value); break;
        case 'filaProv': S.provFila[v] = el.value; guardarProvFila(); recalcular(); return;
        case 'asigna': if (el.value) S.asigna[v] = el.value; else delete S.asigna[v]; guardarMigra(); recalcular(); return;
        case 'pedRef': S.ped.ref = el.value; return;
        case 'exclPed': if (el.checked) delete S.excluidos[v]; else S.excluidos[v] = true; recalcular(); return;
        case 'planCajas': { const x = num(el.value); if (S.plan.items[v] && x !== null && x >= 0) S.plan.items[v].cajas = Math.round(x); break; }
        case 'planFecha': if (S.plan.items[v]) S.plan.items[v].fecha = el.value; break;
        case 'planMaq': if (S.plan.items[v]) S.plan.items[v].maq = el.value; return;
        case 'planNota': if (S.plan.items[v]) S.plan.items[v].nota = el.value; return;
        case 'cfg': { const x = num(el.value); if (x !== null && x >= 0) { S.cfg[v] = x; guardarCfg(); recalcular(); } return; }
        case 'cfgChk': S.cfg[v] = el.checked; guardarCfg(); recalcular(); return;
        default: return;
      }
      render();
    }
  }

  // Monta las pantallas en "root"; dataEl = bloque de cargas del dashboard (se mueve a Datos y supuestos)
  // y legacyEl = el dashboard anterior completo (se deja en «Detalle anterior»).
  function mount(root, opts) {
    opts = opts || {};
    S.root = root; S.legacy = opts.legacyEl || null;
    root.classList.add('pl-app');
    root.innerHTML = `<div class="pl-nav" id="plNav"></div>
<div class="pl-pane on" id="plPane-papel"></div><div class="pl-pane" id="plPane-pedido"></div><div class="pl-pane" id="plPane-prod"></div>
<div class="pl-pane" id="plPane-datos"><div id="plDataSlot"></div><div id="plDatosDyn"></div></div><div class="pl-pane" id="plPane-legacy"></div>`;
    if (opts.dataEl) $('plDataSlot').appendChild(opts.dataEl);
    if (opts.legacyEl) $('plPane-legacy').appendChild(opts.legacyEl);
    root.addEventListener('click', manejar); root.addEventListener('change', manejar); root.addEventListener('input', manejar);
    recalcular();
  }
  function setTab(t) { S.ui.tab = t; render(); }

  return { mount, setComprasRows, setStockPTRows, setPedidosRows, setProdAbiertaRows, notificarBase, recalcular, setTab, _S: S };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = StatusMPPlan;
}
