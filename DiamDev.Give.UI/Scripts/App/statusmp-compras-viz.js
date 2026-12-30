// =============================================================================
// Status MP — panel de Órdenes de Compra de Materia Prima (bobinas de papel).
//
// Fuente: ordenes_compra_mp.sql (OPOR/POR1 + OCRD), confirmado poblado el
// 2026-09-12 para los 7 proveedores de "Ordenes MP - Status.xlsx" (ver
// data_dictionary.md). Reemplaza la captura manual de esas pestañas por
// líneas reales de orden de compra en SAP.
//
// AGRUPACIÓN POR "Marca" (2026-09-17, pedido por Luigi): el filtro/chip de
// este panel ya NO usa un nombre corto de proveedor mantenido a mano
// (CASE WHEN CardName = '...' THEN '...', uno por proveedor -- lo que había
// hasta el 2026-09-16). En vez de eso, se lee la "Marca" directo de la
// descripción del item (parseMarca, mismo regex que ya usa
// statusmp-mp-stock-viz.js para Ancho/Gramaje/Marca en el panel de Stock) --
// si aparece un molino nuevo en una descripción, el chip aparece solo, sin
// tocar código. CardCode/CardName siguen viniendo en cada fila (columna
// "Proveedor (SAP)") como la fuente de verdad real del proveedor -- Marca es
// solo una forma de agrupar visualmente, no reemplaza esa columna.
// =============================================================================

