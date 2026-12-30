// =============================================================================
// Status MP — panel de Stock y Runway de Bobinas de Papel.
//
// Esto es Material Stock Tool (materialstock-viz.js) TAL CUAL — mismo
// algoritmo, ya validado con datos reales (ver README de esa herramienta):
// grafo de consumo completo (MP -> PP -> ... -> PT, cualquier profundidad),
// resolución recursiva memoizada con protección de ciclos, clasificación de
// severidad, e inferencia de posibles sucesores para bobinas descontinuadas.
// NO se reescribió la lógica — solo se renombraron los IDs de DOM (con
// sufijo "MP") para que este panel pueda convivir en la misma página que el
// panel de Compras MP y el de PT Vasos Papel, cada uno con su propia tabla y
// su propio kpi-row. La única diferencia funcional real es la fuente de
// datos: allá los dos exports se cargaban a mano (<input type=file>), acá
// llegan por fetch desde StatusMPController (GetStockMP / GetConsumoMP).
// =============================================================================

const MPStockViz = (() => {
  const $ = id => document.getElementById(id);

  const fmt = (n) => {
    if (n === null || n === undefined || isNaN(n)) return '—';
    return Math.round(n).toLocaleString('es-GT');
  };
  const fmt1 = (n) => {
    if (n === null || n === undefined || isNaN(n)) return '—';
    return n.toLocaleString('es-GT', { maximumFractionDigits: 1 });
  };
  const compact = (n) => {
    if (n === null || n === undefined || isNaN(n)) return '—';
    if (Math.abs(n) >= 1e6) return (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return (n / 1e3).toFixed(1) + 'K';
    return Math.round(n).toString();
  };

  let stockRaw = [];
  let consumoRaw = [];
  let comprasRaw = [];
  let materials = [];

  // Estado de la vista "Materiales disponibles por tipo de vaso".
  //
  // REDISEÑADA 2026-09-17 (pedido por Luigi): la versión anterior (chips de
  // tipo+tamaño de selección manual + checkboxes a mano para decidir qué
  // bobina "cuenta") se reemplaza por una tabla de cobertura automática por
  // COMPONENTE (Pared Interior / Pared Exterior / Fondo), una tarjeta por
  // tamaño de vaso -- ver getComponentCoverage()/renderComponentCoverage()
  // más abajo. Ya no hace falta seleccionar tipos a mano: el rol de cada
  // bobina (RolComponente, ver parseRolComponente) decide sola a qué
  // componente pertenece, y SW/DW/CC de un mismo tamaño se agregan solos
  // para Interior/Fondo (confirmado por Luigi que comparten la misma
  // bobina). El estado de selección manual (selectedTipos/tipoVasoIncluded)
  // ya no existe -- no hace falta, la cobertura ahora se calcula directo de
  // RolComponente en vez de aproximarse con checkboxes.
  //
  // REDISEÑO 2026-09-29 (pedido por Luigi): "una tarjeta por tamaño" con
  // TODOS los roles expandidos de una vez resultaba en una página muy larga
  // y difícil de escanear con muchos tamaños a la vez. Se cambia a
  // tabla-maestra + detalle: una fila por tamaño con los KPIs de cobertura
  // (tipos presentes, roles clasificados, vasos posibles, componente
  // limitante, estado), y al hacer clic en una fila se expande el detalle
  // de bobinas por componente para ESE tamaño solamente (mismo patrón
  // maestro/detalle que ya usaba el panel "Stock y runway de bobinas" antes
  // de retirarse -- ver selectedMaterial/renderDetailPanel en el historial).
  let lastComponentCoverage = [];
  let cupMasterTableApi = null;
  let cupMasterSort = { key: 'orden', dir: 1 };
  let selectedCupTamaño = null;

  // Toggle "Metros / Vasos" (2026-09-29, pedido por Luigi -- "Maybe with the
  // toggle between meters and cups... to review coverage per each assigned
  // use type of paper"). Metros es la unidad NATIVA de SAP para bobina papel
  // (confirmado por Luigi -- "SAP tracks the linear meters of paper"), así
  // que es el default: no depende de ningún factor de conversión y siempre
  // está disponible para el 100% de las bobinas. "Vasos" convierte usando el
  // factor vasos/metro por bobina (ver summarizeRole) -- puede quedar "sin
  // dato" para bobinas sin factor declarado en SAP ni consumo real propio
  // todavía. El toggle afecta las cantidades CRUDAS del panel de detalle
  // (Stock/Facturado/Pendiente/Consumo mensual, por rol y por bobina); los
  // KPIs "vasos posibles" y la columna de cobertura de la tabla-maestra ya
  // son intrínsecamente una cifra en vasos (cuántos vasos se pueden producir)
  // y se muestran siempre así, sin importar el toggle -- convertir un MÍNIMO
  // entre componentes distintos de vuelta a "metros" no tiene un significado
  // físico único (cada componente es una bobina distinta con su propio
  // factor).
  let unidadCobertura = 'metros'; // 'metros' | 'vasos'

  // Filtro "Ocultar descontinuados/duplicados" (2026-09-14, pedido por
  // Luigi) -- oculta bobinas (DESCONTINUADO)/(DUPLICADO) de "Materiales
  // disponibles por tipo de vaso". Mismo patrón/convención ya usado en
  // statusmp-pt-viz.js: por defecto oculto (checked), y (TRANSICION)
  // SIEMPRE se queda visible -- sigue siendo un item vigente (tiene stock,
  // se sigue usando), solo está en proceso de migrarse a otro material.
  let hideDiscontinuedTipoVaso = true;
  function esDescontinuadaODuplicada(m) {
    return m.EstadoBobina === 'DESCONTINUADO' || m.EstadoBobina === 'DUPLICADO';
  }

  const STALE_MONTHS = 2;
  const CRITICAL_MONTHS = 1;
  const WARNING_MONTHS = 3;

  function normalizeFechaToISO(v) {
    if (v === null || v === undefined || v === '') return null;
    if (v instanceof Date && !isNaN(v)) return v.toISOString().slice(0, 10);
    const s = String(v).trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
    const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (m) {
      const dd = m[1].padStart(2, '0');
      const mm = m[2].padStart(2, '0');
      return `${m[3]}-${mm}-${dd}`;
    }
    const d = new Date(s);
    if (!isNaN(d)) return d.toISOString().slice(0, 10);
    return null;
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
    const barH = opts.barH || 22;
    const gap = opts.gap || 14;
    const leftPad = opts.leftPad || 190;
    const rightPad = 70;
    const topPad = 8;
    if (!items.length) { container.innerHTML = '<div class="empty-state">Sin datos para mostrar.</div>'; return; }
    const maxVal = Math.max(...items.map(i => i.value), 1);
    const plotW = width - leftPad - rightPad;
    const height = topPad * 2 + items.length * (barH + gap) - gap;

    let svg = `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`;
    items.forEach((it, i) => {
      const y = topPad + i * (barH + gap);
      const w = Math.max(2, (it.value / maxVal) * plotW);
      const color = it.color || cssVar('--series-1');
      svg += `<g class="bar-hit" data-idx="${i}">
        <text x="${leftPad - 10}" y="${y + barH / 2 + 4}" text-anchor="end" class="cat-label">${escapeHtml(it.label)}</text>
        <rect class="bar" x="${leftPad}" y="${y}" width="${w}" height="${barH}" rx="4" fill="${color}"></rect>
        <text x="${leftPad + w + 8}" y="${y + barH / 2 + 4}" class="value-label">${it.valueLabel || compact(it.value)}</text>
        <rect x="${leftPad}" y="${y}" width="${plotW}" height="${barH}" fill="transparent"></rect>
      </g>`;
    });
    svg += `</svg>`;
    container.innerHTML = svg;

    container.querySelectorAll('.bar-hit').forEach(g => {
      const idx = +g.dataset.idx;
      const it = items[idx];
      g.addEventListener('pointermove', (e) => {
        showTip(e.clientX, e.clientY, `<div class="t-title">${escapeHtml(it.label)}</div>${it.tooltip || ''}`);
      });
      g.addEventListener('pointerleave', hideTip);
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
        if (opts.onRowClick) tr.addEventListener('click', () => opts.onRowClick(r));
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
      if (rowCountEl) {
        rowCountEl.textContent = rows.length
          ? `Mostrando ${shown.length.toLocaleString('es-GT')} de ${rows.length.toLocaleString('es-GT')} filas`
          : 'Sin filas.';
      }
    }

    heads.forEach(th => {
      th.addEventListener('click', () => {
        opts.onSort && opts.onSort(th.dataset.key);
        heads.forEach(h => h.querySelector('.sort-arrow') && h.querySelector('.sort-arrow').remove());
        const arrow = document.createElement('span');
        arrow.className = 'sort-arrow';
        arrow.textContent = opts.getSortDir ? (opts.getSortDir() === 1 ? '▲' : '▼') : '▼';
        th.appendChild(arrow);
      });
    });

    return { render };
  }

  function sortRows(rows, key, dir) {
    if (!key) return rows;
    return [...rows].sort((a, b) => {
      let av = a[key], bv = b[key];
      if (typeof av === 'string') { av = av.toLowerCase(); bv = (bv || '').toLowerCase(); if (key === 'label') return av.localeCompare(bv, 'es', { numeric: true }) * dir; }
      if (av == null && bv == null) return 0;
      if (av == null) return 1;
      if (bv == null) return -1;
      if (av < bv) return -1 * dir;
      if (av > bv) return 1 * dir;
      return 0;
    });
  }

  function normalizeRows(rows, wanted) {
    return rows.map(r => {
      const out = {};
      const keys = Object.keys(r);
      wanted.forEach(w => {
        const match = keys.find(k => k.trim().toLowerCase() === w.toLowerCase());
        out[w] = match ? r[match] : null;
      });
      return out;
    });
  }

  function toNum(v) {
    if (typeof v === 'number') return v;
    if (v === null || v === undefined || v === '') return 0;
    const n = Number(String(v).replace(/,/g, ''));
    return isNaN(n) ? 0 : n;
  }

  // Extrae Ancho (mm) / Gramaje (GSM) / Marca / Variante(BA,BF) / Fondo(BS)
  // de la descripción del item. FIX 2026-09-12: la primera versión exigía
  // "FSC MIX" literal antes de la marca, y eso hacía que el regex fallara
  // en cualquier bobina sin esa palabra — que resultó ser bastante comunes
  // (ver stock_bobinas_papel.xlsx real: "BOBINA PAPEL 5STAR 785MM...",
  // "BOBINA PAPEL KOTKAMILLS 745MM...", "BOBINA PAPEL GRAPHIC 1082MM
  // EVEREST...", etc. — "FSC MIX" es OPCIONAL, no siempre está). Corregido
  // para anclar en "BOBINA PAPEL" en vez de "FSC MIX", con "FSC MIX" y
  // "PARED DOBLE" como segmentos opcionales. Esto también reveló 2 marcas
  // nuevas no vistas antes: IBEMA, KLABIN — y una posible inconsistencia:
  // KOTKAMILLS (MP00015-17) vs KOTKA (MP00491-492) — mismo molino con dos
  // formas de nombrarlo, o dos cosas distintas, sin confirmar con Luigi.
  //
  // El gramaje del papel base va como "<numero>GSM" (a diferencia de las
  // capas de PE, que van como "<numero>PE", por eso el regex de gramaje no
  // las confunde). Si la descripción no sigue el patrón (ej. las bobinas
  // "EMERGENCIA", que no traen ancho/marca/gramaje del todo) los campos
  // quedan en null y la tabla muestra "—" — no es una verdad de SAP, es una
  // lectura de texto.
  function parseDescripcion(desc) {
    const s = String(desc || '');
    const anchoM = s.match(/(\d+(?:\.\d+)?)\s*MM\b/i);
    const gsmM = s.match(/(\d+(?:\.\d+)?)\s*GSM/i);
    // FIX 2026-09-17: solo se saltaba "PARED DOBLE" antes de la marca -- una
    // bobina de pared simple (ej. "...PARED SIMPLE PERU 700 MM...") caía con
    // Marca="PARED SIMPLE PERU" en vez de "PERU". Ahora salta cualquiera de
    // los dos.
    const marcaM = s.match(/BOBINA\s+PAPEL\s+(?:FSC\s+MIX\s+)?(?:PARED\s+(?:DOBLE|SIMPLE)\s+)?(.+?)\s+\d+(?:\.\d+)?\s*MM\b/i);
    // PE1/PE2: capas de polietileno, siempre "<numero>PE" (a diferencia del
    // gramaje base, que va como "<numero>GSM"). Ej. "(17PE + 220GSM + 23PE)"
    // -> PE1=17 (antes del papel base), PE2=23 (después) — dos capas,
    // recubrimiento por ambos lados. "(230GSM+8PE)" -> solo PE1=8, un solo
    // lado. "(205GSM)" sin ninguna capa -> PE1=PE2=null. El orden en el
    // texto es siempre [PE1 +] GSM [+ PE2], así que tomamos los matches en
    // el orden en que aparecen.
    const peMatches = [...s.matchAll(/(\d+(?:\.\d+)?)\s*PE\b/gi)];
    // Variante final: sufijo tipo "<numero>BA" / "<numero>BF" cerca del
    // final de la descripción, ej. "...(260GSM) 08BA" o "...12BF". BA =
    // Boca Ancha, BF = Bebida Fría (ambos confirmados por Luigi). El número
    // (08/12/16/21/30 vistos en datos reales) coincide en forma con los
    // tamaños de vaso PT — podría ser el tamaño de vaso para el que está
    // pensada esa bobina, sigue sin confirmar.
    //
    // FIX 2026-09-12: BS ("Bottom Stock" — bobina para el fondo/base del
    // vaso, confirmado por Luigi) NO va pegado a un número como BA/BF —
    // aparece como palabra suelta, a veces junto con un código BA/BF
    // separado en la misma descripción (ej. "...(200GSM + 22PE)BS 30BF" es
    // BS Y 30BF al mismo tiempo: esta bobina es de fondo/base Y está
    // pensada para un vaso de boca ancha/tamaño 30). Por eso "Fondo (BS)" se
    // detecta aparte, no como una alternativa dentro del mismo código.
    const varianteMs = [...s.matchAll(/(\d{1,2})\s*(BA|BF)\b/gi)];
    const varianteM = varianteMs[varianteMs.length - 1] || null;
    const esFondo = /\bBS\b/i.test(s);
    return {
      Ancho: anchoM ? Number(anchoM[1]) : null,
      Gsm: gsmM ? Number(gsmM[1]) : null,
      Marca: marcaM ? marcaM[1].trim() : null,
      Pe1: peMatches[0] ? Number(peMatches[0][1]) : null,
      Pe2: peMatches[1] ? Number(peMatches[1][1]) : null,
      BocaCodigo: varianteM ? varianteM[2].toUpperCase() : null,
      BocaTamaño: varianteM ? Number(varianteM[1]) : null,
      EsFondo: esFondo,
      // (DESCONTINUADO)/(TRANSICION) como prefijo -- ver
      // parseEstadoDescripcion más abajo. Agregado 2026-09-14: Luigi
      // empezó a marcar bobinas con estos mismos prefijos que ya se usaban
      // en items PT.
      EstadoBobina: parseEstadoDescripcion(s),
    };
  }

  // Rol estructural de la bobina dentro del vaso (Pared Interior / Pared
  // Exterior / Fondo) -- pedido por Luigi 2026-09-17 para poder armar una
  // tabla de cobertura por componente en vez de una lista plana de
  // candidatas por tipo+tamaño.
  //
  // Luigi confirmó (2026-09-17) que esto se va a declarar en un campo de
  // usuario (U_...) de OITM que todavía están poblando -- no hay un nombre
  // de columna confirmado todavía (ver explorar_campo_uso_MP.sql), así que
  // stock_bobinas_papel.sql NO trae ese campo todavía por nombre fijo --
  // repetir ese campo a ciegas sería el mismo error que ya pasó con
  // U_NombreDelCampo. En su lugar, esta función acepta lo que sea que venga
  // en la columna opcional "RolComponente" del export (si Luigi la agrega
  // una vez confirme el campo real) y lo normaliza a uno de los 3 roles --
  // con sinónimos amplios porque no sabemos todavía qué vocabulario va a
  // usar ese campo. Si la columna no viene o no matchea nada reconocible,
  // regresa null (no asignado) -- distinto de "Fondo" inferido del tag BS
  // (ver parseDescripcion), que se aplica como respaldo en setStockData.
  //
  // Confirmado por Luigi (2026-09-17): SW y DW comparten la MISMA bobina de
  // pared/fondo -- la pared de un vaso SW es estructuralmente el mismo rol
  // que la pared "interior" de un DW (DW solo le agrega una capa exterior
  // encima). Por eso no existe un rol "Pared Única" separado -- "Interior"
  // cubre ambos casos, y getComponentCoverage() ya suma consumo de SW y DW
  // (y CC, que Luigi confirmó sigue el mismo patrón que SW) para ese rol.
  const ROL_SINONIMOS = [
    { rol: 'Interior', patrones: [/interior/i, /intern[oa]/i, /\bunica\b/i, /\bunico\b/i, /\bint\b/i] },
    { rol: 'Exterior', patrones: [/exterior/i, /extern[oa]/i, /\bext\b/i] },
    { rol: 'Fondo', patrones: [/fondo/i, /bottom/i, /\bbs\b/i] },
  ];
  function parseRolComponente(raw) {
    const s = String(raw || '').trim();
    if (!s) return null;
    for (const { rol, patrones } of ROL_SINONIMOS) {
      if (patrones.some(p => p.test(s))) return rol;
    }
    return null;
  }

  // Nombres confirmados por Luigi (2026-09-12): BA = Boca Ancha, BF =
  // Bebida Fría. Bottom Stock (BS) se maneja aparte (ver EsFondo) porque no
  // es un código pegado a un número como estos dos, y puede coexistir con
  // uno de ellos en la misma descripción.
  const VARIANTE_NOMBRES = { BA: 'Boca Ancha', BF: 'Bebida Fría', BS: 'Bottom Stock' };
  // Etiqueta corta para la celda (sin el nombre completo entre paréntesis,
  // a pedido de Luigi 2026-09-14 -- el encabezado de columna ya dice
  // "Variante (BA/BF/BS)"). El nombre completo queda disponible al pasar
  // el mouse encima (ver bocaTitle) para quien lo necesite.
  function bocaLabel(codigo, tamaño, esFondo) {
    const partes = [];
    if (codigo) partes.push((tamaño !== null && tamaño !== undefined ? tamaño + ' · ' : '') + codigo);
    if (esFondo) partes.push('BS');
    return partes.length ? partes.join(' + ') : '—';
  }
  function bocaTitle(codigo, esFondo) {
    const partes = [];
    if (codigo) partes.push(`${codigo} = ${VARIANTE_NOMBRES[codigo] || codigo}`);
    if (esFondo) partes.push(`BS = ${VARIANTE_NOMBRES.BS}`);
    return partes.join(' · ');
  }

  // Agrupa un item PT (vaso terminado) por tipo+tamaño a partir de su
  // descripción/nombre real de SAP, ej.
  // "VASO PAPEL GP FSC DOBLE PARED 08 OZ - MC CAFE - 00232-685" ->
  // {tamaño:'08', tipo:'DW', label:'08oz DW', esGenerico:false,
  // cliente:'MC CAFE', codigoCliente:'00232-685'}.
  //
  // CORREGIDO 2026-09-12: la primera versión de esta función buscaba las
  // abreviaturas "DW"/"SW"/"CC" como texto literal en la descripción —
  // supuesto tomado de la convención "Arte-Medida" del Excel de Consumo
  // Mensual, pero Luigi confirmó (pegando el listado real de items PT de
  // SAP) que esas abreviaturas NUNCA aparecen en el ItemName real: SAP
  // guarda el tipo en español, completo ("DOBLE PARED"/"BEBIDA FRIA"/
  // "PARED SIMPLE"), antes del tamaño+OZ. Por eso el agrupamiento no
  // funcionaba en el dashboard ("sigue mapeando a todos los diseños y
  // códigos"). Esta versión lee el patrón real:
  //   <TIPO EN ESPAÑOL> [BOCA ANCHA] <NN> OZ [- <CLIENTE> [- <CODIGO>] | (<CODIGO>)]
  // Códigos de tipo confirmados por Luigi: DW = Doble Pared, SW = Pared
  // Simple/Pared Sencilla, CC = Bebida Fría/Cold Cup. FC se descartó (no
  // válido, no se usa). BOCA ANCHA (BA) es una variante aparte, solo vista
  // en vasos de 08oz, sencilla o doble pared — se anexa al código como
  // sufijo "-BA" (ej. "DW-BA") para no mezclar vasos boca ancha con los
  // normales del mismo tamaño+tipo.
  //
  // Un guion después de "OZ" indica vaso personalizado con arte de
  // cliente (nombre de cliente, y opcionalmente un segundo código
  // separado por otro guion, o entre paréntesis); sin guion es un vaso
  // genérico ("SIN IMPRESION" u otro texto sin marca de cliente). Esta
  // distinción no se usa todavía para el agrupamiento (que es solo por
  // tipo+tamaño), pero queda disponible por si se necesita más adelante.
  //
  // Si la descripción no trae este patrón (tapas "TAPA VASO...", scrap
  // "PACA DE RESIDUOS...", bobina impresa, u otro texto distinto — todos
  // los cuales o no traen la frase de tipo, o traen el tamaño+OZ ANTES del
  // tipo en vez de después), regresa null y ese item se agrupa por su
  // propia descripción individual en vez de mezclarse a ciegas.
  const TIPO_MAP = { 'DOBLE PARED': 'DW', 'BEBIDA FRIA': 'CC', 'PARED SIMPLE': 'SW' };
  function parseCupTipoTamaño(desc) {
    const s = String(desc || '').replace(/\s+/g, ' ');
    const m = s.match(/(DOBLE\s+PARED|BEBIDA\s+FRIA|PARED\s+SIMPLE)\s+(?:(BOCA\s+ANCHA)\s+)?(\d{1,2})\s*OZ\b(.*)$/i);
    if (!m) return null;
    const tipoRaw = m[1].toUpperCase();
    const tipoCod = TIPO_MAP[tipoRaw] || tipoRaw;
    const bocaAncha = !!m[2];
    const tamaño = m[3];
    const resto = (m[4] || '').trim();
    const tipoFinal = bocaAncha ? tipoCod + '-BA' : tipoCod;

    let esGenerico = true, cliente = null, codigoCliente = null;
    const dashMatch = resto.match(/^-\s*(.+)$/);
    if (dashMatch) {
      esGenerico = false;
      const rest2 = dashMatch[1].trim();
      const secondDash = rest2.match(/^(.*?)\s+-\s+([\w-]+)$/);
      const parenMatch = !secondDash && rest2.match(/^(.*?)\s*\(([^)]+)\)\s*$/);
      if (secondDash) {
        cliente = secondDash[1].trim();
        codigoCliente = secondDash[2].trim();
      } else if (parenMatch) {
        cliente = parenMatch[1].trim();
        codigoCliente = parenMatch[2].trim();
      } else {
        cliente = rest2;
      }
    }

    return {
      tamaño, tipo: tipoFinal, label: `${tamaño}oz ${tipoFinal}`,
      esGenerico, cliente, codigoCliente,
    };
  }

  // Detecta los marcadores de estado que SAP ya trae como prefijo literal
  // en la descripción del item (no requiere ningún campo nuevo). Empezó
  // como algo solo de items PT -- confirmado por Luigi (2026-09-12) a
  // partir del listado real de items PT: "(DESCONTINUADO) VASO PAPEL GP
  // ..." y "(DUPLICADO) VASO PAPEL GP ...". Generalizada 2026-09-14: Luigi
  // empezó a usar el mismo prefijo "(DESCONTINUADO)" también en
  // descripciones de BOBINAS (MP) que ya no se usan y deberían tener stock
  // 0, y agregó un tercer marcador nuevo, "(TRANSICION)", para bobinas que
  // SÍ tienen stock todavía pero que se está migrando a otro material —
  // cuando termine la migración esas van a pasar a "(DESCONTINUADO)"
  // también. Misma función sirve para ambos (PT y MP), por eso el nombre
  // genérico.
  function parseEstadoDescripcion(desc) {
    const s = String(desc || '');
    if (/^\s*\(DESCONTINUADO\)/i.test(s)) return 'DESCONTINUADO';
    if (/^\s*\(DUPLICADO\)/i.test(s)) return 'DUPLICADO';
    if (/^\s*\(TRANSICION\)/i.test(s)) return 'TRANSICION';
    return null;
  }

  function setStockData(rows) {
    stockRaw = normalizeRows(rows, ['ItemCode', 'Descripcion', 'UnidadInventario', 'LeadTimeDias', 'StockActual', 'Comprometido', 'EnPedidoDeCompra', 'StockDisponibleAprox', 'RolComponente', 'FactorVasosPorMetro']).map(r => {
      // LeadTimeDias (OITM.LeadTime): 0/vacío se trata como "sin dato", no
      // como lead time de 0 días -- ver stock_bobinas_papel.sql y
      // data_dictionary.md ("Lead time SAP + validación real"). Al 2026-09-14
      // solo está cargado para los materiales "Paper Joy" (prueba de Luigi).
      const leadTimeNum = toNum(r.LeadTimeDias);
      const desc = parseDescripcion(r.Descripcion);
      // Rol declarado en SAP (columna opcional "RolComponente", todavía sin
      // confirmar el campo real -- ver parseRolComponente) gana; si no viene
      // o no matchea nada reconocible, se usa el tag BS de la descripción
      // como "Fondo" (ya confirmado, ver parseDescripcion); si tampoco hay
      // BS, queda sin asignar (null) hasta que se declare en SAP.
      const rolDeclarado = parseRolComponente(r.RolComponente);
      const rolComponente = rolDeclarado || (desc.EsFondo ? 'Fondo' : null);
      // FactorVasosPorMetro -- 2026-09-29, pedido por Luigi: columna OPCIONAL
      // (no viene de ningún query SQL todavía) con el factor "vasos por
      // metro" que él ya mantiene a mano en su hoja "Consumos -> MP" (ej.
      // "Factor SW/DW/BS (vasos/m)"), declarado por bobina. Mismo patrón
      // declarado-gana-sobre-inferido que RolComponente: cuando viene y es
      // un número > 0, Cobertura por componente lo usa para convertir metros
      // <-> vasos de ESA bobina; si no viene o es 0/vacío, sigue usando el
      // factor inferido de su propio consumo real (peso/unidadesMes dentro
      // de cada grupo de gruposUso) -- ver summarizeRole().
      const factorVasosNum = toNum(r.FactorVasosPorMetro);
      return {
        ...r,
        StockActual: toNum(r.StockActual),
        Comprometido: toNum(r.Comprometido),
        EnPedidoDeCompra: toNum(r.EnPedidoDeCompra),
        StockDisponibleAprox: toNum(r.StockDisponibleAprox),
        LeadTimeDias: (leadTimeNum && leadTimeNum > 0) ? leadTimeNum : null,
        ...desc,
        RolComponente: rolComponente,
        RolDeclaradoEnSAP: !!rolDeclarado,
        FactorVasosPorMetroDeclarado: (factorVasosNum && factorVasosNum > 0) ? factorVasosNum : null,
      };
    });
    recompute();
    render();
  }

  // ventana = { desde, hasta }: el período que consultó SAP (12 meses). Si no viene, se
  // usa el de las fechas de los datos.
  // La producción de los PT llega en cajas (UnidadProducida, ej. «CAJA 500U») y aquí se
  // pasa a vasos con la unidad de cada orden: un mismo código pudo cambiar de empaque.
  function setGeneralConsumoData(rows, ventana) {
    ventanaConsumo = ventana || null;
    produccionEnVasos = false;
    consumoRaw = normalizeRows(rows, ['OrdenNo', 'FechaOrden', 'ItemProducido', 'DescripcionProducido', 'FamiliaProducido', 'UnidadProducida', 'Componente', 'DescripcionComponente', 'UnidadConsumo', 'ConsumoPlanificado', 'ConsumoReal', 'CantidadBuenaProducida']).map(r => ({
      ...r,
      FechaOrden: normalizeFechaToISO(r.FechaOrden),
      ConsumoPlanificado: toNum(r.ConsumoPlanificado),
      ConsumoReal: toNum(r.ConsumoReal),
      CantidadBuenaProducida: toNum(r.CantidadBuenaProducida),
    })).filter(r => r.Componente && r.ItemProducido && r.FechaOrden);
    consumoRaw.forEach(r => {
      const vasosPorCaja = isPT(r.ItemProducido) ? vasosPorUdm(r.UnidadProducida) : null;
      if (!vasosPorCaja) return;
      r.CantidadBuenaProducida *= vasosPorCaja;
      produccionEnVasos = true;
    });
    detectarUnidadProduccion();
    recompute();
    render();
  }

  // FIX/AGREGADO 2026-09-29 (pedido por Luigi): "Materiales disponibles por
  // tipo de vaso" ahora también necesita Facturado (ya facturado por el
  // proveedor sobre una orden de compra abierta, vía el mismo enlace
  // PCH1.BaseEntry/BaseLine que ya usa el panel de Compras) y Pendiente
  // (todavía abierto, ni recibido ni facturado) por bobina, para mostrar
  // cobertura Stock + Facturado + Pendiente igual que la pestaña "Status MP"
  // de su Excel. En vez de duplicar el query, este módulo recibe las MISMAS
  // filas de ordenes_compra_mp.sql que ya carga el panel de Compras
  // (ComprasMPViz.setRawData) -- ver wireUpload('inputCompras', ...) en
  // local.html / el fetch de GetComprasMP en Index.cshtml, que ahora llaman
  // a los dos módulos con el mismo array de filas.
  //
  // CantidadPendiente (columna del SQL) es el OpenQty nativo de SAP --
  // "pedido menos RECIBIDO", no necesariamente menos FACTURADO (una línea
  // puede estar facturada por el proveedor antes de recibirse físicamente,
  // lo cual es normal en compras de importación). Para no contar dos veces
  // la porción que ya está facturada, PendienteNeto = max(CantidadPendiente
  // - CantidadFacturada, 0) por ItemCode -- una aproximación razonable, no
  // verificada línea-por-línea contra el flujo real de recepción/factura de
  // cada orden (mismo nivel de confianza que el resto de este dashboard).
  function setComprasData(rows) {
    comprasRaw = normalizeRows(rows, ['ItemCode', 'CantidadPedida', 'CantidadPendiente', 'CantidadFacturada']).map(r => ({
      ...r,
      CantidadPedida: toNum(r.CantidadPedida),
      CantidadPendiente: toNum(r.CantidadPendiente),
      CantidadFacturada: toNum(r.CantidadFacturada),
    })).filter(r => r.ItemCode);
    recompute();
    render();
  }

  function isPT(code) { return /^PT/i.test(String(code || '')); }

  function recompute() {
    materials = [];
    if (!consumoRaw.length) return;

    const dedupMap = new Map();
    consumoRaw.forEach(r => {
      const key = r.OrdenNo + '|' + r.ItemProducido + '|' + r.Componente;
      if (!dedupMap.has(key)) {
        dedupMap.set(key, { ...r });
      } else {
        const acc = dedupMap.get(key);
        acc.ConsumoReal += r.ConsumoReal;
        acc.ConsumoPlanificado += r.ConsumoPlanificado;
        acc.CantidadBuenaProducida = Math.max(acc.CantidadBuenaProducida, r.CantidadBuenaProducida);
      }
    });
    const deduped = [...dedupMap.values()];

    const dates = deduped.map(r => r.FechaOrden).sort();
    const windowStart = ventanaConsumo ? ventanaConsumo.desde : dates[0];
    const windowEnd = ventanaConsumo ? ventanaConsumo.hasta : dates[dates.length - 1];
    const monthsCovered = mesesDeVentana(windowStart, windowEnd);

    const edgeMap = new Map();
    const nodeInfo = new Map();
    const producedByOrder = new Map();
    deduped.forEach(r => {
      const ekey = r.Componente + '|' + r.ItemProducido;
      if (!edgeMap.has(ekey)) {
        edgeMap.set(ekey, {
          Componente: r.Componente, ItemProducido: r.ItemProducido,
          DescripcionComponente: r.DescripcionComponente, DescripcionProducido: r.DescripcionProducido,
          FamiliaProducido: r.FamiliaProducido, UnidadConsumo: r.UnidadConsumo,
          totalConsumoReal: 0, totalProduccion: 0, firstUse: r.FechaOrden, lastUse: r.FechaOrden, orders: new Set(),
        });
      }
      const e = edgeMap.get(ekey);
      e.totalConsumoReal += r.ConsumoReal;
      if (r.FechaOrden < e.firstUse) e.firstUse = r.FechaOrden;
      if (r.FechaOrden > e.lastUse) e.lastUse = r.FechaOrden;
      e.orders.add(r.OrdenNo);
      nodeInfo.set(r.ItemProducido, { Descripcion: r.DescripcionProducido, Familia: r.FamiliaProducido });
      producedByOrder.set(r.OrdenNo + '|' + r.ItemProducido, r.CantidadBuenaProducida);
    });
    edgeMap.forEach(e => {
      let total = 0;
      e.orders.forEach(o => { total += producedByOrder.get(o + '|' + e.ItemProducido) || 0; });
      e.totalProduccion = total;
      e.ratio = e.totalProduccion > 0 ? e.totalConsumoReal / e.totalProduccion : null;
    });

    const adjacency = new Map();
    edgeMap.forEach(e => {
      if (!adjacency.has(e.Componente)) adjacency.set(e.Componente, []);
      adjacency.get(e.Componente).push(e);
    });

    const monthlyProduccionByItem = new Map();
    const producedOrdersByItem = new Map();
    producedByOrder.forEach((qty, key) => {
      const item = key.split('|')[1];
      if (!producedOrdersByItem.has(item)) producedOrdersByItem.set(item, 0);
      producedOrdersByItem.set(item, producedOrdersByItem.get(item) + qty);
    });
    producedOrdersByItem.forEach((total, item) => monthlyProduccionByItem.set(item, total / monthsCovered));
    ptProduccionMes = monthlyProduccionByItem;
    invalidarCache();

    const ratioMemo = new Map();
    function resolveRatioMap(node, visiting) {
      if (isPT(node)) return new Map([[node, 1]]);
      if (ratioMemo.has(node)) return ratioMemo.get(node);
      if (visiting.has(node)) return new Map();
      visiting.add(node);
      const result = new Map();
      (adjacency.get(node) || []).forEach(e => {
        if (e.ratio === null) return;
        const childMap = resolveRatioMap(e.ItemProducido, visiting);
        childMap.forEach((r, pt) => result.set(pt, (result.get(pt) || 0) + e.ratio * r));
      });
      visiting.delete(node);
      ratioMemo.set(node, result);
      return result;
    }

    // Facturado/Pendiente de compras (ver setComprasData) agregados por
    // ItemCode -- PendienteNeto resta lo ya facturado del OpenQty nativo de
    // SAP para no contar dos veces la porción ya facturada (ver comentario
    // largo en setComprasData).
    const poByItem = new Map();
    comprasRaw.forEach(r => {
      if (!poByItem.has(r.ItemCode)) poByItem.set(r.ItemCode, { pendienteBruto: 0, facturada: 0 });
      const p = poByItem.get(r.ItemCode);
      p.pendienteBruto += r.CantidadPendiente;
      p.facturada += r.CantidadFacturada;
    });

    materials = stockRaw.map(s => {
      const directEdges = adjacency.get(s.ItemCode) || [];
      const totalConsumoReal = directEdges.reduce((a, e) => a + e.totalConsumoReal, 0);
      const lastUse = directEdges.length ? directEdges.reduce((a, e) => e.lastUse > a ? e.lastUse : a, directEdges[0].lastUse) : null;
      const monthlyRate = totalConsumoReal / monthsCovered;
      const monthsSinceLastUse = lastUse ? monthsBetween(lastUse, windowEnd) : null;
      const isStale = lastUse === null || monthsSinceLastUse > STALE_MONTHS;

      const stockDisponible = Number(s.StockDisponibleAprox) || 0;
      const stockActual = Number(s.StockActual) || 0;
      const enPedidoDeCompra = Number(s.EnPedidoDeCompra) || 0;

      let runwayMonths = null;
      if (monthlyRate > 0) runwayMonths = stockDisponible <= 0 ? 0 : stockDisponible / monthlyRate;

      // Runway "optimista": qué pasaría si TODO lo que ya está en pedido de
      // compra (OnOrder, columna EnPedidoDeCompra) llegara ahora mismo. NO
      // sabemos cuándo llegará en realidad -- OPOR.DocDueDate salió
      // confirmado NO confiable en esta instalación (ver
      // data_dictionary.md, seccion "FechaEntregaEsperada... NO sirve"), asi
      // que este numero es un techo (mejor caso), no una fecha ni una
      // promesa. runwayMonths (arriba) sigue siendo el numero conservador
      // -- solo lo que ya está físicamente disponible ahora.
      let runwayConPedido = null;
      if (monthlyRate > 0) {
        const stockConPedido = stockDisponible + enPedidoDeCompra;
        runwayConPedido = stockConPedido <= 0 ? 0 : stockConPedido / monthlyRate;
      }

      let severity, status, statusLabel;
      if (!directEdges.length) {
        severity = 0; status = 'sin-consumo'; statusLabel = 'Sin consumo en la ventana analizada';
      } else if (isStale) {
        severity = 1; status = 'stale'; statusLabel = `Sin consumo hace ${monthsSinceLastUse} meses`;
      } else if (runwayMonths === null) {
        severity = 1; status = 'sin-datos'; statusLabel = 'Sin datos de consumo';
      } else if (runwayMonths <= CRITICAL_MONTHS) {
        severity = 4; status = 'critical'; statusLabel = 'Crítico';
      } else if (runwayMonths <= WARNING_MONTHS) {
        severity = 3; status = 'warning'; statusLabel = 'Alerta';
      } else {
        severity = 2; status = 'good'; statusLabel = 'OK';
      }

      // Riesgo de desabasto: subclasifica los materiales ya "Crítico" (stock
      // físico se agota en <= CRITICAL_MONTHS) según si ya existe o no una
      // orden de compra abierta para ese ItemCode. No podemos confirmar SI
      // esa orden llegará a tiempo (ver nota de DocDueDate arriba) -- por
      // eso esto distingue "nada en camino todavía" (lo más urgente, hay
      // que generar la orden) de "ya hay algo en camino, pero no podemos
      // confirmar la fecha" (urgente igual, pero ya está en proceso).
      let riesgoDesabasto = null;
      if (status === 'critical') {
        riesgoDesabasto = enPedidoDeCompra > 0 ? 'pedido-en-camino' : 'sin-pedido';
      }

      const ptRatioMap = resolveRatioMap(s.ItemCode, new Set());
      const vasosPT = [...ptRatioMap.entries()].map(([pt, ratio]) => {
        const info = nodeInfo.get(pt) || {};
        const monthlyProduccion = monthlyProduccionByItem.get(pt) || 0;
        return {
          ItemPT: pt,
          DescripcionPT: info.Descripcion || '',
          FamiliaPT: info.Familia || '',
          ratio,
          monthlyProduccion,
          grupo: parseCupTipoTamaño(info.Descripcion),
          estado: parseEstadoDescripcion(info.Descripcion),
        };
      }).sort((a, b) => (b.ratio * b.monthlyProduccion) - (a.ratio * a.monthlyProduccion));

      // "Uso principal": se agrupa por tipo+tamaño de vaso (ej. "12oz DW")
      // en vez de por item PT individual, porque una misma bobina
      // típicamente alimenta muchos códigos PT que son físicamente el mismo
      // vaso con distinto arte de cliente (ej. "12DW-McCafé", "12DW-Jades",
      // "12DW-Krispy Kreme" son todos un vaso de 12oz doble pared) — agrupar
      // así evita que el "uso principal" se vea fragmentado en decenas de
      // "(+N más)" cuando en realidad es casi siempre el mismo tipo de vaso.
      // Los items sin patrón reconocible de tipo/tamaño se agrupan por su
      // propia descripción individual (no se mezclan entre sí a ciegas). El
      // detalle completo por item PT sigue disponible al hacer click en la
      // fila.
      const gruposUso = new Map();
      vasosPT.forEach(v => {
        const key = v.grupo ? v.grupo.label : ('__item__' + v.ItemPT);
        if (!gruposUso.has(key)) {
          // esTipoReal marca los grupos que sí vienen de un tipo+tamaño de
          // vaso reconocido (grupo.label, ej. "08oz DW") — los que caen al
          // fallback de descripción individual (item sin patrón reconocido)
          // quedan con esTipoReal:false y no aparecen en la vista "por
          // tipo de vaso" (getTiposVaso), porque ahí no representan un
          // tipo real sino un item suelto. tamaño/tipo (por separado, no
          // solo el label combinado) los usa getComponentCoverage() para
          // agregar Interior/Fondo a través de SW+DW+CC de un mismo tamaño.
          gruposUso.set(key, { label: v.grupo ? v.grupo.label : v.DescripcionPT, tamaño: v.grupo ? v.grupo.tamaño : null, tipo: v.grupo ? v.grupo.tipo : null, peso: 0, unidadesMes: 0, pesoActivo: 0, unidadesMesActivo: 0, items: new Set(), esTipoReal: !!v.grupo });
        }
        const g = gruposUso.get(key);
        g.peso += v.ratio * v.monthlyProduccion;
        // unidadesMes: unidades PT/mes de este grupo (sin ponderar por
        // ratio) -- junto con "peso" (kg/mes) da el kg-por-unidad promedio
        // del grupo (peso/unidadesMes), que es lo que usa la vista "por
        // tipo de vaso" para estimar cuántas unidades más se podrían
        // producir con el stock disponible de cada bobina.
        g.unidadesMes += v.monthlyProduccion;
        // FIX 2026-09-29 (pedido por Luigi -- "material asociado a un vaso
        // que ya no aplica"): pesoActivo/unidadesMesActivo son la MISMA suma
        // pero excluyendo los items PT marcados (DESCONTINUADO)/(DUPLICADO)
        // en su propia descripción (v.estado -- ver parseEstadoDescripcion).
        // Antes, Cobertura por componente sumaba TODO vasosPT sin filtrar
        // por esto: una bobina que en el pasado alimentó un vaso PT ya
        // descontinuado seguía "contando" ese consumo como si el vaso
        // siguiera vigente, inflando la cobertura de un tamaño/tipo que en
        // la práctica ya no se produce. (TRANSICION SÍ se cuenta aquí --
        // igual que esDescontinuadaODuplicada() a nivel de bobina, un
        // material en transición todavía está en uso real, no descontinuado
        // todavía.) getComponentCoverage() usa esta variante cuando el
        // toggle "Ocultar descontinuados/duplicados" está activo.
        if (v.estado !== 'DESCONTINUADO' && v.estado !== 'DUPLICADO') {
          g.pesoActivo += v.ratio * v.monthlyProduccion;
          g.unidadesMesActivo += v.monthlyProduccion;
        }
        g.items.add(v.ItemPT);
      });
      const gruposOrdenados = [...gruposUso.values()].sort((a, b) => b.peso - a.peso);
      const usoPrincipal = gruposOrdenados.length
        ? gruposOrdenados[0].label
          + (gruposOrdenados[0].items.size > 1 ? ` (${gruposOrdenados[0].items.size} artes)` : '')
          + (gruposOrdenados.length > 1 ? ` (+${gruposOrdenados.length - 1} más)` : '')
        : null;

      // Estimado de "vasos producibles con el stock disponible" para el
      // grupo principal (el que más consume esta bobina) -- kg disponibles
      // ÷ kg promedio por unidad de ese grupo (peso/unidadesMes, ponderado
      // por el mix real de items dentro del grupo). Si la bobina no tiene
      // un grupo de tipo real reconocido (solo fallback por item suelto),
      // igual se calcula sobre ese fallback -- mejor una estimación con el
      // dato que hay, que ninguna, siempre que quede claro a qué item/tipo
      // corresponde.
      const grupoPrincipal = gruposOrdenados[0] || null;
      const ratioPromedioPrincipal = (grupoPrincipal && grupoPrincipal.unidadesMes > 0) ? grupoPrincipal.peso / grupoPrincipal.unidadesMes : null;
      const unidadesPosiblesAprox = (ratioPromedioPrincipal && ratioPromedioPrincipal > 0) ? stockDisponible / ratioPromedioPrincipal : null;

      // Chequeo de calidad de dato pedido por Luigi (2026-09-14): una bobina
      // marcada "(DESCONTINUADO)" debería tener stock físico en 0 -- si
      // StockActual sigue mayor a 0, o todavía hay una orden de compra
      // abierta para ese item, es una inconsistencia que vale la pena
      // revisar en SAP (¿de verdad ya no se usa, o el prefijo se puso antes
      // de tiempo / sobró stock sin consumir?).
      const motivosInconsistencia = [];
      if (s.EstadoBobina === 'DESCONTINUADO') {
        if (stockActual > 0) motivosInconsistencia.push(`stock físico de ${fmt(stockActual)}`);
        if (enPedidoDeCompra > 0) motivosInconsistencia.push(`${fmt(enPedidoDeCompra)} todavía en pedido de compra`);
      }
      const inconsistenciaDescontinuado = motivosInconsistencia.length > 0;

      // Señal de reorden basada en lead time SAP (pedido de Luigi
      // 2026-09-14): cuando el material tiene OITM.LeadTime cargado, compara
      // el runway físico (convertido a días, ~30.4 días/mes) contra ese lead
      // time -- si el stock se agota antes de que llegaría un pedido nuevo
      // (asumiendo que se generara HOY), se marca para reordenar. Es una
      // señal ADICIONAL y más precisa que el semáforo genérico de
      // severidad (que usa umbrales fijos de 1/3 meses para todos los
      // materiales por igual) -- no reemplaza esa clasificación, solo la
      // complementa cuando hay dato real de lead time por item. Solo se
      // calcula si hay LeadTimeDias Y hay una tasa de consumo (runwayMonths
      // no nulo); si no hay ninguno de los dos, queda null ("sin dato para
      // evaluar"), no false.
      let reorderPorLeadTime = null;
      let runwayDiasVsLeadTime = null;
      if (s.LeadTimeDias && runwayMonths !== null) {
        runwayDiasVsLeadTime = runwayMonths * 30.4;
        reorderPorLeadTime = runwayDiasVsLeadTime <= s.LeadTimeDias;
      }

      return {
        Bobina: s.ItemCode,
        DescripcionBobina: s.Descripcion,
        Ancho: s.Ancho,
        Gsm: s.Gsm,
        Marca: s.Marca,
        Pe1: s.Pe1,
        Pe2: s.Pe2,
        BocaCodigo: s.BocaCodigo,
        BocaTamaño: s.BocaTamaño,
        EsFondo: s.EsFondo,
        EstadoBobina: s.EstadoBobina,
        inconsistenciaDescontinuado,
        motivosInconsistencia,
        UnidadConsumo: directEdges[0] ? directEdges[0].UnidadConsumo : s.UnidadInventario,
        StockDisponibleAprox: stockDisponible,
        StockActual: stockActual,
        EnPedidoDeCompra: enPedidoDeCompra,
        monthlyRate,
        runwayMonths,
        runwayConPedido,
        riesgoDesabasto,
        LeadTimeDias: s.LeadTimeDias,
        reorderPorLeadTime,
        runwayDiasVsLeadTime,
        lastUse,
        ordenesCount: directEdges.reduce((a, e) => a + e.orders.size, 0),
        monthsSinceLastUse,
        isStale,
        severity,
        status,
        statusLabel,
        vasosPT,
        usoPrincipal,
        unidadesPosiblesAprox,
        unidadesPosiblesTipo: grupoPrincipal ? grupoPrincipal.label : null,
        // Desglose completo (no solo el principal) de a qué tipo+tamaño de
        // vaso va cada porción del consumo mensual de esta bobina — lo usa
        // la vista "Materiales disponibles por tipo de vaso" para ir en la
        // dirección contraria (de tipo de vaso hacia bobinas candidatas).
        gruposUso: gruposOrdenados.map(g => ({ label: g.label, tamaño: g.tamaño, tipo: g.tipo, peso: g.peso, unidadesMes: g.unidadesMes, pesoActivo: g.pesoActivo, unidadesMesActivo: g.unidadesMesActivo, items: [...g.items], esTipoReal: g.esTipoReal })),
        RolComponente: s.RolComponente,
        RolDeclaradoEnSAP: s.RolDeclaradoEnSAP,
        FactorVasosPorMetroDeclarado: s.FactorVasosPorMetroDeclarado,
        PoFacturado: (poByItem.get(s.ItemCode) || { facturada: 0 }).facturada,
        PoPendienteNeto: Math.max((poByItem.get(s.ItemCode) || { pendienteBruto: 0 }).pendienteBruto - (poByItem.get(s.ItemCode) || { facturada: 0 }).facturada, 0),
        _hasStock: true,
      };
    });

    const ptActiveMaterials = new Map();
    materials.forEach(m => {
      if (m.isStale || m.status === 'sin-consumo') return;
      m.vasosPT.forEach(v => {
        if (!ptActiveMaterials.has(v.ItemPT)) ptActiveMaterials.set(v.ItemPT, []);
        ptActiveMaterials.get(v.ItemPT).push({ Bobina: m.Bobina, DescripcionBobina: m.DescripcionBobina, monthlyRate: m.monthlyRate });
      });
    });
    materials.forEach(m => {
      if (!m.isStale && m.status !== 'sin-consumo') { m.posiblesSucesores = []; return; }
      const candidates = new Map();
      m.vasosPT.forEach(v => {
        (ptActiveMaterials.get(v.ItemPT) || []).forEach(a => {
          if (a.Bobina === m.Bobina) return;
          if (!candidates.has(a.Bobina)) candidates.set(a.Bobina, { ...a, vasos: new Set() });
          candidates.get(a.Bobina).vasos.add(v.ItemPT);
        });
      });
      m.posiblesSucesores = [...candidates.values()]
        .map(c => ({ ...c, vasos: [...c.vasos] }))
        .sort((a, b) => b.monthlyRate - a.monthlyRate);
    });

    window.__mpStockWindow = { windowStart, windowEnd, monthsCovered };
  }

  function badgeClass(status) {
    if (status === 'critical') return 'badge-critical';
    if (status === 'warning') return 'badge-warning';
    if (status === 'good') return 'badge-good';
    return 'badge-neutral';
  }


  // Lista de tipos+tamaños de vaso reconocidos en el consumo actual, con el
  // consumo mensual total (sumado entre todas las bobinas que lo alimentan)
  // y cuántas bobinas distintas lo alimentan — para pintar los chips y
  // ordenar por relevancia (el tipo que más se produce primero).
  // "Exterior" solo aplica a variantes DOBLE PARED (incluye Boca Ancha, ej.
  // "DW-BA" -- tipoBase() le quita el sufijo). "Interior"/"Fondo" aplican a
  // cualquier tipo del mismo tamaño -- confirmado por Luigi 2026-09-17 que
  // SW y CC (Bebida Fría) usan la misma bobina que la pared interior/fondo
  // de un DW del mismo tamaño, así que su consumo se agrega junto.
  function tipoBase(tipo) { return String(tipo || '').split('-')[0]; }

  // FIX 2026-09-29 (pedido por Luigi -- "algunos vasos se agrupan con otros
  // que no usan el mismo material"): Boca Ancha (BA) SÍ cambia el corte de
  // la pared interior (boca más ancha = distinto molde/ancho de bobina),
  // así que un vaso "08oz BA" NO debe compartir tarjeta de cobertura con un
  // "08oz" normal aunque el número de oz sea el mismo -- parseCupTipoTamaño
  // ya codifica esto en tipo (sufijo "-BA"), pero antes getComponentCoverage
  // agrupaba solo por el dígito de tamaño (g.tamaño) y perdía esa señal,
  // mezclando bobinas que en la práctica no son intercambiables entre esos
  // dos vasos. esBocaAncha() la recupera; ver getComponentCoverage.
  function esBocaAncha(tipo) { return /-BA$/.test(String(tipo || '')); }

  // Etiqueta legible para un tamañoKey compuesto (ej. "08" -> "08oz",
  // "08-BA" -> "08oz Boca Ancha"). Usada tanto para los títulos de tarjeta
  // como para el badge "compartido" y la exportación a Excel, para que la
  // distinción BA quede visible en todos lados, no solo en el agrupamiento.
  function formatTamañoLabel(tamañoKey) {
    const key = String(tamañoKey || '');
    const ba = /-BA$/.test(key);
    const base = ba ? key.slice(0, -3) : key;
    return `${base}oz${ba ? ' Boca Ancha' : ''}`;
  }

  const ROL_ORDEN = ['Interior', 'Exterior', 'Fondo'];
  const ROL_ETIQUETAS = { Interior: 'Pared interior / única', Exterior: 'Pared exterior', Fondo: 'Fondo (Bottom Stock)' };

  // Resume un componente (rol) a partir de sus bobinas candidatas: stock y
  // consumo SUMADOS -- dentro de un mismo rol, varias bobinas son
  // proveedores/variantes alternas de la MISMA capa (no componentes
  // distintos que compitan por el mínimo, a diferencia de la versión
  // anterior que aproximaba esto con checkboxes a mano porque no había
  // forma de distinguir "otra capa" de "otro proveedor de la misma capa").
  // "Vasos posibles" = stock sumado ÷ kg-por-unidad (consumo sumado ÷
  // unidades/mes sumadas) de ese componente.
  function summarizeRole(entries) {
    if (!entries.length) return null;
    const stockTotal = entries.reduce((a, e) => a + (e.material.StockDisponibleAprox || 0), 0);
    const enPedidoTotal = entries.reduce((a, e) => a + (e.material.EnPedidoDeCompra || 0), 0);
    const pesoTotal = entries.reduce((a, e) => a + e.peso, 0);
    const unidadesMesTotal = entries.reduce((a, e) => a + e.unidadesMes, 0);

    // Facturado/Pendiente de compras (PoFacturado/PoPendienteNeto, ver
    // setComprasData() y el bloque poByItem en recompute()) -- pedido por
    // Luigi 2026-09-29 ("Stock + Facturado + Pendiente" como alcance de esta
    // vista), replicando FACTURADO(M)/PENDIENTE(M) del tab "Status MP" de su
    // Excel de referencia (Consumo Mensual.xlsx). Se suma el valor COMPLETO
    // del material por la MISMA razón que stockTotal/enPedidoTotal arriba: lo
    // ya facturado o lo que sigue pendiente en una orden de compra es un pool
    // físico compartido a nivel de bobina, no algo que se pueda repartir de
    // antemano entre los tamaños/roles que esa bobina alimenta -- cada
    // tarjeta ve el 100% optimista, igual que ya hace con el stock (ver
    // badge "compartido").
    const facturadoTotal = entries.reduce((a, e) => a + (e.material.PoFacturado || 0), 0);
    const pendienteTotal = entries.reduce((a, e) => a + (e.material.PoPendienteNeto || 0), 0);

    const runwayMeses = pesoTotal > 0 ? stockTotal / pesoTotal : null;
    // Ratios "meses de cobertura" análogos a STOCK:REQ / FACT:REQ / PEND:REQ
    // / STK+FCT:REQ / STK+FCT+PEND:REQ del tab "Status MP" del Excel de
    // Luigi -- pesoTotal hace aquí el papel de "REQ" (consumo mensual real
    // de este componente, ya calculado del grafo de consumo BEAS).
    const runwayFacturadoMeses = pesoTotal > 0 ? facturadoTotal / pesoTotal : null;
    const runwayPendienteMeses = pesoTotal > 0 ? pendienteTotal / pesoTotal : null;
    const runwayStockFacturadoMeses = pesoTotal > 0 ? (stockTotal + facturadoTotal) / pesoTotal : null;
    const runwayTotalMeses = pesoTotal > 0 ? (stockTotal + facturadoTotal + pendienteTotal) / pesoTotal : null;

    // Conversión metros -> vasos (pedido por Luigi 2026-09-29 -- "SAP tracks
    // the linear meters of paper... Ya can use the cup/M ratio that is in
    // the tab 'Consumos->MP'"): POR BOBINA (no un factor agregado del rol),
    // el factor DECLARADO (e.material.FactorVasosPorMetroDeclarado, columna
    // opcional en SAP -- ver setStockData) gana sobre el INFERIDO del propio
    // consumo real de esa bobina en este rol/tamaño (unidadesMes ÷ peso --
    // vasos producidos por metro consumido; mismo patrón "declarado gana
    // sobre inferido" que ya usa RolComponente/parseRolComponente). Se
    // convierte cada bobina con SU PROPIO factor y se suman los resultados
    // (no se mezcla un factor promedio del rol entero) -- así una bobina con
    // factor declarado no queda contaminada por el factor inferido de otra
    // bobina del mismo rol. Las bobinas sin ninguna base de conversión (ni
    // declarado ni consumo real propio, peso<=0) quedan fuera de los totales
    // en vasos y su stock se reporta aparte en stockSinFactorVasos, para que
    // la UI pueda avisar que ese stock no se puede expresar en vasos con el
    // dato disponible hoy en vez de contarlo silenciosamente como 0.
    let vasosPosibles = 0, vasosFacturado = 0, vasosPendiente = 0, vasosConsumoMensual = 0, vasosEnPedido = 0;
    let algunFactor = false;
    let stockSinFactorVasos = 0;
    entries.forEach(e => {
      const declarado = e.material.FactorVasosPorMetroDeclarado;
      // factorBase (consumo real completo de la bobina, ver consumoRealBobina) gana
      // sobre unidadesMes/peso del rol: la bobina ya cuenta en una sola fila.
      const inferido = (e.factorBase && e.factorBase > 0) ? e.factorBase : (e.peso > 0 ? e.unidadesMes / e.peso : null);
      const factor = (declarado && declarado > 0) ? declarado : inferido;
      e.factorVasosPorMetro = (factor && factor > 0) ? factor : null;
      e.factorVasosPorMetroEsDeclarado = !!(declarado && declarado > 0);
      if (e.factorVasosPorMetro === null) {
        stockSinFactorVasos += (e.material.StockDisponibleAprox || 0);
        return;
      }
      algunFactor = true;
      const f = e.factorVasosPorMetro;
      vasosPosibles += (e.material.StockDisponibleAprox || 0) * f;
      vasosFacturado += (e.material.PoFacturado || 0) * f;
      vasosPendiente += (e.material.PoPendienteNeto || 0) * f;
      vasosConsumoMensual += e.peso * f;
      vasosEnPedido += (e.material.EnPedidoDeCompra || 0) * f;
    });
    if (!algunFactor) {
      vasosPosibles = vasosFacturado = vasosPendiente = vasosConsumoMensual = vasosEnPedido = null;
    }
    const vasosPosiblesConPedido = (vasosPosibles !== null) ? vasosPosibles + vasosEnPedido : null;
    const vasosStockFacturado = (vasosPosibles !== null) ? vasosPosibles + vasosFacturado : null;
    const vasosTotal = (vasosPosibles !== null) ? vasosPosibles + vasosFacturado + vasosPendiente : null;

    return {
      materiales: entries.sort((a, b) => b.peso - a.peso),
      stockTotal, enPedidoTotal, pesoTotal, unidadesMesTotal,
      facturadoTotal, pendienteTotal,
      runwayMeses, runwayFacturadoMeses, runwayPendienteMeses, runwayStockFacturadoMeses, runwayTotalMeses,
      vasosPosibles, vasosPosiblesConPedido, vasosFacturado, vasosPendiente, vasosStockFacturado, vasosTotal, vasosConsumoMensual,
      stockSinFactorVasos,
    };
  }

  // ===========================================================================
  // FILAS FIJAS DE COBERTURA (REDISEÑO 2026-10-27, pedido por Luigi)
  // ---------------------------------------------------------------------------
  // "Materiales disponibles por tipo de vaso" deja de armarse con el tamaño/
  // tipo que se infiere del consumo real de cada bobina (una bobina usada en
  // 12oz y 16oz salía en dos tarjetas, y todo lo que no tenía rol declarado
  // en SAP quedaba fuera) y pasa a 9 filas fijas + "Otros". Cada bobina se
  // asigna a UNA sola fila y a UN solo rol (Interior / Exterior / Fondo), así
  // que ningún material se cuenta dos veces.
  //
  // De dónde sale la asignación: FILA_BOBINA sale de la hoja "Bobinas MP" del
  // archivo RolComponente_Bobinas_MP_template.xlsx (columnas Rol del
  // componente + Notas, llenadas a mano por Luigi para las 83 bobinas del
  // grupo 110). Es un mapa PROVISIONAL dentro del código: cuando esos datos
  // estén cargados en SAP (U_USO / U_USO_PREVISTO) se cambia la fuente, no
  // la lógica. Una bobina que no esté en el mapa (código nuevo) cae sola en
  // "Otros" hasta que se agregue.
  //
  // Qué papeles cuenta cada fila (los tres roles ya existían; lo nuevo es qué
  // roles aplican a cada fila):
  // (ajustado 2026-10-27 a pedido de Luigi: las filas de vaso ven SOLO el
  // papel de pared y los fondos tienen filas propias)
  //   SW (8oz, 8oz BA, 12/16oz), CC (12, 16, 21, 30): pared interior
  //   DW (8oz, 8oz BA, 12/16oz): SOLO pared exterior (la pared interior de un
  //      DW es la misma del SW del mismo tamaño y ya cuenta ahí)
  //   Fondo (8oz, 8oz BA, 12/16oz, 12CC, 16CC, 21CC, 30CC): bottom stock,
  //      compartido por el SW y el DW de ese tamaño
  // "Otros": tazones (TZ), fondos BS sin tamaño, bobinas marcadas OTRO y
  // cualquier bobina que no esté en el mapa.
  // ===========================================================================
  const FILAS_VASO = [
    // Paredes (un solo papel por fila: nunca se suma pared con fondo)
    { key: '8SW', label: '8oz SW', roles: ['Interior'] },
    { key: '8DW', label: '8oz DW', roles: ['Exterior'] },
    { key: '8BASW', label: '8oz BA SW', roles: ['Interior'] },
    { key: '8BADW', label: '8oz BA DW', roles: ['Exterior'] },
    { key: '1216SW', label: '12/16oz SW', roles: ['Interior'] },
    { key: '1216DW', label: '12/16oz DW', roles: ['Exterior'] },
    { key: '12CC', label: '12 CC', roles: ['Interior'] },
    { key: '16CC', label: '16 CC', roles: ['Interior'] },
    { key: '21CC', label: '21 CC', roles: ['Interior'] },
    { key: '30CC', label: '30 CC', roles: ['Interior'] },
    // Fondos (Bottom Stock), por separado de las paredes
    { key: 'F8', label: '8oz Fondo', roles: ['Fondo'] },
    { key: 'F8BA', label: '8oz BA Fondo', roles: ['Fondo'] },
    { key: 'F1216', label: '12/16oz Fondo', roles: ['Fondo'] },
    { key: 'F12CC', label: '12 CC Fondo', roles: ['Fondo'] },
    { key: 'F16CC', label: '16 CC Fondo', roles: ['Fondo'] },
    { key: 'F21CC', label: '21 CC Fondo', roles: ['Fondo'] },
    { key: 'F30CC', label: '30 CC Fondo', roles: ['Fondo'] },
  ];
  const FILA_BOBINA = {
    MP00012: ['8SW', 'Interior'], MP00018: ['30CC', 'Interior'], MP00019: ['1216DW', 'Exterior'], MP00022: ['8SW', 'Interior'],
    MP00023: ['F8', 'Fondo'], MP00024: ['1216SW', 'Interior'], MP00025: ['F1216', 'Fondo'], MP00026: ['F1216', 'Fondo'],
    MP00028: ['F30CC', 'Fondo'], MP00030: ['8SW', 'Interior'], MP00031: ['F12CC', 'Fondo'], MP00032: ['F8', 'Fondo'],
    MP00033: ['1216SW', 'Interior'], MP00034: ['16CC', 'Interior'], MP00035: ['F1216', 'Fondo'], MP00036: ['F16CC', 'Fondo'],
    MP00037: ['F1216', 'Fondo'], MP00039: ['F21CC', 'Fondo'], MP00040: ['F30CC', 'Fondo'], MP00041: ['8SW', 'Interior'],
    MP00043: ['30CC', 'Interior'], MP00044: ['12CC', 'Interior'], MP00045: ['8DW', 'Exterior'], MP00046: ['1216DW', 'Exterior'],
    MP00047: ['8DW', 'Exterior'], MP00051: ['1216DW', 'Exterior'], MP00052: ['1216DW', 'Exterior'], MP00053: ['F12CC', 'Fondo'],
    MP00054: ['F8', 'Fondo'], MP00055: ['1216SW', 'Interior'], MP00056: ['16CC', 'Interior'], MP00057: ['F1216', 'Fondo'],
    MP00058: ['21CC', 'Interior'], MP00059: ['F16CC', 'Fondo'], MP00060: ['F1216', 'Fondo'], MP00062: ['F21CC', 'Fondo'],
    MP00064: ['F30CC', 'Fondo'], MP00066: ['8SW', 'Interior'], MP00067: ['30CC', 'Interior'], MP00068: ['12CC', 'Interior'],
    MP00069: ['21CC', 'Interior'], MP00070: ['1216DW', 'Exterior'], MP00471: ['1216DW', 'Exterior'], MP00491: ['1216DW', 'Exterior'],
    MP00492: ['8DW', 'Exterior'], MP00536: ['30CC', 'Interior'], MP00545: ['1216DW', 'Exterior'], MP00546: ['8DW', 'Exterior'],
    MP00547: ['1216DW', 'Exterior'], MP00548: ['8DW', 'Exterior'], MP00564: ['1216DW', 'Exterior'], MP00565: ['8DW', 'Exterior'],
    MP00566: ['8BASW', 'Interior'], MP00567: ['F8BA', 'Fondo'], MP00594: ['F8', 'Fondo'], MP00595: ['F1216', 'Fondo'],
    MP00596: ['F1216', 'Fondo'], MP00604: ['1216DW', 'Exterior'], MP00605: ['8DW', 'Exterior'], MP00607: ['1216DW', 'Exterior'],
    MP00608: ['8DW', 'Exterior'], MP00620: ['1216SW', 'Interior'],
    MP00020: ['1216SW', 'Interior'], MP00568: ['8BADW', 'Exterior'], MP00609: ['8BADW', 'Exterior'],
  };
  const MOTIVO_OTROS = {
    MP00011: "Tazón (TZ): no está entre las filas de vaso",
    MP00013: "Sin uso en vasos (marcada OTRO / No aplica)",
    MP00014: "Fondo (BS) sin tamaño definido",
    MP00015: "Sin uso en vasos (marcada OTRO / No aplica)",
    MP00016: "Sin uso en vasos (marcada OTRO / No aplica)",
    MP00017: "Sin uso en vasos (marcada OTRO / No aplica)",
    MP00021: "Tazón (TZ): no está entre las filas de vaso",
    MP00027: "Tazón (TZ): no está entre las filas de vaso",
    MP00029: "Tazón (TZ): no está entre las filas de vaso",
    MP00038: "Tazón (TZ): no está entre las filas de vaso",
    MP00042: "Fondo (BS) sin tamaño definido",
    MP00048: "Fondo (BS) sin tamaño definido",
    MP00049: "Tazón (TZ): no está entre las filas de vaso",
    MP00050: "Fondo (BS) sin tamaño definido",
    MP00061: "Tazón (TZ): no está entre las filas de vaso",
    MP00063: "Fondo (BS) sin tamaño definido",
    MP00065: "Tazón (TZ): no está entre las filas de vaso",
    MP00532: "Fondo (BS) sin tamaño definido",
  };

  // ===========================================================================
  // BASE DE CONSUMO: HISTÓRICO vs ESPERADO (2026-10-28, pedido por Luigi)
  // ---------------------------------------------------------------------------
  // Archivo "Parámetros PT" (plantilla Parametros_PT_Vasos_Papel_template.xlsx,
  // hojas PT_Parametros y Migraciones) que se carga a mano mientras no existan
  // los campos U_ en SAP. Por código PT trae el consumo ESPERADO mensual en
  // vasos (vacío = no declarado, 0 = cero declarado), el estado de vida y el
  // patrón de demanda. Con eso cada fila de "Materiales disponibles por tipo
  // de vaso" se puede calcular con:
  //   - Histórico: producción real de BEAS (promedio mensual de la ventana),
  //     ajustada por las migraciones de código CONFIRMADAS (el % del consumo
  //     del código anterior pasa al código nuevo).
  //   - Esperado: el consumo esperado declarado; un PT sin esperado declarado
  //     (ej. los que se trabajan por pedido) cae a su histórico.
  // El esperado se convierte a metros de bobina con la misma relación
  // metros-por-unidad que ya sale del consumo real de BEAS para ese PT.
  // ===========================================================================
  let paramsPT = new Map();      // ItemCode PT -> { estado, patron, esperado|null, vpu, histVentas, desc }
  let migraciones = [];          // confirmadas: { de, a, pct }
  let paramsInfo = null;         // { archivo, nPT, nEsperado, nCero, nMig, nCli, migSinDatos }
  // Consumo por cliente (2026-10-29): las migraciones dependen del cliente
  // (unos migran y otros no). La parte "cuánto consume cada cliente de cada
  // PT" sale de la consulta consumo_cliente_pt.sql (en vivo o subida a mano)
  // y, si no hay consulta, de la columna "Consumo Mensual 12 meses SAP" de la
  // hoja Consumo_por_Cliente del archivo de parámetros.
  let cliSapLive = [];           // filas de la consulta
  let cliFile = [];              // filas de la hoja Consumo_por_Cliente: { cli, pt, udm, sap }
  let custVasosByPT = new Map(); // PT -> Map(cliente -> vasos/mes)
  let custFuente = '';
  let modoBaseGlobal = 'historico';
  const modoFila = {};           // key de fila -> 'historico' | 'pronostico' | 'esperado' (ausente = usa la base global)
  let ptProduccionMes = new Map();
  let ventanaConsumo = null;       // { desde, hasta } del consumo consultado a SAP
  let produccionEnVasos = false;   // la unidad de BEAS ya se convirtió con UnidadProducida
  // Pronóstico de ventas 2027 (2026-12-30): tercera base de consumo. Se lee
  // directo del Excel "Plan_Produccion_2027_Cantidades_por_Mes.xlsx" (hoja
  // "Cantidades 2027": una fila por artículo, cantidades por mes en la unidad
  // de venta de SAP = cajas). Se convierte a vasos con los vasos por caja del
  // PT (archivo de parámetros > UDM del stock PT > supuesto por tipo de vaso).
  let pron = null;               // { archivo, anio, rows: Map(code -> {desc, fam, m:[12]}) }
  let pronHorizonte = 3;         // meses del promedio (3 | 6 | 12)
  let pronEstado = null;         // resumen para el panel de estado
  let stockPTUdm = new Map();    // PT -> UnidadInventario (consulta stock_pt_vasos_papel.sql)
  let efCache = new Map();
  function invalidarCache() { efCache = new Map(); }
  function hoy() { return (typeof window !== 'undefined' && window.__mpHoy) ? new Date(window.__mpHoy) : new Date(); }
  const MODOS = ['historico', 'pronostico', 'esperado'];
  const MODO_NOMBRE = { historico: 'Histórico', pronostico: 'Pronóstico 2027', esperado: 'Esperado' };
  const MODO_CLAVE = { historico: 'H', pronostico: 'P', esperado: 'E' };
  let unidadBeas = { modo: 'vasos', detectado: false, nV: 0, nC: 0, tot: 0 };

  function sinAcentos(s) { return String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase(); }
  function pickCol(row, prefijo) {
    const k = Object.keys(row).find(h => sinAcentos(h).startsWith(prefijo));
    return k === undefined ? null : row[k];
  }
  function numOrNull(v) {
    if (v === null || v === undefined || v === '') return null;
    if (typeof v === 'number') return isFinite(v) ? v : null;
    const n = Number(String(v).replace(/,/g, '').replace(/%/g, ''));
    return isNaN(n) ? null : n;
  }

  function vasosPorUdm(udm) {
    const m = /(\d+)\s*U\b/i.exec(String(udm == null ? '' : udm));
    return m ? Number(m[1]) : null;
  }
  function rebuildCustVasos() {
    custVasosByPT = new Map();
    custFuente = '';
    const add = (pt, cli, udm, consumo) => {
      if (!pt || !cli || !(consumo > 0)) return;
      const vpu = vasosPorUdm(udm) || (paramsPT.get(pt) && paramsPT.get(pt).vpu) || null;
      if (!vpu) return;
      if (!custVasosByPT.has(pt)) custVasosByPT.set(pt, new Map());
      const mp = custVasosByPT.get(pt);
      mp.set(cli, (mp.get(cli) || 0) + consumo * vpu);
    };
    if (cliSapLive.length) {
      cliSapLive.forEach(r => add(String(r.CodigoProducto || '').trim(), String(r.CodigoCliente || '').trim(), r.UDM, numOrNull(r.ConsumoMensual12m)));
      custFuente = 'consulta';
    } else if (cliFile.some(r => r.sap !== null)) {
      cliFile.forEach(r => add(r.pt, r.cli, r.udm, r.sap));
      custFuente = 'archivo';
    }
  }
  function setConsumoClienteData(rows) {
    cliSapLive = Array.isArray(rows) ? rows : [];
    invalidarCache();
    rebuildCustVasos();
    contarMigSinDatos();
    syncBaseToggle();
    render();
  }
  function contarMigSinDatos() {
    const n = migraciones.filter(m => m.cliente && !custVasosByPT.has(m.de)).length;
    if (paramsInfo) paramsInfo.migSinDatos = n;
  }
  // Fracción del consumo del PT anterior que corresponde al cliente de la
  // migración (sin cliente = todos los clientes = 1).
  function shareMigracion(m) {
    if (!m.cliente) return 1;
    const mp = custVasosByPT.get(m.de);
    if (!mp) return 0;
    let tot = 0; mp.forEach(v => { tot += v; });
    return tot > 0 ? (mp.get(m.cliente) || 0) / tot : 0;
  }

  function setParametrosPT(ptRows, migRows, archivo, cliRows) {
    paramsPT = new Map();
    migraciones = [];
    cliFile = (cliRows || []).map(r => ({
      cli: String(pickCol(r, 'codigo cliente') || '').trim(),
      pt: String(pickCol(r, 'codigo de producto') || '').trim(),
      udm: pickCol(r, 'udm'),
      sap: numOrNull(pickCol(r, 'consumo mensual 12')),
    })).filter(r => r.pt);
    (ptRows || []).forEach(r => {
      const code = String(pickCol(r, 'itemcode') || '').trim();
      if (!code) return;
      paramsPT.set(code, {
        desc: pickCol(r, 'descripcion pt') || '',
        estado: String(pickCol(r, 'estado de vida') || '').trim(),
        patron: String(pickCol(r, 'patron de demanda') || '').trim(),
        esperado: numOrNull(pickCol(r, 'consumo esperado')),
        vpu: numOrNull(pickCol(r, 'vasos por unidad')),
        histVentas: numOrNull(pickCol(r, 'promedio historico (vasos')),
        ajustePron: numOrNull(pickCol(r, 'pronostico: ajuste')),
        generico: sinAcentos(pickCol(r, 'generico')),
        corridaMin: numOrNull(pickCol(r, 'corrida minima')),
      });
    });
    (migRows || []).forEach(r => {
      const de = String(pickCol(r, 'codigo anterior') || '').trim();
      const a = String(pickCol(r, 'codigo nuevo') || '').trim();
      const conf = sinAcentos(pickCol(r, 'confirmado'));
      if (!de || !a || de === a || (conf !== 'si' && conf !== 's')) return;
      let pct = numOrNull(pickCol(r, '% del consumo'));
      if (pct === null) pct = 1; else if (pct > 1) pct = pct / 100;
      const ap = sinAcentos(pickCol(r, 'aplica a'));
      const aplica = ap.startsWith('pron') ? 'pronostico' : (ap.startsWith('amb') ? 'ambos' : 'historico');
      migraciones.push({ de, a, pct: Math.max(0, Math.min(1, pct)), cliente: String(pickCol(r, 'codigo cliente') || '').trim(), aplica });
    });
    let nEsp = 0, nCero = 0;
    paramsPT.forEach(p => { if (p.esperado !== null) { nEsp++; if (p.esperado === 0) nCero++; } });
    paramsInfo = paramsPT.size ? { archivo: archivo || '', nPT: paramsPT.size, nEsperado: nEsp, nCero, nMig: migraciones.length, nCli: cliFile.length, migSinDatos: 0 } : null;
    rebuildCustVasos();
    contarMigSinDatos();
    // Al cargar el archivo la base global se queda en Histórico: los números
    // no cambian solos; el usuario elige Esperado (global o por fila).
    modoBaseGlobal = pron ? 'pronostico' : 'historico';
    Object.keys(modoFila).forEach(k => delete modoFila[k]);
    invalidarCache();
    syncBaseToggle();
    render();
  }

  const LS_PARAMS = 'statusmp.paramsPT.v1';
  function restaurarParametrosGuardados() {
    try {
      const raw = localStorage.getItem(LS_PARAMS);
      if (!raw) return;
      const o = JSON.parse(raw);
      if (o && Array.isArray(o.pt) && o.pt.length) setParametrosPT(o.pt, o.mg || [], (o.archivo || 'Parámetros PT') + ' (guardado el ' + o.fecha + ')', o.cli || []);
    } catch (_) { /* almacenamiento no disponible o dato corrupto: se ignora */ }
  }
  function quitarParametros() {
    try { localStorage.removeItem(LS_PARAMS); } catch (_) {}
    setParametrosPT([], [], '', []);
  }

  function cargarParametrosArchivo(file) {
    if (typeof XLSX === 'undefined') { alert('La librería para leer Excel no cargó.'); return; }
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const wb = XLSX.read(new Uint8Array(e.target.result), { type: 'array', cellDates: true });
        const shPT = wb.Sheets['PT_Parametros'];
        if (!shPT) { alert('El archivo no tiene la hoja "PT_Parametros".'); return; }
        // Los encabezados están en la fila 4 (las filas 1-3 son título y leyenda).
        const pt = XLSX.utils.sheet_to_json(shPT, { defval: null, raw: true, range: 3 });
        const shMig = wb.Sheets['Migraciones'];
        const mg = shMig ? XLSX.utils.sheet_to_json(shMig, { defval: null, raw: true, range: 3 }) : [];
        const shCli = wb.Sheets['Consumo_por_Cliente'];
        const cli = shCli ? XLSX.utils.sheet_to_json(shCli, { defval: null, raw: true, range: 3 }) : [];
        setParametrosPT(pt, mg, file.name, cli);
        try { localStorage.setItem(LS_PARAMS, JSON.stringify({ archivo: file.name, fecha: new Date().toISOString().slice(0, 10), pt, mg, cli: cli.map(r => ({ 'Código Cliente': pickCol(r, 'codigo cliente'), 'Código de Producto': pickCol(r, 'codigo de producto'), 'UDM': pickCol(r, 'udm'), 'Consumo Mensual 12 meses SAP': pickCol(r, 'consumo mensual 12') })) })); } catch (_) { /* sin almacenamiento: queda solo en esta sesión */ }
      } catch (err) {
        console.error(err);
        alert('Error leyendo ' + file.name + ': ' + err.message);
      }
    };
    reader.readAsArrayBuffer(file);
  }

  // ---- Archivo del pronóstico 2027 ------------------------------------------
  // Hoja "Cantidades 2027": fila de encabezados con "Código artículo" ... Ene..Dic.
  // Se guardan solo los artículos de vasos de papel (familia "PT VASOS PAPEL").
  const LS_PRON = 'statusmp.pronostico.v1';
  function parsePronosticoHoja(aoa) {
    const hIdx = aoa.findIndex(r => r && sinAcentos(r[0]).startsWith('codigo articulo'));
    if (hIdx < 0) return null;
    const hdr = aoa[hIdx].map(sinAcentos);
    const iDesc = hdr.findIndex(h => h.startsWith('descripcion'));
    const iFam = hdr.findIndex(h => h.startsWith('familia'));
    const idxMes = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'].map(m => hdr.findIndex(h => h === m));
    if (idxMes.some(i => i < 0)) return null;
    const titulo = String((aoa[0] && aoa[0].find(c => c)) || '');
    const am = /\b(20\d\d)\b/.exec(titulo);
    const rows = [];
    for (let i = hIdx + 1; i < aoa.length; i++) {
      const r = aoa[i];
      const code = String((r && r[0]) || '').trim();
      if (!/^[A-Z]{2}\d+/.test(code)) continue;
      rows.push({ code, desc: iDesc >= 0 ? r[iDesc] : '', fam: iFam >= 0 ? r[iFam] : '', m: idxMes.map(k => numPron(r[k])) });
    }
    return { rows, anio: am ? Number(am[1]) : 2027 };
  }
  function soloVasosPapel(rows) {
    const v = rows.filter(r => /vasos\s+papel/i.test(sinAcentos(r.fam)));
    return v.length ? v : rows;
  }
  function cargarPronosticoArchivo(file) {
    if (typeof XLSX === 'undefined') { alert('La librería para leer Excel no cargó.'); return; }
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const wb = XLSX.read(new Uint8Array(e.target.result), { type: 'array', cellDates: true });
        const nombre = wb.SheetNames.find(n => sinAcentos(n).startsWith('cantidades')) || wb.SheetNames[0];
        const aoa = XLSX.utils.sheet_to_json(wb.Sheets[nombre], { header: 1, defval: null, raw: true });
        const res = parsePronosticoHoja(aoa);
        if (!res || !res.rows.length) { alert('No encontré la tabla de cantidades por mes (encabezados "Código artículo", Ene … Dic) en ' + file.name + '.'); return; }
        const rows = soloVasosPapel(res.rows);
        setPronosticoData(rows, file.name, res.anio);
        try { localStorage.setItem(LS_PRON, JSON.stringify({ archivo: file.name, fecha: new Date().toISOString().slice(0, 10), anio: res.anio, rows })); } catch (_) { /* sin almacenamiento */ }
      } catch (err) {
        console.error(err);
        alert('Error leyendo ' + file.name + ': ' + err.message);
      }
    };
    reader.readAsArrayBuffer(file);
  }
  function restaurarPronosticoGuardado() {
    try {
      const raw = localStorage.getItem(LS_PRON);
      if (!raw) return;
      const o = JSON.parse(raw);
      if (o && Array.isArray(o.rows) && o.rows.length) setPronosticoData(o.rows, (o.archivo || 'Pronóstico 2027') + ' (guardado el ' + o.fecha + ')', o.anio);
    } catch (_) { /* dato corrupto o sin almacenamiento */ }
  }
  function quitarPronostico() {
    try { localStorage.removeItem(LS_PRON); } catch (_) {}
    setPronosticoData([], '', 0);
  }

  // La producción de BEAS (CantidadBuenaProducida) puede venir en vasos o en
  // cajas. Se detecta comparando, para los PT que están en el archivo de
  // parámetros, el promedio mensual de BEAS contra el promedio mensual
  // facturado en vasos (columna "Promedio histórico (vasos/mes)"): si el
  // cociente ronda 1 está en vasos; si ronda los vasos por caja, en cajas.
  // Solo hace falta si el consumo no trae UnidadProducida.
  function detectarUnidadProduccion() {
    if (produccionEnVasos) { unidadBeas = { modo: 'vasos', detectado: true, nV: 0, nC: 0, tot: 0 }; return; }
    let nV = 0, nC = 0, tot = 0;
    paramsPT.forEach((p, code) => {
      const prod = ptProduccionMes.get(code);
      if (!(prod > 0) || !(p.histVentas > 0)) return;
      tot++;
      const r = p.histVentas / prod;
      if (r >= 0.4 && r <= 2.5) nV++;
      if (p.vpu > 1 && r / p.vpu >= 0.4 && r / p.vpu <= 2.5) nC++;
    });
    let modo = 'vasos', detectado = false;
    if (tot >= 5) {
      if (nC > nV && nC / tot >= 0.5) { modo = 'cajas'; detectado = true; }
      else if (nV / tot >= 0.5) detectado = true;
    }
    unidadBeas = { modo, detectado, nV, nC, tot };
  }

  // Vasos por unidad de inventario (caja) de un PT. Prioridad: archivo de
  // parámetros > UDM de la consulta de stock PT ("CAJA 500U") > supuesto por
  // tipo de vaso en la descripción (DW 500, SW 1000, según el empaque de SYS).
  function vpuDe(pt) {
    const p = paramsPT.get(pt);
    if (p && p.vpu > 0) return { v: p.vpu, fuente: 'parametros' };
    const u = vasosPorUdm(stockPTUdm.get(pt));
    if (u) return { v: u, fuente: 'stock' };
    const r = pron && pron.rows.get(pt);
    const d = (p && p.desc) || (r && r.desc) || '';
    if (/DOBLE\s+PARED|\bDW\b/i.test(d)) return { v: 500, fuente: 'supuesto' };
    if (/PARED\s+(SENCILLA|SIMPLE)|SENCILLO|\bSW\b/i.test(d)) return { v: 1000, fuente: 'supuesto' };
    return { v: null, fuente: 'ninguna' };
  }
  function escalaVasos(pt) {
    if (unidadBeas.modo !== 'cajas') return 1;
    const v = vpuDe(pt).v;
    return v > 0 ? v : 1;
  }
  function vasosHist(pt) { return (ptProduccionMes.get(pt) || 0) * escalaVasos(pt); }

  // ---- Pronóstico 2027 -------------------------------------------------------
  function numPron(v) {
    if (v === null || v === undefined || v === '') return 0;
    if (typeof v === 'number') return isFinite(v) ? v : 0;
    let t = String(v).trim();
    if (t === '' || t === '-' || t === '—') return 0;
    let neg = false;
    if (/^\(.*\)$/.test(t)) { neg = true; t = t.slice(1, -1); }
    const n = Number(t.replace(/,/g, ''));
    return isNaN(n) ? 0 : (neg ? -n : n);
  }
  const MESES_ES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
  // Ventana de meses del promedio: empieza el mes siguiente al actual (o en
  // enero si el pronóstico es de un año futuro) y dura pronHorizonte meses.
  function ventanaPron() {
    const n = pronHorizonte;
    const h = hoy();
    const anio = pron ? pron.anio : h.getFullYear();
    let ini = 0;
    if (h.getFullYear() === anio) ini = Math.min(h.getMonth() + 1, 12 - n);
    else if (h.getFullYear() > anio) ini = 12 - n;
    return { ini, n, label: n === 12 ? 'Año ' + anio : MESES_ES[ini] + '–' + MESES_ES[ini + n - 1] + ' ' + anio };
  }
  // Promedio mensual del pronóstico del PT (vasos/mes) en la ventana, ANTES de migraciones.
  function vasosPronBruto(pt) {
    const p = paramsPT.get(pt);
    if (p && p.ajustePron !== null && p.ajustePron !== undefined) return Math.max(p.ajustePron, 0);
    const r = pron && pron.rows.get(pt);
    if (!r) return 0;
    const w = ventanaPron();
    let sum = 0;
    for (let i = w.ini; i < w.ini + w.n; i++) sum += r.m[i] || 0;
    const vpu = vpuDe(pt).v;
    if (!(vpu > 0)) return 0;
    return Math.max(sum / w.n, 0) * vpu;
  }
  function setPronosticoData(rows, archivo, anio) {
    if (!rows || !rows.length) { pron = null; }
    else {
      const mp = new Map();
      rows.forEach(r => {
        const code = String(r.code || '').trim();
        if (!code) return;
        const m = [];
        for (let i = 0; i < 12; i++) m.push(numPron((r.m || [])[i]));
        mp.set(code, { desc: r.desc || '', fam: r.fam || '', m });
      });
      pron = { archivo: archivo || '', anio: anio || 2027, rows: mp };
    }
    invalidarCache();
    if (pron) { modoBaseGlobal = 'pronostico'; }
    else if (modoBaseGlobal === 'pronostico') modoBaseGlobal = 'historico';
    Object.keys(modoFila).forEach(k => { if (modoFila[k] === 'pronostico' && !pron) delete modoFila[k]; });
    syncBaseToggle();
    render();
  }
  function setPronHorizonte(n) {
    pronHorizonte = [3, 6, 12].includes(Number(n)) ? Number(n) : 3;
    invalidarCache();
    syncBaseToggle();
    render();
  }
  function setStockPTData(rows) {
    stockPTUdm = new Map();
    normalizeRows(rows || [], ['ItemCode', 'UnidadInventario']).forEach(r => {   // tolera encabezados en mayúsculas (HANA)
      const c = String(r.ItemCode || '').trim();
      if (c && r.UnidadInventario) stockPTUdm.set(c, r.UnidadInventario);
    });
    invalidarCache();
    syncBaseToggle();
    render();
  }

  // ---- Consumo efectivo de un PT en una base, con migraciones en cadena ------
  function aplicaMigracion(m, modo) {
    return modo === 'pronostico' ? (m.aplica === 'pronostico' || m.aplica === 'ambos') : (m.aplica === 'historico' || m.aplica === 'ambos');
  }
  function baseVasos(pt, modo) { return modo === 'pronostico' ? vasosPronBruto(pt) : vasosHist(pt); }
  // pre(pt) = base + lo que le llega por migración (incluye lo que a su vez le
  // llegó al código anterior: cadenas A->B->C). Lo que sale de pt se calcula
  // sobre pre(pt), no sobre su base, para que la cadena no pierda volumen.
  function vasosMigrados(pt, modo) {
    const migs = migraciones.filter(m => aplicaMigracion(m, modo));
    if (!migs.length) return baseVasos(pt, modo);
    const memo = new Map();
    const pre = (p, vis) => {
      if (memo.has(p)) return memo.get(p);
      if (vis.has(p)) return baseVasos(p, modo);
      vis.add(p);
      let v = baseVasos(p, modo);
      migs.forEach(m => { if (m.a === p) v += pre(m.de, vis) * shareMigracion(m) * m.pct; });
      vis.delete(p);
      memo.set(p, v);
      return v;
    };
    const entra = pre(pt, new Set());
    let sale = 0;
    migs.forEach(m => { if (m.de === pt) sale += entra * shareMigracion(m) * m.pct; });
    return Math.max(entra - sale, 0);
  }
  function vasosEfectivos(pt, modo) {
    const key = modo + '|' + pt;
    if (efCache.has(key)) return efCache.get(key);
    let v;
    if (modo === 'esperado') {
      const p = paramsPT.get(pt);
      v = (p && p.esperado !== null) ? p.esperado : vasosHist(pt);
    } else {
      v = vasosMigrados(pt, modo === 'pronostico' ? 'pronostico' : 'historico');
    }
    efCache.set(key, v);
    return v;
  }

  // PT de una bobina: los de BEAS (con su relación papel/vaso real) más, para
  // los códigos nuevos que reemplazan a otro por una migración confirmada y
  // todavía no tienen producción en BEAS, la relación heredada del código al
  // que reemplazan (mismo vaso físico, solo cambia el arte).
  function ptsDeMaterial(m) {
    const base = m.vasosPT || [];
    if (!migraciones.length) return base;
    const tiene = new Map(base.map(v => [v.ItemPT, v]));
    const extra = [];
    for (let pasada = 0; pasada < 5; pasada++) {
      let agrego = false;
      const porDestino = new Map();
      migraciones.forEach(g => {
        if (tiene.has(g.a) || !tiene.has(g.de)) return;
        const src = tiene.get(g.de);
        const cur = porDestino.get(g.a);
        const peso = (src.monthlyProduccion || 0);
        if (!cur || peso > cur.peso) porDestino.set(g.a, { src, peso });
      });
      porDestino.forEach((x, a) => {
        const p = paramsPT.get(a), r = pron && pron.rows.get(a);
        const desc = (p && p.desc) || (r && r.desc) || '';
        // Solo se hereda entre el MISMO vaso físico (mismo tipo y tamaño, p. ej.
        // 12oz DW -> 12oz DW con arte nuevo). Un cambio de tamaño o de tipo
        // (8oz DW -> 8oz BA) usa otra bobina y no se puede heredar.
        const g = parseCupTipoTamaño(desc);
        if (!g || !x.src.grupo || g.label !== x.src.grupo.label) return;
        const v = { ItemPT: a, DescripcionPT: desc, FamiliaPT: '', ratio: x.src.ratio, monthlyProduccion: 0,
          grupo: g, estado: '', prestado: x.src.ItemPT };
        tiene.set(a, v); extra.push(v); agrego = true;
      });
      if (!agrego) break;
    }
    return extra.length ? base.concat(extra) : base;
  }

  function ptExcluido(v) {
    if (!hideDiscontinuedTipoVaso) return false;
    if (v.estado === 'DESCONTINUADO' || v.estado === 'DUPLICADO') return true;
    const p = paramsPT.get(v.ItemPT);
    return !!(p && /^(descontinuado|duplicado)$/i.test(sinAcentos(p.estado)));
  }

  // Consumo real de una bobina, en las dos bases a la vez. Solo cuentan PT de
  // tipo+tamaño reconocido (v.grupo); la bobina ya está asignada a una sola
  // fila, así que se suman TODOS sus PT. factorBase (vasos por unidad de stock)
  // sale siempre del histórico completo: es una propiedad del papel, no de si
  // el vaso sigue vigente ni de la base elegida.
  function consumoRealBobina(m) {
    let pesoTot = 0, vasosTot = 0;
    const acc = { H: { peso: 0, unidadesMes: 0 }, E: { peso: 0, unidadesMes: 0 }, P: { peso: 0, unidadesMes: 0 } };
    ptsDeMaterial(m).forEach(v => {
      if (!v.grupo) return;
      const esc = escalaVasos(v.ItemPT);
      pesoTot += v.ratio * (ptProduccionMes.get(v.ItemPT) || 0);
      vasosTot += vasosHist(v.ItemPT);
      if (ptExcluido(v)) return;
      MODOS.forEach(modo => {
        const u = vasosEfectivos(v.ItemPT, modo);
        const a = acc[MODO_CLAVE[modo]];
        a.peso += v.ratio * u / esc; a.unidadesMes += u;
      });
    });
    return { H: acc.H, E: acc.E, P: acc.P, factorBase: pesoTot > 0 && vasosTot > 0 ? vasosTot / pesoTot : null };
  }

  function modoDisponible(m) {
    if (m === 'esperado') return !!paramsInfo;
    if (m === 'pronostico') return !!pron;
    return m === 'historico';
  }
  function modoEfectivoDeFila(key) {
    const manual = modoFila[key];
    const m = MODOS.includes(manual) ? manual : modoBaseGlobal;
    return modoDisponible(m) ? m : 'historico';
  }

  function composicionTexto(def) {
    return def.roles.map(r => ({ Interior: 'Pared interior', Exterior: 'Pared exterior', Fondo: 'Fondo' }[r])).join(' + ');
  }

  function getFilasCobertura() {
    detectarUnidadProduccion();
    const base = hideDiscontinuedTipoVaso ? materials.filter(m => !esDescontinuadaODuplicada(m)) : materials;
    const acum = new Map(FILAS_VASO.map(def => [def.key, { def, rolesMapas: { Interior: new Map(), Exterior: new Map(), Fondo: new Map() } }]));
    const otros = [];

    base.forEach(m => {
      const c = consumoRealBobina(m);
      const asign = FILA_BOBINA[m.Bobina];
      if (!asign || !acum.has(asign[0])) {
        otros.push({ material: m, peso: c.H.peso, unidadesMes: c.H.unidadesMes, factorBase: c.factorBase,
          motivo: MOTIVO_OTROS[m.Bobina] || 'Bobina sin fila asignada (código que no está en el mapeo)' });
        return;
      }
      acum.get(asign[0]).rolesMapas[asign[1]].set(m.Bobina, { material: m, c });
    });

    const resumenPorModo = (rolMapa, modo) => summarizeRole([...rolMapa.values()].map(x => ({
      material: x.material, peso: x.c[MODO_CLAVE[modo]].peso, unidadesMes: x.c[MODO_CLAVE[modo]].unidadesMes,
      factorBase: x.c.factorBase, tipos: new Set(),
    })));

    const filas = FILAS_VASO.map((def, idx) => {
      const a = acum.get(def.key);
      const modo = modoEfectivoDeFila(def.key);
      const rolesH = {}, rolesE = {}, rolesP = {}, roles = {};
      def.roles.forEach(rol => {
        rolesH[rol] = resumenPorModo(a.rolesMapas[rol], 'historico');
        rolesE[rol] = resumenPorModo(a.rolesMapas[rol], 'esperado');
        rolesP[rol] = resumenPorModo(a.rolesMapas[rol], 'pronostico');
        roles[rol] = { historico: rolesH, esperado: rolesE, pronostico: rolesP }[modo][rol];
        // Cada bobina muestra su consumo en las tres bases, sin importar la elegida.
        if (roles[rol]) roles[rol].materiales.forEach(e => {
          const pesoDe = (rs) => { const o = rs[rol] && rs[rol].materiales.find(x => x.material.Bobina === e.material.Bobina); return o ? o.peso : null; };
          e.pesoH = pesoDe(rolesH); e.pesoE = pesoDe(rolesE); e.pesoP = pesoDe(rolesP);
        });
      });
      const rolesFaltantes = def.roles.filter(rol => !roles[rol]);
      let vasosPosibles = null, componenteLimitante = null, vasosTotal = null, componenteLimitanteTotal = null;
      let mesesStock = null, mesesTotal = null, consumoMensualVasos = null, nBobinas = 0;
      def.roles.forEach(rol => {
        const r = roles[rol];
        if (!r) return;
        nBobinas += r.materiales.length;
        if (r.vasosPosibles !== null && (vasosPosibles === null || r.vasosPosibles < vasosPosibles)) { vasosPosibles = r.vasosPosibles; componenteLimitante = rol; }
        if (r.vasosTotal !== null && (vasosTotal === null || r.vasosTotal < vasosTotal)) { vasosTotal = r.vasosTotal; componenteLimitanteTotal = rol; }
        if (r.runwayMeses !== null && (mesesStock === null || r.runwayMeses < mesesStock)) mesesStock = r.runwayMeses;
        if (r.runwayTotalMeses !== null && (mesesTotal === null || r.runwayTotalMeses < mesesTotal)) mesesTotal = r.runwayTotalMeses;
        if (r.vasosConsumoMensual !== null && (consumoMensualVasos === null || r.vasosConsumoMensual > consumoMensualVasos)) consumoMensualVasos = r.vasosConsumoMensual;
      });
      const maxConsumo = (rs) => def.roles.reduce((acc, rol) => (rs[rol] && rs[rol].vasosConsumoMensual !== null && (acc === null || rs[rol].vasosConsumoMensual > acc)) ? rs[rol].vasosConsumoMensual : acc, null);
      const consumoH = maxConsumo(rolesH), consumoE = maxConsumo(rolesE), consumoP = maxConsumo(rolesP);
      let estadoCobertura;
      if (rolesFaltantes.length > 0) estadoCobertura = { status: 'incompleto', label: 'Sin bobinas' };
      else if (mesesStock === null && vasosPosibles === null) estadoCobertura = { status: 'sin-dato', label: 'Sin dato' };
      else if ((vasosPosibles !== null && vasosPosibles <= 0) || (mesesStock !== null && mesesStock <= 0)) estadoCobertura = { status: 'critical', label: 'Sin stock' };
      else if (mesesStock === null) estadoCobertura = { status: 'sin-dato', label: 'Sin consumo' };
      else if (mesesStock <= CRITICAL_MONTHS) estadoCobertura = { status: 'critical', label: 'Crítico' };
      else if (mesesStock <= WARNING_MONTHS) estadoCobertura = { status: 'warning', label: 'Alerta' };
      else estadoCobertura = { status: 'good', label: 'OK' };
      return {
        key: def.key, orden: idx, label: def.label, esOtros: false,
        composicion: composicionTexto(def), rolesAplicables: def.roles, roles, rolesFaltantes, nBobinas,
        vasosPosibles, vasosTotal, componenteLimitante, componenteLimitanteTotal,
        mesesStock, mesesTotal, consumoMensualVasos, consumoH, consumoE, consumoP, estadoCobertura,
        modoEfectivo: modo, modoManual: modoFila[def.key] || 'global',
      };
    });

    const filaOtros = {
      key: 'OTROS', orden: 99, label: 'Otros', esOtros: true,
      composicion: otros.length ? `${otros.length} bobina(s) no ligadas a un vaso específico` : 'Ninguna bobina sin fila',
      otros: otros.sort((a, b) => (b.material.StockDisponibleAprox || 0) - (a.material.StockDisponibleAprox || 0)),
      nBobinas: otros.length,
      stockTotal: otros.reduce((a, e) => a + (e.material.StockDisponibleAprox || 0), 0),
      enCaminoTotal: otros.reduce((a, e) => a + (e.material.PoFacturado || 0) + (e.material.PoPendienteNeto || 0), 0),
      vasosPosibles: null, vasosTotal: null, mesesStock: null, mesesTotal: null, componenteLimitante: null,
      consumoH: null, consumoE: null, consumoP: null, modoEfectivo: '', modoManual: '',
      estadoCobertura: { status: 'neutral', label: 'Sin fila' },
    };
    return [...filas, filaOtros];
  }

  // Vasos PT que alimentan los papeles de una fila, con su consumo histórico
  // y esperado -- para revisar qué explica la diferencia entre las dos bases.
  function ptsDeFila(f) {
    const mapa = new Map();
    f.rolesAplicables.forEach(rol => {
      const r = f.roles[rol];
      if (!r) return;
      r.materiales.forEach(e => ptsDeMaterial(e.material).forEach(v => {
        if (!v.grupo || mapa.has(v.ItemPT)) return;
        const p = paramsPT.get(v.ItemPT);
        mapa.set(v.ItemPT, {
          code: v.ItemPT, desc: v.DescripcionPT,
          estado: (p && p.estado) || (v.estado ? v.estado.charAt(0) + v.estado.slice(1).toLowerCase() : ''),
          patron: (p && p.patron) || '',
          hist: vasosEfectivos(v.ItemPT, 'historico'), histBruto: vasosHist(v.ItemPT),
          esp: p && p.esperado !== null ? p.esperado : null,
          pron: pron ? vasosEfectivos(v.ItemPT, 'pronostico') : null,
          pronBruto: pron ? vasosPronBruto(v.ItemPT) : null,
          enPron: !!(pron && pron.rows.has(v.ItemPT)),
          prestado: v.prestado || '',
          excluido: ptExcluido(v),
        });
      }));
    });
    return [...mapa.values()].sort((a, b) => Math.max(b.hist, b.esp || 0, b.pron || 0) - Math.max(a.hist, a.esp || 0, a.pron || 0));
  }

  function ptsEsperadoSinConversion() {
    const conBeas = new Set();
    materials.forEach(m => ptsDeMaterial(m).forEach(v => conBeas.add(v.ItemPT)));
    const faltan = [];
    paramsPT.forEach((p, code) => { if (p.esperado > 0 && !conBeas.has(code)) faltan.push(code); });
    return faltan;
  }
  // PT con pronóstico que no se pueden convertir a papel (sin relación papel/vaso de BEAS ni heredada).
  function ptsPronSinConversion() {
    if (!pron) return [];
    const conBeas = new Set();
    materials.forEach(m => ptsDeMaterial(m).forEach(v => { if (v.grupo) conBeas.add(v.ItemPT); }));
    const out = [];
    pron.rows.forEach((r, code) => { if (!conBeas.has(code) && /^PT/.test(code) && parseCupTipoTamaño(r.desc) && vasosPronBruto(code) > 0) out.push(code); });
    return out;
  }
  // Resumen del pronóstico para el panel de estado.
  function calcPronEstado() {
    if (!pron) { pronEstado = null; return; }
    const w = ventanaPron();
    const sinPron = [], supuestos = [], sinVpu = [];
    ptProduccionMes.forEach((q, code) => {
      if (!/^PT/.test(code) || !(q > 0)) return;
      const esVaso = materials.some(m => (m.vasosPT || []).some(v => v.ItemPT === code && v.grupo));
      if (!esVaso) return;
      const p = paramsPT.get(code);
      if (p && /^(descontinuado|duplicado)$/i.test(sinAcentos(p.estado))) return;
      // Un código que una migración confirmada reemplaza al 100% no se espera en el pronóstico.
      if (migraciones.some(g => g.de === code && g.pct >= 0.999 && !g.cliente)) return;
      if (!pron.rows.has(code) && !(p && p.ajustePron !== null && p.ajustePron !== undefined)) sinPron.push(code);
    });
    pron.rows.forEach((r, code) => {
      if (!parseCupTipoTamaño(r.desc)) return; // tapas, pacas, bobinas impresas: no son vasos
      const f = vpuDe(code);
      if (f.fuente === 'supuesto') supuestos.push(code);
      if (f.fuente === 'ninguna') sinVpu.push(code);
    });
    pronEstado = { w, n: pron.rows.size, sinPron, supuestos, sinVpu, sinConv: ptsPronSinConversion() };
  }

  function syncBaseToggle() {
    const t = $('tipoVasoBaseToggle');
    if (!t) return;
    t.querySelectorAll('.chip[data-base]').forEach(b => {
      const m = b.dataset.base;
      b.classList.toggle('active', m === (modoDisponible(modoBaseGlobal) ? modoBaseGlobal : 'historico'));
      if (m === 'esperado') { b.disabled = !paramsInfo; b.title = paramsInfo ? '' : 'Carga primero el archivo de parámetros PT'; }
      if (m === 'pronostico') { b.disabled = !pron; b.title = pron ? '' : 'Carga primero el pronóstico 2027'; }
    });
    const q = $('btnQuitarParamsPT');
    if (q) q.style.display = paramsInfo ? '' : 'none';
    const qp = $('btnQuitarPronostico');
    if (qp) qp.style.display = pron ? '' : 'none';
    const hz = $('pronHorizonte');
    if (hz) { hz.value = String(pronHorizonte); hz.disabled = !pron; }
    const st = $('paramsPTStatus');
    if (st) {
      if (!paramsInfo) { st.textContent = 'Sin archivo de parámetros: sin migraciones ni esperado manual.'; st.title = ''; }
      else {
        const falt = ptsEsperadoSinConversion();
        detectarUnidadProduccion();
        const u = produccionEnVasos ? 'Producción BEAS convertida a vasos con la unidad de cada orden'
          : unidadBeas.detectado
          ? `Producción BEAS en ${unidadBeas.modo} (${unidadBeas.modo === 'cajas' ? unidadBeas.nC : unidadBeas.nV} de ${unidadBeas.tot} PT cuadran con ventas)`
          : `Unidad de producción BEAS no confirmada (${unidadBeas.tot} PT comparables): se asume vasos`;
        const cl = custFuente ? ` Consumo por cliente: ${custFuente === 'consulta' ? 'consulta SAP' : 'columna SAP del archivo'} (${fmt(custVasosByPT.size)} PT).` : (migraciones.some(m => m.cliente) ? ' Sin consumo por cliente: las migraciones por cliente no se pueden aplicar.' : '');
        const nMigP = migraciones.filter(m => m.aplica === 'pronostico' || m.aplica === 'ambos').length;
        st.textContent = `✓ ${paramsInfo.archivo || 'Parámetros PT'}: ${fmt(paramsInfo.nPT)} PT, ${fmt(paramsInfo.nEsperado)} con esperado (${fmt(paramsInfo.nCero)} en cero), ${fmt(paramsInfo.nMig)} migración(es) confirmada(s)${pron ? ` (de ellas, ${fmt(nMigP)} aplican también al pronóstico)` : ''}. ${u}.${cl}`
          + (paramsInfo.migSinDatos ? ` ⚠ ${fmt(paramsInfo.migSinDatos)} migración(es) con cliente sin consumo de ese cliente: no se aplican.` : '')
          + (falt.length ? ` ⚠ ${fmt(falt.length)} PT con esperado sin historial en BEAS (no se pueden convertir a papel).` : '');
        st.title = falt.length ? 'PT sin historial BEAS: ' + falt.join(', ') : '';
      }
    }
    const sp = $('pronosticoStatus');
    if (sp) {
      calcPronEstado();
      if (!pronEstado) { sp.textContent = 'Sin pronóstico 2027 cargado.'; sp.title = ''; }
      else {
        const e = pronEstado;
        const partes = [`✓ ${pron.archivo || 'Pronóstico'}: ${fmt(e.n)} artículos; promedio de ${e.w.label} (${e.w.n === 12 ? '12 meses' : e.w.n + ' meses'}).`];
        if (e.sinPron.length) partes.push(`⚠ ${fmt(e.sinPron.length)} vaso(s) con producción en BEAS y sin fila en el pronóstico (cuentan 0): ${e.sinPron.slice(0, 8).join(', ')}${e.sinPron.length > 8 ? '…' : ''}.`);
        if (e.supuestos.length) partes.push(`${fmt(e.supuestos.length)} PT con vasos por caja supuestos por la descripción (500 DW / 1,000 SW): ${e.supuestos.join(', ')}.`);
        if (e.sinVpu.length) partes.push(`⚠ ${fmt(e.sinVpu.length)} sin vasos por caja (cuentan 0): ${e.sinVpu.slice(0, 8).join(', ')}.`);
        if (e.sinConv.length) partes.push(`⚠ ${fmt(e.sinConv.length)} PT con pronóstico sin relación papel/vaso (no se convierten a papel): ${e.sinConv.slice(0, 8).join(', ')}${e.sinConv.length > 8 ? '…' : ''}.`);
        sp.textContent = partes.join(' ');
        sp.title = e.sinPron.length ? 'Sin pronóstico: ' + e.sinPron.join(', ') : '';
      }
    }
  }

  function renderRoleBlockHtml(rol, resumen, filaLabel, modoRol) {
    if (!resumen) {
      return `
        <div class="role-block">
          <div class="role-block-head"><span class="role-block-title">${ROL_ETIQUETAS[rol]}</span></div>
          <div class="empty-state" style="padding:10px 0;">Ninguna bobina de este papel en el stock cargado para ${escapeHtml(filaLabel)}.</div>
        </div>`;
    }
    const enVasos = unidadCobertura === 'vasos';
    const unidadLabel = enVasos ? 'vasos' : 'm';
    const filas = resumen.materiales.map(e => {
      const m = e.material;
      const factor = e.factorVasosPorMetro;
      const factorBadge = (enVasos && factor !== null)
        ? ` <span class="badge badge-neutral" title="Factor usado para esta bobina: ${fmt1(factor)} vasos/metro (${e.factorVasosPorMetroEsDeclarado ? 'declarado en SAP' : 'inferido del consumo real de esta bobina'})">${e.factorVasosPorMetroEsDeclarado ? 'factor declarado' : 'factor inferido'}</span>`
        : (enVasos ? ' <span class="badge badge-warning" title="Esta bobina no tiene factor vasos/metro declarado en SAP ni consumo real propio con que inferirlo -- no se puede convertir a vasos todavía">sin factor</span>' : '');
      const estadoBobina = esDescontinuadaODuplicada(m) ? ' <span class="badge badge-neutral">' + escapeHtml(m.EstadoBobina) + '</span>' : '';
      const cell = (metros, treatZeroAsDash) => {
        if (metros === null || metros === undefined) return '—';
        if (treatZeroAsDash && metros === 0) return '—';
        if (!enVasos) return fmt(metros);
        return factor === null ? '—' : fmt(metros * factor);
      };
      return `<tr>
        <td>${escapeHtml(m.Bobina)}</td>
        <td class="wrap-cell" title="${escapeHtml(m.DescripcionBobina)}">${escapeHtml(m.DescripcionBobina)}${estadoBobina}${factorBadge}</td>
        <td>${escapeHtml(m.Marca || '—')}</td>
        <td class="num">${cell(m.StockDisponibleAprox)}</td>
        <td class="num">${cell(m.EnPedidoDeCompra, true)}</td>
        <td class="num">${modoRol === 'historico' ? '<b>' : ''}${cell(e.pesoH)}${modoRol === 'historico' ? '</b>' : ''}</td>
        ${pron ? `<td class="num">${modoRol === 'pronostico' ? '<b>' : ''}${cell(e.pesoP)}${modoRol === 'pronostico' ? '</b>' : ''}</td>` : ''}
        ${paramsInfo ? `<td class="num">${modoRol === 'esperado' ? '<b>' : ''}${cell(e.pesoE)}${modoRol === 'esperado' ? '</b>' : ''}</td>` : ''}
        <td class="num">${cell(m.PoFacturado || 0, true)}</td>
        <td class="num">${cell(m.PoPendienteNeto || 0, true)}</td>
        <td class="num">${m.runwayMonths === null ? '—' : fmt1(m.runwayMonths)}</td>
        <td><span class="badge ${badgeClass(m.status)}">${escapeHtml(m.statusLabel)}</span>${m.riesgoDesabasto === 'sin-pedido' ? ' <span class="badge badge-critical">SIN PEDIDO</span>' : ''}</td>
      </tr>`;
    }).join('');
    const sinFactorNota = (enVasos && resumen.stockSinFactorVasos > 0)
      ? `<div class="empty-state" style="padding:6px 0 0;font-size:11.5px;text-align:left;">${fmt(resumen.stockSinFactorVasos)} m de stock sin factor vasos/metro (ni declarado en SAP ni consumo real propio) -- excluido de los totales en vasos de este papel hasta que se cargue un factor.</div>`
      : '';
    const v = (vasos, metros) => (enVasos ? vasos : metros) === null ? '—' : fmt(enVasos ? vasos : metros);
    return `
      <div class="role-block">
        <div class="role-block-head">
          <span class="role-block-title">${ROL_ETIQUETAS[rol]}</span>
          <span class="role-block-kpis">
            <span>Stock: <b>${v(resumen.vasosPosibles, resumen.stockTotal)} ${unidadLabel}</b></span>
            <span>Facturado: <b>${v(resumen.vasosFacturado, resumen.facturadoTotal)} ${unidadLabel}</b></span>
            <span>Pendiente: <b>${v(resumen.vasosPendiente, resumen.pendienteTotal)} ${unidadLabel}</b></span>
            <span>Consumo mensual (${modoRol === 'esperado' ? 'esperado' : (modoRol === 'pronostico' ? 'pronóstico 2027' : 'histórico')}): <b>${v(resumen.vasosConsumoMensual, resumen.pesoTotal)} ${unidadLabel}</b></span>
            <span>Meses de cobertura (solo stock): <b>${resumen.runwayMeses === null ? '—' : fmt1(resumen.runwayMeses)}</b></span>
            <span>Meses de cobertura (con material en camino): <b>${resumen.runwayTotalMeses === null ? '—' : fmt1(resumen.runwayTotalMeses)}</b></span>
            <span>Vasos posibles (solo stock): <b>${resumen.vasosPosibles === null ? '—' : fmt(resumen.vasosPosibles)}</b></span>
            <span>Vasos posibles (con material en camino): <b>${resumen.vasosTotal === null ? '—' : fmt(resumen.vasosTotal)}</b></span>
          </span>
        </div>
        <div class="table-scroll">
          <table>
            <thead><tr>
              <th>Código</th><th>Descripción</th><th>Marca</th>
              <th class="num">Stock disponible (${unidadLabel})</th><th class="num">En pedido (${unidadLabel})</th>
              <th class="num">Consumo histórico (${unidadLabel}/mes)</th>${pron ? `<th class="num">Consumo pronóstico 2027 (${unidadLabel}/mes)</th>` : ''}${paramsInfo ? `<th class="num">Consumo esperado (${unidadLabel}/mes)</th>` : ''}
              <th class="num">Facturado (${unidadLabel})</th><th class="num">Pendiente (${unidadLabel})</th>
              <th class="num">Runway (m)</th><th>Estado</th>
            </tr></thead>
            <tbody>${filas}</tbody>
          </table>
        </div>
        ${sinFactorNota}
      </div>`;
  }

  function renderOtrosHtml(fila) {
    if (!fila.otros.length) return '<div class="empty-state">No hay bobinas fuera de las filas de vaso.</div>';
    const filas = fila.otros.map(e => {
      const m = e.material;
      return `<tr>
        <td>${escapeHtml(m.Bobina)}</td>
        <td class="wrap-cell" title="${escapeHtml(m.DescripcionBobina)}">${escapeHtml(m.DescripcionBobina)}</td>
        <td class="wrap-cell">${escapeHtml(e.motivo)}</td>
        <td class="num">${fmt(m.StockDisponibleAprox)}</td>
        <td class="num">${fmt(m.PoFacturado || 0)}</td>
        <td class="num">${fmt(m.PoPendienteNeto || 0)}</td>
        <td class="num">${fmt(m.monthlyRate || 0)}</td>
        <td><span class="badge ${badgeClass(m.status)}">${escapeHtml(m.statusLabel)}</span></td>
      </tr>`;
    }).join('');
    return `
      <div class="cup-card-head">
        <h3 class="cup-card-title">Otros <span class="badge badge-neutral">material no ligado a un vaso específico</span></h3>
        <span class="badge badge-neutral">${fmt(fila.stockTotal)} m en stock</span>
        <span class="badge badge-neutral">${fmt(fila.enCaminoTotal)} m facturado + pendiente</span>
      </div>
      <div class="cup-card-sub">Estas bobinas no entran en el cálculo de ninguna fila de vaso (así no se cuenta nada dos veces). Se muestran en metros porque no hay un vaso al cual convertirlas.</div>
      <div class="table-scroll">
        <table>
          <thead><tr><th>Código</th><th>Descripción</th><th>Por qué está en Otros</th><th class="num">Stock disponible (m)</th><th class="num">Facturado (m)</th><th class="num">Pendiente (m)</th><th class="num">Consumo mensual (m)</th><th>Estado</th></tr></thead>
          <tbody>${filas}</tbody>
        </table>
      </div>`;
  }

  function renderComponentCoverageKpis(filas) {
    const row = $('kpiRowTipoVaso');
    if (!row) return;
    row.innerHTML = '';
    const vasos = filas.filter(f => !f.esOtros);
    const otros = filas.find(f => f.esOtros);
    const completas = vasos.filter(f => f.rolesFaltantes.length === 0).length;
    const criticas = vasos.filter(f => f.estadoCobertura.status === 'critical').length;
    const alertas = vasos.filter(f => f.estadoCobertura.status === 'warning').length;
    const tiles = [
      { label: 'Filas con bobinas cargadas', value: `${fmt(completas)} de ${fmt(vasos.length)}`, sub: 'filas de pared y de fondo con al menos una bobina en el stock cargado' },
      { label: 'Crítico o sin stock', value: fmt(criticas), sub: `${fmt(CRITICAL_MONTHS)} mes o menos de cobertura con solo stock`, cls: criticas ? 'tile-critical' : '' },
      { label: 'En alerta', value: fmt(alertas), sub: `${fmt(WARNING_MONTHS)} meses o menos de cobertura con solo stock` },
      { label: 'Bobinas en Otros', value: fmt(otros ? otros.nBobinas : 0), sub: `${fmt(otros ? otros.stockTotal : 0)} m en stock sin fila de vaso` },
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

  function badgeCoberturaClass(status) {
    if (status === 'critical') return 'badge-critical';
    if (status === 'incompleto' || status === 'warning') return 'badge-warning';
    if (status === 'good') return 'badge-good';
    return 'badge-neutral';
  }

  const CUP_MASTER_EMPTY_MSG = '<div class="empty-state">Selecciona una fila de la tabla de arriba para ver las bobinas que se consideran.</div>';

  function baseSelectHtml(r) {
    if (r.esOtros) return '<span style="color:var(--text-secondary)">—</span>';
    const glob = { historico: 'Histórico', pronostico: 'Pronóstico', esperado: 'Esperado' }[modoDisponible(modoBaseGlobal) ? modoBaseGlobal : 'historico'];
    const cur = r.modoManual || 'global';
    const o = (v, t, ok) => `<option value="${v}"${cur === v ? ' selected' : ''}${ok === false ? ' disabled' : ''}>${t}</option>`;
    return `<select class="base-select" data-key="${escapeHtml(r.key)}" aria-label="Base de consumo de ${escapeHtml(r.label)}"${(paramsInfo || pron) ? '' : ' disabled'}>`
      + o('global', 'Global (' + glob + ')') + o('historico', 'Histórico') + o('pronostico', 'Pronóstico 2027', !!pron) + o('esperado', 'Esperado', !!paramsInfo) + '</select>';
  }

  function renderCupMasterTable(filas) {
    const tableEl = $('cupMasterTableMP');
    if (!tableEl) return;
    const meses = (n) => n === null ? '—' : fmt1(n);
    if (!cupMasterTableApi) {
      cupMasterTableApi = makeTable(tableEl, $('cupMasterRowCountMP'), [
        { key: 'label', render: r => r.label },
        { key: 'composicion', render: r => r.esOtros ? r.composicion : `${r.composicion} · ${r.nBobinas} bobina(s)` },
        { key: 'modoEfectivo', html: r => baseSelectHtml(r) },
        { key: 'consumoH', num: true, html: r => r.consumoH === null ? '—' : (r.modoEfectivo === 'historico' ? '<b>' + fmt(r.consumoH) + '</b>' : fmt(r.consumoH)) },
        { key: 'consumoP', num: true, html: r => r.esOtros ? '—' : (!pron || r.consumoP === null ? '—' : (r.modoEfectivo === 'pronostico' ? '<b>' + fmt(r.consumoP) + '</b>' : fmt(r.consumoP))) },
        { key: 'consumoE', num: true, html: r => r.esOtros ? '—' : (!paramsInfo || r.consumoE === null ? '—' : (r.modoEfectivo === 'esperado' ? '<b>' + fmt(r.consumoE) + '</b>' : fmt(r.consumoE))) },
        { key: 'vasosPosibles', num: true, render: r => r.vasosPosibles === null ? '—' : fmt(r.vasosPosibles) },
        { key: 'vasosTotal', num: true, render: r => r.vasosTotal === null ? '—' : fmt(r.vasosTotal) },
        { key: 'mesesStock', num: true, render: r => meses(r.mesesStock) },
        { key: 'mesesTotal', num: true, render: r => meses(r.mesesTotal) },
        { key: 'estadoLabel', html: r => `<span class="badge ${badgeCoberturaClass(r.estadoCobertura.status)}">${escapeHtml(r.estadoCobertura.label)}</span>` },
      ], {
        onSort: (key) => {
          cupMasterSort = { key, dir: (cupMasterSort.key === key ? -cupMasterSort.dir : 1) };
          renderCupMasterTable(lastComponentCoverage);
        },
        getSortDir: () => cupMasterSort.dir,
        onRowClick: (r) => {
          selectedCupTamaño = (r.key === selectedCupTamaño) ? null : r.key;
          renderCupDetail();
          renderCupMasterTable(lastComponentCoverage);
        },
        rowClass: (r) => (r.key === selectedCupTamaño ? 'selected' : '') + (r.esOtros ? ' row-otros' : '') + (r.modoManual && r.modoManual !== 'global' ? ' row-base-manual' : ''),
      });
      // El <select> de Base vive dentro de una fila clicable: se corta el
      // click (fase de captura) para que elegir base no abra/cierre el
      // detalle, y el cambio se atiende por delegación porque tbody se
      // reconstruye en cada render.
      const tb = tableEl.querySelector('tbody');
      tb.addEventListener('click', ev => { if (ev.target.closest && ev.target.closest('.base-select')) ev.stopPropagation(); }, true);
      tb.addEventListener('change', ev => {
        const sel = ev.target.closest && ev.target.closest('.base-select');
        if (!sel) return;
        if (sel.value === 'global') delete modoFila[sel.dataset.key]; else modoFila[sel.dataset.key] = sel.value;
        renderComponentCoverage();
      });
    }
    const withFlat = filas.map(f => ({
      ...f,
      estadoLabel: f.estadoCobertura.label,
    }));
    // "Otros" siempre al final, sin importar el orden elegido.
    const ordenadas = sortRows(withFlat.filter(f => !f.esOtros), cupMasterSort.key, cupMasterSort.dir)
      .concat(withFlat.filter(f => f.esOtros));
    cupMasterTableApi.render(ordenadas);
  }

  function renderPtTablaHtml(f) {
    const pts = ptsDeFila(f);
    if (!pts.length) return '';
    const conParams = !!paramsInfo, conPron = !!pron;
    const dif = (a, b) => { if (a === null || !(b > 0)) return '—'; const d = (a - b) / b; return (d > 0 ? '+' : '') + Math.round(d * 100) + '%'; };
    const filas = pts.map(x => {
      const mig = Math.abs(x.hist - x.histBruto) > 0.5;
      const migP = conPron && Math.abs((x.pron || 0) - (x.pronBruto || 0)) > 0.5;
      return `<tr${x.excluido ? ' style="opacity:.55"' : ''}>
        <td>${escapeHtml(x.code)}</td>
        <td class="wrap-cell" title="${escapeHtml(x.desc)}">${escapeHtml(x.desc)}${x.prestado ? ` <span class="badge badge-neutral" title="Sin producción en BEAS todavía: la relación papel/vaso se toma de ${escapeHtml(x.prestado)}, el código al que reemplaza">relación de ${escapeHtml(x.prestado)}</span>` : ''}</td>
        <td>${escapeHtml(x.estado || '—')}</td>
        ${conParams ? `<td>${escapeHtml(x.patron || '—')}</td>` : ''}
        <td class="num">${fmt(x.hist)}${mig ? ` <span class="badge badge-neutral" title="Histórico ajustado por migración confirmada. Bruto de BEAS: ${fmt(x.histBruto)}">migración</span>` : ''}</td>
        ${conPron ? `<td class="num">${x.enPron || x.pron > 0 ? fmt(x.pron) : '<span title="Sin fila en el pronóstico 2027: cuenta 0">—</span>'}${migP ? ` <span class="badge badge-neutral" title="Pronóstico ajustado por migración. Bruto del pronóstico: ${fmt(x.pronBruto)}">migración</span>` : ''}</td><td class="num">${dif(x.pron, x.hist)}</td>` : ''}
        ${conParams ? `<td class="num">${x.esp === null ? '<span title="Sin esperado declarado: en base Esperado usa su histórico">—</span>' : fmt(x.esp)}</td><td class="num">${dif(x.esp, x.hist)}</td>` : ''}
      </tr>`;
    }).join('');
    const nota = (conPron || conParams)
      ? 'Histórico = promedio mensual de BEAS ajustado por migraciones confirmadas. Pronóstico 2027 = promedio mensual de la ventana elegida del pronóstico (un PT sin fila cuenta 0). En base Esperado, un PT sin esperado declarado (—) usa su histórico; un esperado de 0 significa que ya no se consume. Los PT descontinuados no suman cuando está activo "Ocultar descontinuados/duplicados" (se muestran atenuados).'
      : 'Carga el pronóstico 2027 o el archivo de parámetros PT para comparar contra el histórico.';
    return `
      <div class="role-block">
        <div class="role-block-head"><span class="role-block-title">PT que consumen este papel (vasos/mes)</span></div>
        <div class="table-scroll"><table>
          <thead><tr><th>Código PT</th><th>Descripción</th><th>Estado</th>${conParams ? '<th>Patrón de demanda</th>' : ''}<th class="num">Histórico 2026 con migraciones (vasos/mes)</th>${conPron ? '<th class="num">Pronóstico 2027 (vasos/mes)</th><th class="num">Dif. pronóstico vs histórico</th>' : ''}${conParams ? '<th class="num">Esperado (vasos/mes)</th><th class="num">Dif. esperado vs histórico</th>' : ''}</tr></thead>
          <tbody>${filas}</tbody>
        </table></div>
        <div class="empty-state" style="padding:6px 0 0;font-size:11.5px;text-align:left;">${nota}</div>
      </div>`;
  }

  function renderCupDetail() {
    const container = $('cupDetailMP');
    if (!container) return;
    const f = selectedCupTamaño ? lastComponentCoverage.find(x => x.key === selectedCupTamaño) : null;
    if (!f) { container.innerHTML = CUP_MASTER_EMPTY_MSG; return; }
    if (f.esOtros) { container.innerHTML = renderOtrosHtml(f); return; }

    const rolesHtml = f.rolesAplicables.map(rol => renderRoleBlockHtml(rol, f.roles[rol], f.label, f.modoEfectivo)).join('');
    const limitanteTxt = f.vasosPosibles === null ? 'Sin datos suficientes para estimar vasos posibles todavía' : 'Suma de las bobinas de este papel (proveedores alternos de la misma capa)';
    const faltantesTxt = f.rolesFaltantes.length ? ' — sin ninguna bobina en el stock cargado' : '';
    const mesesTxt = (n) => n === null ? 'sin dato' : fmt1(n) + ' meses';
    container.innerHTML = `
      <div class="cup-card-head">
        <h3 class="cup-card-title">${escapeHtml(f.label)} <span class="badge badge-neutral">${escapeHtml(f.composicion)}</span></h3>
        <span class="badge ${f.vasosPosibles === null ? 'badge-neutral' : (f.vasosPosibles <= 0 ? 'badge-critical' : 'badge-good')}">
          ${f.vasosPosibles === null ? 'Sin dato' : fmt(f.vasosPosibles) + ' vasos posibles (solo stock)'}
        </span>
        <span class="badge badge-neutral" title="Sumando lo ya facturado y lo pendiente de órdenes de compra abiertas de cada papel -- optimista, no confirma fecha de llegada">
          ${f.vasosTotal === null ? 'Sin dato' : fmt(f.vasosTotal) + ' vasos posibles (con material en camino)'}
        </span>
        <span class="badge badge-neutral">Cobertura: ${mesesTxt(f.mesesStock)} con stock · ${mesesTxt(f.mesesTotal)} con material en camino</span>
        <span class="badge ${f.modoEfectivo === 'historico' ? 'badge-neutral' : 'badge-warning'}" title="Base de consumo con la que se calcula esta fila">Base: ${MODO_NOMBRE[f.modoEfectivo] || 'Histórico'}${f.modoEfectivo === 'pronostico' && pron ? ' (' + ventanaPron().label + ')' : ''}${f.modoManual !== 'global' ? ' (elegida en la fila)' : ''}</span>
      </div>
      <div class="cup-card-sub">${limitanteTxt}${faltantesTxt}. Cada bobina cuenta solo en esta fila.</div>
      ${rolesHtml}
      ${renderPtTablaHtml(f)}`;
  }

  function renderComponentCoverage() {
    if (!$('cupMasterTableMP')) return;
    const filas = getFilasCobertura();
    lastComponentCoverage = filas;
    renderCupMasterTable(filas);
    renderCupDetail();
    renderComponentCoverageKpis(filas);
  }

  function render() {
    // avisa a las pantallas simplificadas (statusmp-plan-viz.js) que cambió algún dato base
    if (typeof StatusMPPlan !== 'undefined' && StatusMPPlan.notificarBase) StatusMPPlan.notificarBase();
    if (!consumoRaw.length && !stockRaw.length) {
      if ($('cupMasterRowCountMP')) $('cupMasterRowCountMP').textContent = 'Cargando…';
      if ($('cupDetailMP')) $('cupDetailMP').innerHTML = '';
      if ($('kpiRowTipoVaso')) $('kpiRowTipoVaso').innerHTML = '';
      return;
    }
    renderComponentCoverage();
    syncBaseToggle();
  }

  function exportTipoVastoToExcel() {
    if (typeof XLSX === 'undefined') { alert('La librería de exportación a Excel no cargó.'); return; }
    if (!lastComponentCoverage.length) { alert('No hay datos para exportar.'); return; }
    const data = [];
    lastComponentCoverage.forEach(f => {
      if (f.esOtros) {
        f.otros.forEach(e => {
          const m = e.material;
          data.push({
            'Vaso': 'Otros', 'Papel': 'Sin fila', 'Código': m.Bobina, 'Descripción': m.DescripcionBobina, 'Marca': m.Marca || '',
            'Motivo en Otros': e.motivo,
            'Stock disponible (m)': m.StockDisponibleAprox, 'En pedido de compra (m)': m.EnPedidoDeCompra,
            'Facturado (m)': m.PoFacturado, 'Pendiente (m)': m.PoPendienteNeto,
            'Consumo mensual (m)': e.peso, 'Consumo histórico (m/mes)': e.peso, 'Consumo pronóstico 2027 (m/mes)': '', 'Consumo esperado (m/mes)': '', 'Base de la fila': '',
            'Runway (bobina, todos los usos, m)': m.runwayMonths,
            'Vasos posibles (fila, solo stock)': '', 'Vasos posibles (fila, con material en camino)': '',
            'Meses cobertura (fila, solo stock)': '', 'Meses cobertura (fila, con material en camino)': '',
            'Estado': m.statusLabel,
          });
        });
        return;
      }
      f.rolesAplicables.forEach(rol => {
        const resumen = f.roles[rol];
        if (!resumen) return;
        resumen.materiales.forEach(e => {
          const m = e.material;
          // Siempre en metros (unidad nativa SAP), sin importar el toggle
          // Metros/Vasos de la pantalla.
          data.push({
            'Vaso': f.label, 'Papel': ROL_ETIQUETAS[rol], 'Código': m.Bobina, 'Descripción': m.DescripcionBobina, 'Marca': m.Marca || '',
            'Motivo en Otros': '',
            'Stock disponible (m)': m.StockDisponibleAprox, 'En pedido de compra (m)': m.EnPedidoDeCompra,
            'Facturado (m)': m.PoFacturado, 'Pendiente (m)': m.PoPendienteNeto,
            'Consumo mensual (m)': e.peso, 'Consumo histórico (m/mes)': e.pesoH, 'Consumo pronóstico 2027 (m/mes)': pron ? e.pesoP : '', 'Consumo esperado (m/mes)': paramsInfo ? e.pesoE : '', 'Base de la fila': MODO_NOMBRE[f.modoEfectivo] || 'Histórico',
            'Runway (bobina, todos los usos, m)': m.runwayMonths,
            'Vasos posibles (fila, solo stock)': f.vasosPosibles, 'Vasos posibles (fila, con material en camino)': f.vasosTotal,
            'Meses cobertura (fila, solo stock)': f.mesesStock, 'Meses cobertura (fila, con material en camino)': f.mesesTotal,
            'Estado': m.statusLabel,
          });
        });
      });
    });
    if (!data.length) { alert('No hay filas para exportar.'); return; }
    const ws = XLSX.utils.json_to_sheet(data);
    ws['!cols'] = Object.keys(data[0]).map(k => ({ wch: Math.max(10, Math.min(40, k.length + 4)) }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Cobertura por vaso');
    const now = new Date(); const pad = n => String(n).padStart(2, '0');
    XLSX.writeFile(wb, `CoberturaPorVasoMP_${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}.xlsx`);
  }

  function init() {
    // Filtro "Ocultar descontinuados/duplicados" -- 2026-09-14, pedido por
    // Luigi.
    if ($('tipoVasoHideDiscontinued')) {
      $('tipoVasoHideDiscontinued').addEventListener('change', () => {
        hideDiscontinuedTipoVaso = $('tipoVasoHideDiscontinued').checked;
        renderComponentCoverage();
      });
    }
    if ($('btnExportTipoVaso')) $('btnExportTipoVaso').addEventListener('click', exportTipoVastoToExcel);

    // Base de consumo Histórico / Esperado (global) y carga del archivo de
    // parámetros PT -- 2026-10-28, pedido por Luigi.
    const baseToggle = $('tipoVasoBaseToggle');
    if (baseToggle) {
      baseToggle.querySelectorAll('.chip[data-base]').forEach(btn => {
        btn.addEventListener('click', () => {
          if (btn.disabled || btn.dataset.base === modoBaseGlobal) return;
          modoBaseGlobal = btn.dataset.base;
          // Cambiar la base global reinicia las elecciones por fila.
          Object.keys(modoFila).forEach(k => delete modoFila[k]);
          syncBaseToggle();
          renderComponentCoverage();
        });
      });
    }
    const fileIn = $('paramsPTFile'), fileBtn = $('btnCargarParamsPT');
    if (fileBtn && fileIn) {
      fileBtn.addEventListener('click', () => fileIn.click());
      fileIn.addEventListener('change', () => { if (fileIn.files && fileIn.files[0]) cargarParametrosArchivo(fileIn.files[0]); fileIn.value = ''; });
    }
    if ($('btnQuitarParamsPT')) $('btnQuitarParamsPT').addEventListener('click', quitarParametros);
    const pFileIn = $('pronosticoFile'), pFileBtn = $('btnCargarPronostico');
    if (pFileBtn && pFileIn) {
      pFileBtn.addEventListener('click', () => pFileIn.click());
      pFileIn.addEventListener('change', () => { if (pFileIn.files && pFileIn.files[0]) cargarPronosticoArchivo(pFileIn.files[0]); pFileIn.value = ''; });
    }
    if ($('btnQuitarPronostico')) $('btnQuitarPronostico').addEventListener('click', quitarPronostico);
    if ($('pronHorizonte')) $('pronHorizonte').addEventListener('change', (ev) => setPronHorizonte(ev.target.value));
    syncBaseToggle();
    restaurarParametrosGuardados();
    restaurarPronosticoGuardado();

    // Toggle "Metros / Vasos" -- 2026-09-29, pedido por Luigi (ver
    // unidadCobertura arriba). Solo afecta el panel de detalle (no la
    // tabla-maestra, ver comentario en unidadCobertura); por eso solo hace
    // falta re-renderizar el detalle, no toda la vista.
    const unidadToggle = $('tipoVasoUnidadToggle');
    if (unidadToggle) {
      unidadToggle.querySelectorAll('.chip[data-unidad]').forEach(btn => {
        btn.addEventListener('click', () => {
          if (btn.dataset.unidad === unidadCobertura) return;
          unidadCobertura = btn.dataset.unidad;
          unidadToggle.querySelectorAll('.chip[data-unidad]').forEach(b => b.classList.toggle('active', b === btn));
          renderCupDetail();
        });
      });
    }
  }

  // ---- Base de cálculo para las pantallas simplificadas (statusmp-plan-viz.js) ----
  // Devuelve, por bobina, el consumo mensual en metros de las tres fuentes
  // (H histórico con migraciones, P pronóstico, E esperado) y, por PT, los
  // vasos/mes de las tres fuentes. Para las bobinas el pronóstico se promedia
  // a 12 meses y para los vasos a 3 meses (cobertura a corto plazo); el
  // horizonte que tenía el usuario se restaura al terminar.
  function getPlanBase() {
    const hAnt = pronHorizonte;
    const fijar = (n) => { pronHorizonte = n; invalidarCache(); };
    const out = { bobinas: [], filas: FILAS_VASO.map((d, i) => ({ key: d.key, label: d.label, roles: d.roles, orden: i })), pts: {}, params: {}, migraciones: migraciones.map(g => ({ de: g.de, a: g.a, pct: g.pct, aplica: g.aplica, cliente: g.cliente })), hayPronostico: !!pron };
    try {
      fijar(12);
      materials.forEach(m => {
        const c = consumoRealBobina(m);
        out.bobinas.push({
          code: m.Bobina, desc: m.DescripcionBobina, ancho: m.Ancho || null, gsm: m.Gsm || null, pe1: m.Pe1 || 0, pe2: m.Pe2 || 0,
          estado: String(m.EstadoBobina || '').toUpperCase(), lt: m.LeadTimeDias || null, stock: m.StockActual || 0,
          rol: m.RolComponente || null, usoP: m.usoPrincipal || '',
          motivoSinFila: FILA_BOBINA[m.Bobina] ? null : (MOTIVO_OTROS[m.Bobina] || 'No está en el mapeo de tipos de vaso'),
          fila: FILA_BOBINA[m.Bobina] ? { key: FILA_BOBINA[m.Bobina][0], rol: FILA_BOBINA[m.Bobina][1] } : null,
          grupos: (m.gruposUso || []).map(g => ({ label: g.label, peso: g.peso || 0 })),
          H: (c.H && c.H.peso) || 0, P: (c.P && c.P.peso) || 0, E: (c.E && c.E.peso) || 0,
          // relación vaso -> papel: metros de esta bobina por vaso de cada PT que la ha consumido
          pts: ptsDeMaterial(m).filter(v => v.grupo && !ptExcluido(v)).map(v => ({ pt: v.ItemPT, rv: v.ratio / escalaVasos(v.ItemPT), mp: v.monthlyProduccion || 0 })),
        });
      });
      // vasos por mes de cada PT (histórico con migraciones, pronóstico y esperado), mismo horizonte que el consumo de papel
      out.ptsVasos = {};
      out.bobinas.forEach(b => b.pts.forEach(x => {
        if (out.ptsVasos[x.pt]) return;
        try { out.ptsVasos[x.pt] = { H: vasosEfectivos(x.pt, 'historico') || 0, P: vasosEfectivos(x.pt, 'pronostico') || 0, E: vasosEfectivos(x.pt, 'esperado') || 0 }; } catch (e) { out.ptsVasos[x.pt] = { H: 0, P: 0, E: 0 }; }
      }));
      fijar(3);
      const codes = new Set([...stockPTUdm.keys(), ...paramsPT.keys()]);
      codes.forEach(code => {
        try {
          const v = vpuDe(code);
          out.pts[code] = { H: vasosEfectivos(code, 'historico') || 0, P: vasosEfectivos(code, 'pronostico') || 0, E: vasosEfectivos(code, 'esperado') || 0, vpu: v && v.v ? v.v : null, udm: stockPTUdm.get(code) || '' };
        } catch (e) { /* código sin datos */ }
      });
    } finally { fijar(hAnt); }
    paramsPT.forEach((p, code) => { out.params[code] = { desc: p.desc, estado: p.estado, patron: p.patron, esperado: p.esperado, generico: p.generico, corridaMin: p.corridaMin }; });
    return out;
  }

  return { getPlanBase, setStockData, setGeneralConsumoData, setComprasData, setParametrosPT, setConsumoClienteData, setStockPTData, setPronosticoData, setPronHorizonte, parsePronosticoHoja, cargarParametrosArchivo, cargarPronosticoArchivo, init, render,
    __test: { monthsBetween, mesesDeVentana, vasosPorUdm, materiales: () => materials, produccionMes: () => ptProduccionMes, unidad: () => unidadBeas } };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = MPStockViz;
}
