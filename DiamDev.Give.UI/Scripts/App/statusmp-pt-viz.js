// =============================================================================
// Status MP — panel de PT Vasos Papel (ventas/consumo real + stock +
// cobertura). Primera pestaña de producto terminado del dashboard, pensada
// para poder copiarse tal cual a PT VASOS (156) / PT VASOS FOAM (157) más
// adelante, per el pedido original de Luigi.
//
// IMPORTANTE — a diferencia del panel de Compras MP y del de Stock/Runway de
// bobinas (ambos ya confirmados con datos reales), este panel corre sobre
// consumo_pt_vasos_papel.sql y stock_pt_vasos_papel.sql, que TODAVÍA NO SE
// HAN VALIDADO contra un export real (ver el aviso "pending-note" en la
// vista). Trátalo como un primer borrador funcional, no como cifras
// definitivas, hasta que se confirme.
// =============================================================================

const PTVasosViz = (() => {
  const $ = id => document.getElementById(id);
  const fmt = (n) => (n === null || n === undefined || isNaN(n)) ? '—' : Math.round(n).toLocaleString('es-GT');
  const fmt1 = (n) => (n === null || n === undefined || isNaN(n)) ? '—' : n.toLocaleString('es-GT', { maximumFractionDigits: 1 });
  const compact = (n) => {
    if (n === null || n === undefined || isNaN(n)) return '—';
    if (Math.abs(n) >= 1e6) return (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return (n / 1e3).toFixed(1) + 'K';
    return Math.round(n).toString();
  };
  function escapeHtml(s) { const d = document.createElement('div'); d.textContent = s == null ? '' : String(s); return d.innerHTML; }
  function cssVar(name) { const v = getComputedStyle(document.querySelector('.viz-root')).getPropertyValue(name).trim(); return v || '#2a78d6'; }
  function showTip(x, y, html) {
    const tip = $('tooltip'); tip.innerHTML = html; tip.classList.add('show');
    const rect = tip.getBoundingClientRect();
    let left = x + 14, top = y - rect.height / 2;
    if (left + rect.width > window.innerWidth - 8) left = x - rect.width - 14;
    top = Math.max(8, Math.min(top, window.innerHeight - rect.height - 8));
    tip.style.left = left + 'px'; tip.style.top = top + 'px';
  }
  function hideTip() { $('tooltip').classList.remove('show'); }

  function normalizeFechaToISO(v) {
    if (v === null || v === undefined || v === '') return null;
    const s = String(v).trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
    const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    const d = new Date(s);
    return isNaN(d) ? null : d.toISOString().slice(0, 10);
  }
  // Meses calendario entre dos fechas ISO. Se leen como texto: new Date('2026-01-01') es
  // medianoche UTC y en Guatemala caería en diciembre.
  function monthsBetween(isoStart, isoEnd) {
    const [y1, m1] = isoStart.split('-').map(Number), [y2, m2] = isoEnd.split('-').map(Number);
    return (y2 - y1) * 12 + (m2 - m1);
  }
  // Duración en meses de la ventana consultada, con fracción. Contar los meses calendario
  // que toca (13 para «hace un año a hoy») bajaba todos los promedios mensuales un 8 %.
  function mesesDeVentana(desde, hasta) {
    return Math.max(1, monthsBetween(desde, hasta) + (Number(hasta.slice(8, 10)) - Number(desde.slice(8, 10))) / 30.4375);
  }

  function lineChart(container, points, opts) {
    opts = opts || {};
    const width = container.clientWidth || 600, height = opts.height || 220;
    const leftPad = 46, rightPad = 12, topPad = 16, botPad = 30;
    if (!points.length) { container.innerHTML = '<div class="empty-state">Sin datos para mostrar.</div>'; return; }
    const plotW = width - leftPad - rightPad, plotH = height - topPad - botPad;
    const maxVal = Math.max(...points.map(p => p.value), 1) * 1.12;
    const x = i => points.length > 1 ? leftPad + (i / (points.length - 1)) * plotW : leftPad + plotW / 2;
    const y = v => topPad + plotH - (v / maxVal) * plotH;
    const ticks = 4;
    let gridSvg = '';
    for (let t = 0; t <= ticks; t++) {
      const v = (maxVal / ticks) * t, yy = y(v);
      gridSvg += `<line class="grid-line" x1="${leftPad}" x2="${width - rightPad}" y1="${yy}" y2="${yy}"></line>`;
      gridSvg += `<text class="axis-label" x="${leftPad - 8}" y="${yy + 3}" text-anchor="end">${compact(v)}</text>`;
    }
    let path = '';
    points.forEach((p, i) => { path += (i === 0 ? 'M' : 'L') + x(i) + ' ' + y(p.value) + ' '; });
    const step = Math.max(1, Math.ceil(points.length / 8));
    let labels = '';
    points.forEach((p, i) => { if (i % step === 0 || i === points.length - 1) labels += `<text class="axis-label" x="${x(i)}" y="${height - 6}" text-anchor="middle">${p.month}</text>`; });
    let dots = '';
    points.forEach((p, i) => {
      dots += `<circle cx="${x(i)}" cy="${y(p.value)}" r="4" fill="${cssVar('--series-1')}" stroke="${cssVar('--series-1')}" stroke-width="2"></circle>`;
      dots += `<rect data-idx="${i}" x="${x(i) - 12}" y="${topPad}" width="24" height="${plotH}" fill="transparent" class="hit-col"></rect>`;
    });
    container.innerHTML = `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
      ${gridSvg}
      <path d="${path}" fill="none" stroke="${cssVar('--series-1')}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"></path>
      ${dots}${labels}
      <line class="axis-line" x1="${leftPad}" x2="${width - rightPad}" y1="${topPad + plotH}" y2="${topPad + plotH}"></line>
    </svg>`;
    container.querySelectorAll('.hit-col').forEach(el => {
      const p = points[+el.dataset.idx];
      el.addEventListener('pointermove', (e) => showTip(e.clientX, e.clientY, `<div class="t-title">${p.month}</div><div class="t-row"><span>Unidades vendidas</span><span class="t-val">${fmt(p.value)}</span></div>`));
      el.addEventListener('pointerleave', hideTip);
    });
  }

  function horizontalBarChart(container, items, opts) {
    opts = opts || {};
    const width = container.clientWidth || 600, barH = opts.barH || 18, gap = opts.gap || 10, leftPad = opts.leftPad || 150, rightPad = 70, topPad = 8;
    if (!items.length) { container.innerHTML = '<div class="empty-state">Sin datos para mostrar.</div>'; return; }
    const maxVal = Math.max(...items.map(i => i.value), 1);
    const plotW = width - leftPad - rightPad;
    const height = topPad * 2 + items.length * (barH + gap) - gap;
    let svg = `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`;
    items.forEach((it, i) => {
      const y = topPad + i * (barH + gap);
      const w = Math.max(2, (it.value / maxVal) * plotW);
      svg += `<g class="bar-hit" data-idx="${i}">
        <text x="${leftPad - 10}" y="${y + barH / 2 + 4}" text-anchor="end" class="cat-label">${escapeHtml(it.label)}</text>
        <rect class="bar" x="${leftPad}" y="${y}" width="${w}" height="${barH}" rx="4" fill="${it.color || cssVar('--series-1')}"></rect>
        <text x="${leftPad + w + 8}" y="${y + barH / 2 + 4}" class="value-label">${it.valueLabel || compact(it.value)}</text>
        <rect x="${leftPad}" y="${y}" width="${plotW}" height="${barH}" fill="transparent"></rect>
      </g>`;
    });
    svg += `</svg>`;
    container.innerHTML = svg;
    container.querySelectorAll('.bar-hit').forEach(g => {
      const it = items[+g.dataset.idx];
      g.addEventListener('pointermove', (e) => showTip(e.clientX, e.clientY, `<div class="t-title">${escapeHtml(it.label)}</div>${it.tooltip || ''}`));
      g.addEventListener('pointerleave', hideTip);
    });
  }

  function sortRows(rows, key, dir) {
    if (!key) return rows;
    return [...rows].sort((a, b) => {
      let av = a[key], bv = b[key];
      if (typeof av === 'string') { av = av.toLowerCase(); bv = (bv || '').toLowerCase(); }
      if (av == null && bv == null) return 0;
      if (av == null) return 1;
      if (bv == null) return -1;
      if (av < bv) return -1 * dir;
      if (av > bv) return 1 * dir;
      return 0;
    });
  }
  function makeTable(tableEl, rowCountEl, columns, opts) {
    opts = opts || {};
    const tbody = tableEl.querySelector('tbody');
    const heads = tableEl.querySelectorAll('thead th');
    function render(rows) {
      tbody.innerHTML = '';
      const shown = rows.slice(0, opts.maxRows || 500);
      shown.forEach(r => {
        const tr = document.createElement('tr');
        if (opts.rowClass) { const cls = opts.rowClass(r); if (cls) tr.className = cls; }
        columns.forEach(c => {
          const td = document.createElement('td');
          if (c.num) td.className = 'num';
          if (c.html) td.innerHTML = c.html(r);
          else td.textContent = c.render ? c.render(r) : (r[c.key] ?? '');
          tr.appendChild(td);
        });
        tbody.appendChild(tr);
      });
      if (rowCountEl) rowCountEl.textContent = rows.length ? `Mostrando ${shown.length.toLocaleString('es-GT')} de ${rows.length.toLocaleString('es-GT')} filas` : 'Sin filas.';
    }
    heads.forEach(th => th.addEventListener('click', () => {
      opts.onSort && opts.onSort(th.dataset.key);
      heads.forEach(h => h.querySelector('.sort-arrow') && h.querySelector('.sort-arrow').remove());
      const arrow = document.createElement('span'); arrow.className = 'sort-arrow';
      arrow.textContent = opts.getSortDir ? (opts.getSortDir() === 1 ? '▲' : '▼') : '▼';
      th.appendChild(arrow);
    }));
    return { render };
  }

  const STALE_MONTHS = 2, CRITICAL_MONTHS = 1, WARNING_MONTHS = 3;
  const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

  // Mismo parser que en statusmp-mp-stock-viz.js (duplicado a propósito —
  // cada panel es un módulo independiente, ver makeTable más arriba) para
  // leer tipo+tamaño de vaso directamente de la descripción real de SAP.
  // Ver el comentario largo en statusmp-mp-stock-viz.js para el detalle de
  // por qué el patrón es "TIPO EN ESPAÑOL + [BOCA ANCHA] + NN OZ" y no las
  // abreviaturas DW/SW/CC (esas nunca aparecen literalmente en SAP).
  const TIPO_MAP = { 'DOBLE PARED': 'DW', 'BEBIDA FRIA': 'CC', 'PARED SIMPLE': 'SW' };
  function parseCupTipoTamaño(desc) {
    const s = String(desc || '').replace(/\s+/g, ' ');
    const m = s.match(/(DOBLE\s+PARED|BEBIDA\s+FRIA|PARED\s+SIMPLE)\s+(?:(BOCA\s+ANCHA)\s+)?(\d{1,2})\s*OZ\b/i);
    if (!m) return null;
    const tipoRaw = m[1].toUpperCase();
    const tipoCod = TIPO_MAP[tipoRaw] || tipoRaw;
    const tipoFinal = m[2] ? tipoCod + '-BA' : tipoCod;
    return { tamaño: m[3], tipo: tipoFinal, label: `${m[3]}oz ${tipoFinal}` };
  }
  // Marcadores de estado que SAP ya trae como prefijo literal en la
  // descripción de items PT descontinuados/duplicados — confirmado por
  // Luigi (2026-09-12) a partir del listado real de items PT. "(TRANSICION)"
  // agregado 2026-09-14 (mismo marcador que ahora también usa en bobinas MP
  // -- ver statusmp-mp-stock-viz.js) por si algún día aparece en items PT
  // también, aunque el caso real que describió Luigi fue en bobinas.
  function parseEstadoPT(desc) {
    const s = String(desc || '');
    if (/^\s*\(DESCONTINUADO\)/i.test(s)) return 'DESCONTINUADO';
    if (/^\s*\(DUPLICADO\)/i.test(s)) return 'DUPLICADO';
    if (/^\s*\(TRANSICION\)/i.test(s)) return 'TRANSICION';
    return null;
  }

  let consumoRaw = [];
  let stockRaw = [];
  let items = [];
  let sort = { key: 'coberturaMeses', dir: 1 };
  let tableApi = null;
  let lastRows = [];

  // SAP arrancó en julio de 2024: un rango que empiece antes no tiene ventas que promediar.
  const INICIO_SAP = '2024-07-01';
  let ventana = null;
  // rango = { desde, hasta } de la consulta; sin él se usan las fechas de los datos.
  function setConsumoData(rows, rango) {
    ventana = rango && rango.hasta > INICIO_SAP
      ? { desde: rango.desde > INICIO_SAP ? rango.desde : INICIO_SAP, hasta: rango.hasta } : null;
    consumoRaw = (Array.isArray(rows) ? rows : []).map(r => ({
      fecha: normalizeFechaToISO(r.FechaFactura), item: r.ItemCode, desc: r.Descripcion,
      familia: r.Familia, cantidad: +r.CantidadFacturada || 0, total: +r.TotalLinea || 0,
    })).filter(r => r.fecha && r.item);
    recompute();
  }
  function setStockData(rows) {
    stockRaw = (Array.isArray(rows) ? rows : []).map(r => ({
      item: r.ItemCode, desc: r.Descripcion, unidad: r.UnidadInventario, familia: r.Familia,
      stockActual: +r.StockActual || 0, comprometido: +r.Comprometido || 0,
      enPedido: +r.EnPedidoDeCompra || 0, stockDisponible: +r.StockDisponibleAprox || 0,
    }));
    recompute();
  }

  function recompute() {
    items = [];
    // Nota: si todavía falta uno de los dos archivos (p.ej. en local.html,
    // donde pueden cargarse en cualquier orden), igual se llama render() al
    // final — la tendencia de ventas puede mostrarse aunque el stock no se
    // haya cargado todavía, y viceversa la tabla queda vacía hasta que
    // ambos estén presentes.
    if (!stockRaw.length) { window.__ptVasosWindow = null; render(); return; }

    const dates = consumoRaw.map(r => r.fecha).sort();
    const windowStart = ventana ? ventana.desde : dates[0], windowEnd = ventana ? ventana.hasta : dates[dates.length - 1];
    const monthsCovered = dates.length ? mesesDeVentana(windowStart, windowEnd) : 1;

    const byItem = new Map();
    consumoRaw.forEach(r => {
      if (!byItem.has(r.item)) byItem.set(r.item, { total: 0, lastSale: r.fecha, desc: r.desc });
      const a = byItem.get(r.item);
      a.total += r.cantidad;
      if (r.fecha > a.lastSale) a.lastSale = r.fecha;
    });

    items = stockRaw.map(s => {
      const sales = byItem.get(s.item);
      const monthlyRate = sales ? sales.total / monthsCovered : 0;
      const lastSale = sales ? sales.lastSale : null;
      const monthsSinceLastSale = lastSale ? monthsBetween(lastSale, windowEnd) : null;
      const isStale = !sales || monthsSinceLastSale > STALE_MONTHS;
      let coberturaMeses = null;
      if (monthlyRate > 0) coberturaMeses = s.stockDisponible <= 0 ? 0 : s.stockDisponible / monthlyRate;

      let status, statusLabel;
      if (!sales) { status = 'sin-consumo'; statusLabel = 'Sin ventas en la ventana analizada'; }
      else if (isStale) { status = 'stale'; statusLabel = `Sin ventas hace ${monthsSinceLastSale} meses`; }
      else if (coberturaMeses === null) { status = 'sin-datos'; statusLabel = 'Sin datos suficientes'; }
      else if (coberturaMeses <= CRITICAL_MONTHS) { status = 'critical'; statusLabel = 'Crítico'; }
      else if (coberturaMeses <= WARNING_MONTHS) { status = 'warning'; statusLabel = 'Alerta'; }
      else { status = 'good'; statusLabel = 'OK'; }

      const desc = s.desc || (sales && sales.desc) || '';
      return {
        item: s.item, desc, unidad: s.unidad,
        stockActual: s.stockActual, stockDisponible: s.stockDisponible,
        monthlyRate, coberturaMeses, lastSale, status, statusLabel,
        grupo: parseCupTipoTamaño(desc),
        estado: parseEstadoPT(desc),
      };
    });

    window.__ptVasosWindow = consumoRaw.length ? { windowStart, windowEnd, monthsCovered } : null;
    render();
  }

  function badgeClass(status) {
    if (status === 'critical') return 'badge-critical';
    if (status === 'warning') return 'badge-warning';
    if (status === 'good') return 'badge-good';
    return 'badge-neutral';
  }

  function renderKpis() {
    const row = $('kpiRowPT');
    if (!row) return;
    row.innerHTML = '';
    const active = items.filter(m => m.status !== 'sin-consumo' && m.status !== 'stale');
    const critical = active.filter(m => m.status === 'critical');
    const warning = active.filter(m => m.status === 'warning');
    const totalVendido = consumoRaw.reduce((a, r) => a + r.cantidad, 0);
    const w = window.__ptVasosWindow;
    const tiles = [
      { label: 'Items PT con venta reciente', value: fmt(active.length), sub: `de ${items.length} items con stock` },
      { label: 'Críticos (≤1 mes cobertura)', value: fmt(critical.length), sub: 'venta reciente + poco o nada de stock', cls: critical.length ? 'tile-critical' : '' },
      { label: 'En alerta (≤3 meses cobertura)', value: fmt(warning.length), sub: 'candidatos a producir pronto', cls: warning.length ? 'tile-warning' : '' },
      { label: 'Unidades vendidas (ventana)', value: compact(totalVendido), sub: w ? `${w.windowStart} a ${w.windowEnd} (${Math.round(w.monthsCovered * 10) / 10} meses)` : '—' },
    ];
    tiles.forEach(t => {
      const d = document.createElement('div');
      d.className = 'stat-tile' + (t.cls ? ' ' + t.cls : '');
      d.innerHTML = '<div class="stat-label"></div><div class="stat-value"></div><div class="stat-sub"></div>';
      d.querySelector('.stat-label').textContent = t.label;
      d.querySelector('.stat-value').textContent = t.value;
      d.querySelector('.stat-sub').textContent = t.sub;
      row.appendChild(d);
    });
  }

  function renderTrend() {
    const container = $('ptTrendChart');
    if (!container) return;
    const agg = new Map();
    consumoRaw.forEach(r => {
      const key = r.fecha.slice(0, 7);
      agg.set(key, (agg.get(key) || 0) + r.cantidad);
    });
    const keys = [...agg.keys()].sort();
    const points = keys.map(k => {
      const [y, m] = k.split('-').map(Number);
      return { month: `${MESES[m - 1]} ${String(y).slice(2)}`, value: agg.get(k) };
    });
    lineChart(container, points, { height: 220 });
  }

  function renderCoberturaChart() {
    const container = $('ptCoberturaChart');
    if (!container) return;
    const ranked = items.filter(m => m.status !== 'sin-consumo' && m.status !== 'stale' && m.coberturaMeses !== null)
      .sort((a, b) => a.coberturaMeses - b.coberturaMeses).slice(0, 20);
    const colorFor = (m) => m.status === 'critical' ? cssVar('--critical') : m.status === 'warning' ? cssVar('--warning') : cssVar('--good');
    const bars = ranked.map(m => ({
      label: m.item, value: Math.min(m.coberturaMeses, 24),
      valueLabel: m.coberturaMeses >= 24 ? '24+ m' : fmt1(m.coberturaMeses) + ' m',
      color: colorFor(m),
      tooltip: `<div class="t-row"><span>${escapeHtml(m.desc)}</span></div><div class="t-row"><span>Cobertura</span><span class="t-val">${fmt1(m.coberturaMeses)} meses</span></div><div class="t-row"><span>Stock disponible</span><span class="t-val">${fmt(m.stockDisponible)}</span></div><div class="t-row"><span>Venta mensual prom.</span><span class="t-val">${fmt(m.monthlyRate)}</span></div>`,
    }));
    horizontalBarChart(container, bars, { barH: 18, gap: 10 });
  }

  function renderTable() {
    const tableEl = $('ptStockTable');
    if (!tableEl) return;
    if (!tableApi) {
      tableApi = makeTable(tableEl, $('ptStockRowCount'), [
        { key: 'item' },
        { key: 'desc', html: r => escapeHtml(r.desc) + (r.estado ? ` <span class="badge ${r.estado === 'TRANSICION' ? 'badge-warning' : 'badge-neutral'}">${r.estado}</span>` : '') },
        { key: 'tipoTamaño', render: r => r.grupo ? r.grupo.label : '—' },
        { key: 'stockDisponible', num: true, render: r => fmt(r.stockDisponible) },
        { key: 'monthlyRate', num: true, render: r => r.monthlyRate ? fmt(r.monthlyRate) : '—' },
        { key: 'coberturaMeses', num: true, render: r => r.coberturaMeses === null ? '—' : fmt1(r.coberturaMeses) },
        { key: 'lastSale', render: r => r.lastSale || '—' },
        { key: 'statusLabel', html: r => `<span class="badge ${badgeClass(r.status)}">${escapeHtml(r.statusLabel)}</span>` },
      ], {
        maxRows: 500,
        rowClass: r => r.estado ? 'pt-row-' + r.estado.toLowerCase() : '',
        onSort: (key) => { sort = { key, dir: sort.key === key ? -sort.dir : 1 }; renderTable(); },
        getSortDir: () => sort.dir,
      });
    }
    const searchEl = $('ptSearch');
    const q = searchEl ? searchEl.value.trim().toLowerCase() : '';
    const hideDiscontinuedEl = $('ptHideDiscontinued');
    const hideDiscontinued = hideDiscontinuedEl ? hideDiscontinuedEl.checked : false;
    let rows = items;
    // TRANSICION se queda visible aunque el toggle esté activo -- a
    // diferencia de DESCONTINUADO/DUPLICADO, todavía es un item vigente
    // (tiene stock, se sigue usando) que solo está en proceso de
    // migrarse a otro material; ocultarlo sería contraproducente.
    if (hideDiscontinued) rows = rows.filter(r => !r.estado || r.estado === 'TRANSICION');
    if (q) rows = rows.filter(r => (r.item || '').toLowerCase().includes(q) || (r.desc || '').toLowerCase().includes(q));
    lastRows = sortRows(rows, sort.key, sort.dir);
    tableApi.render(lastRows);
  }

  // Exportar a Excel -- pedido por Luigi 2026-09-14 ("como en otros
  // dashboards, un botón para descargar cada tabla"). Exporta exactamente
  // lo que se ve en pantalla ahora mismo (con la búsqueda, el filtro de
  // descontinuados y el orden vigentes).
  function exportToExcel() {
    if (typeof XLSX === 'undefined') { alert('La librería de exportación a Excel no cargó.'); return; }
    if (!lastRows.length) { alert('No hay filas para exportar con los filtros actuales.'); return; }
    const data = lastRows.map(r => ({
      'Item': r.item, 'Descripción': r.desc, 'Tipo/tamaño': r.grupo ? r.grupo.label : '',
      'Stock disponible': r.stockDisponible, 'Venta mensual prom.': r.monthlyRate,
      'Meses de cobertura': r.coberturaMeses === null ? '' : r.coberturaMeses,
      'Última venta': r.lastSale || '', 'Estado': r.statusLabel, 'Ciclo de vida': r.estado || '',
    }));
    const ws = XLSX.utils.json_to_sheet(data);
    ws['!cols'] = Object.keys(data[0]).map(k => ({ wch: Math.max(10, Math.min(40, k.length + 4)) }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'PT Vasos Papel');
    const now = new Date(); const pad = n => String(n).padStart(2, '0');
    XLSX.writeFile(wb, `PTVasosPapel_${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}.xlsx`);
  }

  function render() {
    if (!$('kpiRowPT')) return;
    renderKpis();
    renderTrend();
    renderCoberturaChart();
    renderTable();
  }

  function init() {
    if ($('ptSearch')) $('ptSearch').addEventListener('input', renderTable);
    if ($('ptHideDiscontinued')) $('ptHideDiscontinued').addEventListener('change', renderTable);
    if ($('btnExportPT')) $('btnExportPT').addEventListener('click', exportToExcel);
  }

  return { setConsumoData, setStockData, init, render, __test: { mesesDeVentana, items: () => items } };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = PTVasosViz;
}