const ComprasMPViz = (() => {
  const $ = id => document.getElementById(id);

  const fmt = (n) => (n === null || n === undefined || isNaN(n)) ? '—' : Math.round(n).toLocaleString('es-GT');
  const fmt1 = (n) => (n === null || n === undefined || isNaN(n)) ? '—' : n.toLocaleString('es-GT', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const compact = (n) => {
    if (n === null || n === undefined || isNaN(n)) return '—';
    if (Math.abs(n) >= 1e6) return (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return (n / 1e3).toFixed(1) + 'K';
    return Math.round(n).toString();
  };
  function escapeHtml(s) {
    const d = document.createElement('div');
    d.textContent = s == null ? '' : String(s);
    return d.innerHTML;
  }
  function cssVar(name) {
    const v = getComputedStyle(document.querySelector('.viz-root')).getPropertyValue(name).trim();
    return v || '#2a78d6';
  }
  function showTip(x, y, html) {
    const tip = $('tooltip');
    tip.innerHTML = html;
    tip.classList.add('show');
    const rect = tip.getBoundingClientRect();
    let left = x + 14, top = y - rect.height / 2;
    if (left + rect.width > window.innerWidth - 8) left = x - rect.width - 14;
    top = Math.max(8, Math.min(top, window.innerHeight - rect.height - 8));
    tip.style.left = left + 'px';
    tip.style.top = top + 'px';
  }
  function hideTip() { $('tooltip').classList.remove('show'); }

  function horizontalBarChart(container, items, opts) {
    opts = opts || {};
    const width = container.clientWidth || 600;
    const barH = opts.barH || 22, gap = opts.gap || 14, leftPad = opts.leftPad || 130, rightPad = 70, topPad = 8;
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
        columns.forEach(c => {
          const td = document.createElement('td');
          if (c.num) td.className = 'num';
          if (c.cls) td.className = (td.className ? td.className + ' ' : '') + c.cls;
          if (c.html) td.innerHTML = c.html(r);
          else td.textContent = c.render ? c.render(r) : (r[c.key] ?? '');
          if (c.title) td.title = c.title(r) || '';
          tr.appendChild(td);
        });
        tbody.appendChild(tr);
      });
      if (rowCountEl) rowCountEl.textContent = rows.length ? `Mostrando ${shown.length.toLocaleString('es-GT')} de ${rows.length.toLocaleString('es-GT')} filas` : 'Sin filas para los filtros seleccionados.';
    }
    heads.forEach(th => th.addEventListener('click', () => {
      opts.onSort && opts.onSort(th.dataset.key);
      heads.forEach(h => h.querySelector('.sort-arrow') && h.querySelector('.sort-arrow').remove());
      const arrow = document.createElement('span');
      arrow.className = 'sort-arrow';
      arrow.textContent = opts.getSortDir ? (opts.getSortDir() === 1 ? '▲' : '▼') : '▼';
      th.appendChild(arrow);
    }));
    return { render };
  }

  let raw = [];
  let sort = { key: 'fechaPedido', dir: -1 };
  let activeSupplier = null;
  let tableApi = null;
  let lastRows = [];

  // ---------------------------------------------------------------------
  // Lead time real (creación de OC -> recepción física) -- pedido por
  // Luigi 2026-09-14: "podríamos agregar algo para chequear el tiempo
  // entre la creación de la OC y la recepción, para ver si el Lead Time
  // [SAP] realmente se cumple". Fuente: leadtime_realizado_mp.sql
  // (OPOR/POR1 + PDN1/OPDN). Se agrega a este mismo módulo (no uno nuevo)
  // porque es conceptualmente parte de compras/desempeño de proveedor y
  // reutiliza sortRows/makeTable/normalizeFechaToISO ya definidos arriba.
  // ---------------------------------------------------------------------
  let leadTimeRaw = [];
  let leadTimeAgg = [];
  let leadTimeSort = { key: 'leadTimeRealProm', dir: -1 };
  let leadTimeTableApi = null;
  let lastLeadTimeRows = [];

  // Marca/molino leída de la descripción del item -- mismo regex que
  // parseDescripcion en statusmp-mp-stock-viz.js usa para el campo Marca de
  // la tabla de Stock. Reemplaza el mapeo manual CardName->Pestaña que tenía
  // este panel antes (ver nota arriba, 2026-09-17). Null cuando la
  // descripción no sigue el patrón "BOBINA PAPEL ... <MARCA> <ANCHO>MM..."
  // (ej. bobinas "EMERGENCIA") -- esas caen en el chip "Otro", igual que
  // antes.
  function parseMarca(desc) {
    const s = String(desc || '');
    // Mismo fix 2026-09-17 que parseDescripcion en statusmp-mp-stock-viz.js:
    // salta "PARED DOBLE" o "PARED SIMPLE" antes de la marca, no solo la
    // primera.
    const m = s.match(/BOBINA\s+PAPEL\s+(?:FSC\s+MIX\s+)?(?:PARED\s+(?:DOBLE|SIMPLE)\s+)?(.+?)\s+\d+(?:\.\d+)?\s*MM\b/i);
    return m ? m[1].trim() : null;
  }

  function normalizeFechaToISO(v) {
    if (v === null || v === undefined || v === '') return null;
    const s = String(v).trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
    const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    const d = new Date(s);
    return isNaN(d) ? null : d.toISOString().slice(0, 10);
  }

  // Mismo marcador de ciclo de vida que statusmp-mp-stock-viz.js (prefijo
  // literal en la descripción, no un campo nuevo). Aquí sirve para avisar
  // si hay una orden de compra abierta para un item que la descripción ya
  // marca como descontinuado/en transición -- valdría la pena revisar si
  // esa orden todavía debería existir.
  function parseEstadoDescripcion(desc) {
    const s = String(desc || '');
    if (/^\s*\(DESCONTINUADO\)/i.test(s)) return 'DESCONTINUADO';
    if (/^\s*\(DUPLICADO\)/i.test(s)) return 'DUPLICADO';
    if (/^\s*\(TRANSICION\)/i.test(s)) return 'TRANSICION';
    return null;
  }

  function setRawData(rows) {
    raw = (Array.isArray(rows) ? rows : []).map(r => ({
      docEntry: r.OrdenDocEntry, orden: r.OrdenNumero,
      fechaPedido: normalizeFechaToISO(r.FechaPedido), fechaEntrega: normalizeFechaToISO(r.FechaEntregaEsperada),
      estadoOrden: r.EstadoOrden, proveedorCodigo: r.CodigoProveedor, proveedor: r.NombreProveedor,
      marca: parseMarca(r.Descripcion) || 'Otro', linea: r.NumeroLinea, item: r.ItemCode, desc: r.Descripcion,
      estadoItem: parseEstadoDescripcion(r.Descripcion),
      cantPedida: +r.CantidadPedida || 0, cantPendiente: +r.CantidadPendiente || 0,
      // Vía el enlace estándar SAP factura->orden (PCH1.BaseEntry/BaseLine),
      // confirmado en uso para estos 7 proveedores el 2026-09-12 (270
      // líneas enlazadas). null (no 0) cuando SAP no trae enlace para esa
      // línea (orden sin facturar todavía), para distinguirlo de "0
      // facturado".
      cantFacturada: (r.CantidadFacturada === null || r.CantidadFacturada === undefined) ? null : +r.CantidadFacturada,
      precio: +r.PrecioUnitario || 0, total: +r.TotalLinea || 0, moneda: r.Moneda, estadoLinea: r.EstadoLinea,
      // Comments a nivel de encabezado de la OC en SAP (o."Comments") —
      // agregado 2026-09-12. Texto libre, puede venir vacío.
      comentarios: r.Comentarios || '',
    }));
    render();
  }

  // Días de calendario entre dos fechas ISO "yyyy-mm-dd" -- mismo patrón
  // del resto del dashboard: el SQL trae fechas crudas como texto, y la
  // aritmética de fechas se hace acá en JS (no se usa ninguna función de
  // fecha de HANA en ningún query de este dashboard).
  function daysBetween(isoA, isoB) {
    if (!isoA || !isoB) return null;
    const a = new Date(isoA + 'T00:00:00');
    const b = new Date(isoB + 'T00:00:00');
    if (isNaN(a) || isNaN(b)) return null;
    return Math.round((b - a) / 86400000);
  }

  function setLeadTimeData(rows) {
    leadTimeRaw = (Array.isArray(rows) ? rows : []).map(r => ({
      docEntry: r.OrdenDocEntry, orden: r.OrdenNumero, linea: r.NumeroLinea,
      fechaPedido: normalizeFechaToISO(r.FechaPedido),
      marca: parseMarca(r.Descripcion) || 'Otro', proveedor: r.NombreProveedor,
      item: r.ItemCode, desc: r.Descripcion,
      fechaRecepcion: normalizeFechaToISO(r.FechaRecepcion),
    })).filter(r => r.fechaPedido && r.fechaRecepcion && r.item);
    recomputeLeadTime();
    render();
  }

  function recomputeLeadTime() {
    // Paso 1: colapsar por línea de OC (docEntry+linea) -- una misma línea
    // puede tener varias recepciones (embarques parciales). El "lead time
    // real" de esa línea se mide hasta la PRIMERA recepción (cuándo
    // empezó a llegar lo pedido), que es la lectura más comparable contra
    // un lead time de proveedor -- no hasta que se terminó de recibir del
    // todo, que depende de cuántos embarques parciales hubo.
    const porLinea = new Map();
    leadTimeRaw.forEach(r => {
      const key = r.docEntry + '|' + r.linea;
      if (!porLinea.has(key)) {
        porLinea.set(key, {
          item: r.item, desc: r.desc, marca: r.marca, proveedor: r.proveedor,
          fechaPedido: r.fechaPedido, orden: r.orden,
          primeraRecepcion: r.fechaRecepcion,
        });
      } else {
        const g = porLinea.get(key);
        if (r.fechaRecepcion < g.primeraRecepcion) g.primeraRecepcion = r.fechaRecepcion;
      }
    });
    const lineas = [...porLinea.values()]
      .map(g => ({ ...g, diasReal: daysBetween(g.fechaPedido, g.primeraRecepcion) }))
      // diasReal negativo sería un dato de fecha inconsistente en SAP (
      // recepción antes que la orden) -- se descarta en vez de ensuciar el
      // promedio.
      .filter(g => g.diasReal !== null && g.diasReal >= 0);

    // Paso 2: agrupar por item (a través de todas sus órdenes/proveedores
    // en el rango de fechas visible) para dar un promedio/mín/máx por
    // material.
    const porItem = new Map();
    lineas.forEach(l => {
      if (!porItem.has(l.item)) {
        porItem.set(l.item, { item: l.item, desc: l.desc, marca: l.marca, proveedor: l.proveedor, dias: [] });
      }
      const g = porItem.get(l.item);
      g.dias.push(l.diasReal);
    });
    leadTimeAgg = [...porItem.values()].map(g => {
      const n = g.dias.length;
      const prom = g.dias.reduce((a, b) => a + b, 0) / n;
      return {
        item: g.item, desc: g.desc, marca: g.marca, proveedor: g.proveedor,
        leadTimeRealProm: prom,
        leadTimeRealMin: Math.min(...g.dias),
        leadTimeRealMax: Math.max(...g.dias),
        ordenesCount: n,
      };
    });
  }

  function renderKpisLeadTime(rows) {
    const row = $('kpiRowLeadTime');
    if (!row) return;
    row.innerHTML = '';
    const promGeneral = rows.length ? rows.reduce((a, r) => a + r.leadTimeRealProm * r.ordenesCount, 0) / rows.reduce((a, r) => a + r.ordenesCount, 0) : null;
    const maxObservado = rows.length ? Math.max(...rows.map(r => r.leadTimeRealMax)) : null;
    const tiles = [
      { label: 'Items con recepción analizada', value: fmt(rows.length), sub: `${fmt(rows.reduce((a, r) => a + r.ordenesCount, 0))} líneas de OC recibidas` },
      { label: 'Lead time real promedio', value: promGeneral === null ? '—' : fmt1(promGeneral) + ' días', sub: 'ponderado por # de órdenes recibidas por item' },
      { label: 'Máximo lead time real observado', value: maxObservado === null ? '—' : fmt(maxObservado) + ' días', sub: 'peor caso, cualquier item/orden en el rango' },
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

  const leadTimeColumns = [
    { key: 'item' },
    { key: 'desc', cls: 'wrap-cell', title: r => r.desc, render: r => r.desc },
    { key: 'marca', html: r => `<span class="badge badge-neutral">${escapeHtml(r.marca)}</span>` },
    { key: 'leadTimeRealProm', num: true, render: r => fmt1(r.leadTimeRealProm) },
    { key: 'leadTimeRealMin', num: true, render: r => fmt(r.leadTimeRealMin) },
    { key: 'leadTimeRealMax', num: true, render: r => fmt(r.leadTimeRealMax) },
    { key: 'ordenesCount', num: true, render: r => fmt(r.ordenesCount) },
  ];

  function renderLeadTimeTable(rows) {
    const tableEl = $('leadtimeTable');
    if (!tableEl) return;
    if (!leadTimeTableApi) {
      leadTimeTableApi = makeTable(tableEl, $('leadtimeRowCount'), leadTimeColumns, {
        maxRows: 500,
        onSort: (key) => { leadTimeSort = { key, dir: leadTimeSort.key === key ? -leadTimeSort.dir : 1 }; renderLeadTimeTable(lastLeadTimeRows); },
        getSortDir: () => leadTimeSort.dir,
      });
    }
    const sorted = sortRows(rows, leadTimeSort.key, leadTimeSort.dir);
    lastLeadTimeRows = sorted;
    leadTimeTableApi.render(sorted);
  }

  function exportLeadTimeToExcel() {
    if (typeof XLSX === 'undefined') { alert('La librería de exportación a Excel no cargó.'); return; }
    if (!lastLeadTimeRows.length) { alert('No hay filas para exportar con los filtros actuales.'); return; }
    const data = lastLeadTimeRows.map(r => ({
      'Item': r.item, 'Descripción': r.desc, 'Marca': r.marca, 'Proveedor': r.proveedor,
      'Lead time real prom. (días)': r.leadTimeRealProm,
      'Lead time real mín. (días)': r.leadTimeRealMin,
      'Lead time real máx. (días)': r.leadTimeRealMax,
      '# órdenes recibidas': r.ordenesCount,
    }));
    const ws = XLSX.utils.json_to_sheet(data);
    ws['!cols'] = Object.keys(data[0]).map(k => ({ wch: Math.max(10, Math.min(40, k.length + 4)) }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Lead time MP');
    const now = new Date(); const pad = n => String(n).padStart(2, '0');
    XLSX.writeFile(wb, `LeadTimeMP_${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}.xlsx`);
  }

  function getFilters() {
    const q = ($('comprasSearch') && $('comprasSearch').value.trim().toLowerCase()) || '';
    const openOnly = $('comprasOpenOnly') ? $('comprasOpenOnly').checked : true;
    return { q, openOnly };
  }

  function applyFilters(rows) {
    const f = getFilters();
    return rows.filter(r => {
      if (activeSupplier && r.marca !== activeSupplier) return false;
      if (f.openOnly && r.estadoOrden !== 'O') return false;
      if (f.q) {
        const hay = `${r.orden ?? ''} ${r.proveedor ?? ''} ${r.item ?? ''} ${r.desc ?? ''} ${r.comentarios ?? ''}`.toLowerCase();
        if (!hay.includes(f.q)) return false;
      }
      return true;
    });
  }

  function renderKpis(rows) {
    const row = $('kpiRowCompras');
    if (!row) return;
    row.innerHTML = '';
    const ordenes = new Set(rows.map(r => r.docEntry));
    const marcas = new Set(rows.map(r => r.marca));
    const totalPendiente = rows.reduce((a, r) => a + r.cantPendiente, 0);
    const totalValorAbierto = rows.reduce((a, r) => a + (r.cantPendiente * r.precio), 0);
    const tiles = [
      { label: 'Órdenes (líneas visibles)', value: fmt(ordenes.size), sub: `${fmt(rows.length)} líneas` },
      { label: 'Unidades pendientes', value: fmt(totalPendiente), sub: 'suma de Cantidad Pendiente' },
      { label: 'Valor abierto aprox.', value: fmt(totalValorAbierto), sub: 'pendiente × precio unitario, mezcla monedas' },
      { label: 'Marcas', value: fmt(marcas.size), sub: 'con líneas visibles' },
    ];
    tiles.forEach(t => {
      const d = document.createElement('div');
      d.className = 'stat-tile';
      d.innerHTML = '<div class="stat-label"></div><div class="stat-value"></div><div class="stat-sub"></div>';
      d.querySelector('.stat-label').textContent = t.label;
      d.querySelector('.stat-value').textContent = t.value;
      d.querySelector('.stat-sub').textContent = t.sub;
      row.appendChild(d);
    });
  }

  function renderChart(rows) {
    const container = $('comprasPorProveedorChart');
    if (!container) return;
    const agg = new Map();
    rows.forEach(r => {
      if (!agg.has(r.marca)) agg.set(r.marca, { pendiente: 0, lineas: 0 });
      const a = agg.get(r.marca);
      a.pendiente += r.cantPendiente;
      a.lineas++;
    });
    const items = [...agg.entries()].sort((a, b) => b[1].pendiente - a[1].pendiente).map(([label, v]) => ({
      label, value: v.pendiente,
      tooltip: `<div class="t-row"><span>Unidades pendientes</span><span class="t-val">${fmt(v.pendiente)}</span></div><div class="t-row"><span>Líneas</span><span class="t-val">${fmt(v.lineas)}</span></div>`
    }));
    horizontalBarChart(container, items, { barH: 22, gap: 12 });
  }

  const columns = [
    { key: 'orden' }, { key: 'marca', html: r => `<span class="badge badge-neutral">${escapeHtml(r.marca)}</span>` },
    { key: 'proveedor', cls: 'truncate-cell', title: r => r.proveedor },
    { key: 'fechaPedido' }, { key: 'fechaEntrega' },
    { key: 'estadoOrden', html: r => r.estadoOrden === 'O' ? '<span class="badge badge-warning">Abierta</span>' : '<span class="badge badge-good">Cerrada</span>' },
    { key: 'item' },
    // FIX 2026-09-12: la descripción venía cortada con .truncate-cell +
    // elipsis (columnas largas de bobinas, ej. "BOBINA PAPEL FSC MIX PARED
    // DOBLE PAPERJOY 896 MM COATED CS (250GSM)"). Cambiado a .wrap-cell para
    // que el texto se lea completo (la celda crece en altura en vez de
    // recortar) + title con el texto completo como respaldo si algún día
    // aparece una descripción todavía más larga.
    {
      key: 'desc', cls: 'wrap-cell', title: r => r.desc,
      html: r => {
        let html = escapeHtml(r.desc);
        if (r.estadoItem) {
          const cls = r.estadoItem === 'TRANSICION' ? 'badge-warning' : 'badge-critical';
          // Es crítico (no solo informativo) mostrarlo aquí: a diferencia
          // de la tabla de Stock, esto es una orden ABIERTA de compra --
          // si el item ya está descontinuado/en transición, vale la pena
          // que salte a la vista.
          html += ` <span class="badge ${cls}">${escapeHtml(r.estadoItem)}</span>`;
        }
        return html;
      },
    },
    { key: 'cantPedida', num: true, render: r => fmt(r.cantPedida) },
    { key: 'cantPendiente', num: true, render: r => fmt(r.cantPendiente) },
    { key: 'cantFacturada', num: true, render: r => r.cantFacturada === null ? '—' : fmt(r.cantFacturada) },
    { key: 'precio', num: true, render: r => r.precio ? r.precio.toLocaleString('es-GT', { maximumFractionDigits: 2 }) : '—' },
    { key: 'total', num: true, render: r => fmt(r.total) },
    { key: 'moneda' },
    // Comments de encabezado de la OC en SAP (o."Comments") — agregado
    // 2026-09-12. wrap-cell igual que "desc": texto libre, a veces largo.
    { key: 'comentarios', cls: 'wrap-cell', title: r => r.comentarios, render: r => r.comentarios || '—' },
  ];

  function renderTable(rows) {
    const tableEl = $('comprasTable');
    if (!tableEl) return;
    if (!tableApi) {
      tableApi = makeTable(tableEl, $('comprasRowCount'), columns, {
        maxRows: 500,
        onSort: (key) => { sort = { key, dir: sort.key === key ? -sort.dir : 1 }; renderTable(lastRows); },
        getSortDir: () => sort.dir,
      });
    }
    const sorted = sortRows(rows, sort.key, sort.dir);
    lastRows = sorted;
    tableApi.render(sorted);
  }

  // Chips de "Marca" armados desde los datos cargados, no de una lista fija
  // mantenida a mano (ver nota de cabecera, 2026-09-17) -- se reconstruyen
  // cada vez que cambia el conjunto de marcas presente en `raw` (nueva
  // molino/marca en la descripción => aparece un chip nuevo solo, sin tocar
  // código). El chequeo de firma evita reconstruir (y perder el estado
  // "active" a medio click) cuando el conjunto de marcas no cambió.
  let lastMarcasKey = null;
  function wireSupplierChips() {
    const chipRow = $('comprasSupplierChips');
    if (!chipRow) return;
    const marcas = [...new Set(raw.map(r => r.marca))].sort((a, b) => a.localeCompare(b, 'es'));
    const key = marcas.join('|');
    if (key === lastMarcasKey) return;
    lastMarcasKey = key;
    chipRow.innerHTML = '';
    marcas.forEach(name => {
      const chip = document.createElement('button');
      chip.type = 'button'; chip.className = 'chip' + (activeSupplier === name ? ' active' : ''); chip.textContent = name;
      chip.addEventListener('click', () => {
        activeSupplier = (activeSupplier === name) ? null : name;
        [...chipRow.children].forEach(c => c.classList.toggle('active', c === chip && activeSupplier));
        render();
      });
      chipRow.appendChild(chip);
    });
  }

  function exportToExcel() {
    if (typeof XLSX === 'undefined') { alert('La librería de exportación a Excel no cargó.'); return; }
    if (!lastRows.length) { alert('No hay filas para exportar con los filtros actuales.'); return; }
    const data = lastRows.map(r => ({
      'Orden #': r.orden, 'Marca': r.marca, 'Proveedor': r.proveedor,
      'Fecha pedido': r.fechaPedido, 'Fecha entrega': r.fechaEntrega, 'Estado': r.estadoOrden,
      'Item': r.item, 'Descripción': r.desc, 'Cant. pedida': r.cantPedida, 'Cant. pendiente': r.cantPendiente,
      'Cant. facturada': r.cantFacturada === null ? '' : r.cantFacturada,
      'Precio unitario': r.precio, 'Total línea': r.total, 'Moneda': r.moneda,
      'Comentarios': r.comentarios || '',
      'Estado item (desc.)': r.estadoItem || '',
    }));
    const ws = XLSX.utils.json_to_sheet(data);
    ws['!cols'] = Object.keys(data[0]).map(k => ({ wch: Math.max(10, Math.min(40, k.length + 4)) }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Ordenes MP');
    const now = new Date(); const pad = n => String(n).padStart(2, '0');
    XLSX.writeFile(wb, `OrdenesMP_${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}.xlsx`);
  }

  function render() {
    if ($('kpiRowCompras')) {
      wireSupplierChips();
      const filtered = applyFilters(raw);
      renderKpis(filtered);
      renderChart(filtered);
      renderTable(filtered);
    }
    // Panel de lead time: sin filtros propios de proveedor/búsqueda por
    // ahora (pedido de Luigi era un chequeo simple, no un panel filtrable
    // aparte) -- se puede agregar después si hace falta. Guardado aparte
    // de kpiRowCompras porque local.html podría no tener este panel
    // todavía en alguna versión vieja cacheada.
    if ($('kpiRowLeadTime') || $('leadtimeTable')) {
      renderKpisLeadTime(leadTimeAgg);
      renderLeadTimeTable(leadTimeAgg);
    }
  }

  function init() {
    if ($('comprasSearch')) $('comprasSearch').addEventListener('input', render);
    if ($('comprasOpenOnly')) $('comprasOpenOnly').addEventListener('change', render);
    if ($('btnExportCompras')) $('btnExportCompras').addEventListener('click', exportToExcel);
    if ($('btnExportLeadTime')) $('btnExportLeadTime').addEventListener('click', exportLeadTimeToExcel);
  }

  return { setRawData, setLeadTimeData, init, render, __test: { filas: () => raw } };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = ComprasMPViz;
}
