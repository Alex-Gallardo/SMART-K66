// =============================================================================
// Dashboard de Producción v2 — lógica compartida (usada por Index.cshtml y
// local.html, para que la versión que instala IT y la versión de prueba local
// de Luigi nunca se desalineen).
//
// Basado en el script original de "Dashboard produccion" — mismos cálculos de
// KPIs/eficiencia/tabla, sin tocar esa lógica. Sobre eso: filtros
// multi-selección de Producto, Recurso, Familia y Categoría, tema de color
// por empresa, tendencia en barras apiladas con referencia de capacidad
// disponible, y presets de fecha.
//
// Expected row shape (viene de dashboard_v2.sql):
//   Fecha, OT, PosicionOT, ItemID, DescripcionItem, UnidadMedida,
//   CodigoRecurso, DescripcionRecurso, Turno, Supervisor, "Motivo de Paro",
//   "Tiempo de Paro", "Horas Paro Reportadas", "Registros Sin Tiempo Paro",
//   FamilyCode, FamilyName, TipoItem,
//   EstadoOT, "Cantidad Planeada", "Cantidad Hecha", "Cantidad Real Día",
//   "Cantidad Real Turno", "Hora Plan",
//   "Hora Real Día", "Hora Real Rango", "Hora Real OT",
//   "Pieza*turnoPlan", "Pieza*turnoReal", "Eficiencia Dia", "Eficiencia Rango"
// "Cantidad Real Día" conserva el total físico de IGN1 para el KPI y las
// gráficas por fecha, item, familia y categoría, sin duplicar por recurso;
// "Cantidad Real Turno" viene de BEAS_ARBZEIT.MENGE_GUT y alimenta el
// detalle, las tasas por hora y la gráfica de cantidad por recurso.
// =============================================================================

const ProduccionV2Dashboard = (() => {
    const $ = id => document.getElementById(id);

    const fmt = n => {
        if (n === null || n === undefined || isNaN(n)) return '—';
        return Number(n).toLocaleString('es-GT', { maximumFractionDigits: 2 });
    };

    const fmtPct = n => {
        if (n === null || n === undefined || isNaN(n)) return '—';
        return (Number(n)).toFixed(1) + '%';
    };

    // Colores fijos por categoría, iguales para las tres empresas.
    const COLORES = {
        real: '#22c55e',
        cantidad: '#1e40af',
        cantidadBorde: '#3b82f6',
        error: '#ef4444',
        sinReportar: '#fb923c',
        disponible: '#94a3b833',
        paroA: '#facc15', // paro: franjas amarillo / negro
        paroB: '#111111',
        oee: '#38bdf8',
        plan: '#fbbf24'
    };

    const DOW = ['Do', 'Lu', 'Ma', 'Mi', 'Ju', 'Vi', 'Sá'];
    const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

    function dayLabel(dateStr) {
        const d = new Date(dateStr);
        if (isNaN(d)) return dateStr;
        const dd = String(d.getUTCDate()).padStart(2, '0');
        const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
        return `${DOW[d.getUTCDay()]} ${dd}/${mm}`;
    }

    function isLeapYear(y) {
        return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
    }

    // ---- date normalization — the real SAP export gives "Fecha" as DD/MM/YYYY
    // text (e.g. "05/01/2026" = 5 de enero), NOT ISO. Every bit of this file
    // that compares/buckets dates assumes ISO YYYY-MM-DD, so we normalize once
    // here, right when data comes in, instead of re-guessing the format in every
    // function that touches a date. Handles ISO (passthrough), DD/MM/YYYY (the
    // format actually seen from datos_prueba.xls), and falls back to whatever
    // the JS Date parser can do for anything else. ----
    function normalizeFechaToISO(v) {
        if (v === null || v === undefined) return v;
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
        return s;
    }

    // ---- bucket helpers (day/week/month/year) — used by drawTrend to group
    // the trend chart at a coarser grain when the day-by-day view gets busy ----
    function bucketKey(dateStr, bucket) {
        const d = String(dateStr).slice(0, 10);
        if (bucket === 'week') return isoWeek(dateStr);
        if (bucket === 'month') return d.slice(0, 7);
        if (bucket === 'year') return d.slice(0, 4);
        return d;
    }

    function bucketLabel(key, bucket) {
        if (bucket === 'month') {
            const [y, m] = key.split('-').map(Number);
            return `${MESES[m - 1]} ${y}`;
        }
        if (bucket === 'week' || bucket === 'year') return key;
        return dayLabel(key);
    }

    function bucketHours(key, bucket) {
        if (bucket === 'week') return 168;
        if (bucket === 'month') {
            const [y, m] = key.split('-').map(Number);
            return new Date(Date.UTC(y, m, 0)).getUTCDate() * 24;
        }
        if (bucket === 'year') {
            const y = Number(key);
            return (isLeapYear(y) ? 366 : 365) * 24;
        }
        return 24;
    }

    function formatLocalDateISO(date) {
        const y = date.getFullYear();
        const m = String(date.getMonth() + 1).padStart(2, '0');
        const d = String(date.getDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
    }

    function resourceValue(row) {
        return String(row.CodigoRecurso || row.DescripcionRecurso || '—');
    }

    function resourceLabel(row) {
        const code = String(row.CodigoRecurso || '').trim();
        const description = String(row.DescripcionRecurso || '').trim();
        if (code && description && code !== description) return `${code} — ${description}`;
        return description || code || '—';
    }

    // La planta no viene como columna independiente. Se deriva del prefijo
    // estable del código de recurso, usando la descripción solo como respaldo.
    function plantaFromRecurso(row) {
        const source = String(row.CodigoRecurso || row.DescripcionRecurso || '')
            .trim()
            .toUpperCase();
        if (source.startsWith('PC')) return 'PC';
        if (source.startsWith('PP')) return 'PP';
        return null;
    }

    function dailyQuantity(row) {
        const value = Number(row["Cantidad Real Día"]);
        return Number.isFinite(value) ? value : 0;
    }

    function dailyProductionKey(row, includeResource) {
        const base = [
            normalizeFechaToISO(row.Fecha) || '',
            row.OT ?? '',
            row.PosicionOT ?? '',
            row.ItemID ?? ''
        ].join('|');
        return includeResource ? `${base}|${resourceValue(row)}` : base;
    }

    // La cantidad de IGN1 se repite por cada recurso de la misma OT/posición.
    // Para totales físicos se cuenta una vez por día/OT/posición/item; para la
    // gráfica por recurso se cuenta una vez adicional por recurso.
    function aggregateDailyQuantity(rows, groupSelector, includeResource) {
        const totals = {};
        const seen = new Set();

        rows.forEach(row => {
            const uniqueKey = dailyProductionKey(row, includeResource);
            if (seen.has(uniqueKey)) return;
            seen.add(uniqueKey);

            const group = String(groupSelector(row));
            totals[group] = (totals[group] || 0) + dailyQuantity(row);
        });

        return totals;
    }

    // Capacidad nominal de horas reloj para los dos turnos diarios. Las tasas
    // de producción del SQL usan las horas reales, no esta constante.
    const TURNO_HORAS = 12;
    const TURNOS_VALIDOS = ['Dia', 'Noche'];

    function normalizeTurno(value) {
        const turno = String(value || '').trim().toLowerCase();
        if (turno === '1' || turno === 'dia' || turno === 'día') return 'Dia';
        if (turno === '2' || turno === 'noche') return 'Noche';
        return '';
    }

    // =========================================================================
    // RECURSO → MÁQUINA FÍSICA
    // La disponibilidad se mide por máquina y turno, no por código de recurso.
    //  - maquina:  códigos que son la misma máquina se suman bajo uno solo.
    //  - paralelo: la máquina corre varias posiciones/OT a la vez; las horas
    //              del turno son la MAYOR de sus posiciones, no la suma.
    //  - tipo:     'Máquina' | 'Auxiliar' | 'Proceso manual'. Los procesos
    //              manuales no cuentan para horas ni OEE salvo que se elijan
    //              en el filtro "Tipo de recurso".
    // Lista confirmada por Luigi el 18/12/2026. Para agregar o corregir un
    // recurso basta con editar esta tabla; si se agrega una máquina que agrupa
    // códigos, también su nombre en NOMBRE_MAQUINA.
    // =========================================================================
    const RECURSO_CONFIG = {
        // PC INYECTORA 01 — el código principal también corre en paralelo.
        'PCMQ0016': { paralelo: true },
        'PCMQ0017': { maquina: 'PCMQ0016', paralelo: true }, // IB15
        'PCMQ0019': { maquina: 'PCMQ0016', paralelo: true }, // IB03
        'PCMQ0020': { maquina: 'PCMQ0016', paralelo: true }, // IB07
        'PCMQ0021': { maquina: 'PCMQ0016', paralelo: true }, // IB13
        'PCMQ0069': { maquina: 'PCMQ0016', paralelo: true }, // IB02
        'PCMQ0071': { maquina: 'PCMQ0016', paralelo: true }, // IB05
        // PC MEZCLADOR 01 MOLIDOS
        'PCMQ0022': { paralelo: true },
        'PCMQ0023': { maquina: 'PCMQ0022', paralelo: true }, // IB15
        // PC TERMOFORMADORA V1 = PC TERMOFORMADORA Y BORDEADORA V1
        'PCMQ0072': { maquina: 'PCMQ0070' },
        // PP FORMADORA 01 PAPEL BMP = PP FORMADORA PAPEL BMP BMI
        'PPMQ0013': { maquina: 'PPMQ0005' },
        // Pendientes de bloquear en SAP; mientras tanto se suman a su reemplazo.
        'IMPPAP01': { maquina: 'PPMQ0015' },
        'SLI01': { maquina: 'PPMQ0031' },
        'ARMADO': { maquina: 'PCMQ0068', tipo: 'Proceso manual' },
        // Corren varias posiciones en paralelo, sin agrupar.
        'PPMQ0017': { paralelo: true },
        'PPMQ0018': { paralelo: true },
        'PPMQ0019': { paralelo: true },
        'PPMQ0020': { paralelo: true },
        'PPMQ0021': { paralelo: true },
        'PPMQ0022': { paralelo: true }
    };
    // Nombre de cada máquina que agrupa códigos. Respaldo para cuando el código
    // agrupador no trae filas propias en los datos cargados (ej. PPMQ0005: todo
    // se reporta en PPMQ0013), para que no salga solo el código.
    const NOMBRE_MAQUINA = {
        'PCMQ0016': 'PC INYECTORA 01',
        'PCMQ0022': 'PC MEZCLADOR 01 MOLIDOS',
        'PCMQ0070': 'PC TERMOFORMADORA V1',
        'PPMQ0005': 'PP FORMADORA 01 PAPEL BMP',
        'PPMQ0031': 'PP SLITTER 01 PAPEL',
        'PPMQ0015': 'PP IMPRESORA 01 PAPEL',
        'PCMQ0068': 'PC ARMADO'
    };
    const TIPOS_RECURSO = ['Máquina', 'Auxiliar', 'Proceso manual'];
    const CODIGOS_AGRUPADORES = new Set(
        Object.values(RECURSO_CONFIG).map(config => config.maquina).filter(Boolean));

    let descPorCodigo = {}; // código → descripción de los datos cargados

    function setResourceDescriptions(rows) {
        descPorCodigo = {};
        rows.forEach(row => {
            if (row && row.CodigoRecurso && row.DescripcionRecurso) {
                descPorCodigo[String(row.CodigoRecurso).trim().toUpperCase()] = row.DescripcionRecurso;
            }
        });
    }

    function infoRecurso(row) {
        const code = String(row.CodigoRecurso || '').trim().toUpperCase();
        const description = String(row.DescripcionRecurso || '').trim().toUpperCase();
        const config = RECURSO_CONFIG[code] || {};
        const target = config.maquina ? (RECURSO_CONFIG[config.maquina] || {}) : config;
        let tipo = config.tipo || target.tipo;
        if (!tipo) {
            if (/PROCESOS MANUALES|ARMADO/.test(description)) tipo = 'Proceso manual';
            else if (/MOLINO|MEZCLADOR|COMPACTADORA|PELETIZADORA/.test(description)) tipo = 'Auxiliar';
            else tipo = 'Máquina';
        }
        return {
            maquina: config.maquina || code || description || '—',
            tipo,
            paralelo: Boolean(config.paralelo || target.paralelo)
        };
    }

    function machineValue(row) {
        return infoRecurso(row).maquina;
    }

    // Etiqueta de la máquina física para el filtro Recurso y las gráficas.
    function machineLabel(row) {
        const code = String(row.CodigoRecurso || '').trim().toUpperCase();
        if (!code) return resourceLabel(row);

        const machine = machineValue(row);
        const label = resourceLabel({
            CodigoRecurso: machine,
            DescripcionRecurso: descPorCodigo[machine]
                || (machine === code ? row.DescripcionRecurso : '')
                || NOMBRE_MAQUINA[machine]
        });
        return CODIGOS_AGRUPADORES.has(machine) ? `${label} (agrupada)` : label;
    }

    // Cantidad confirmada en BEAS por turno, agrupada por máquina física.
    function aggregateShiftQuantity(rows) {
        const totals = {};
        rows.forEach(row => {
            const label = machineLabel(row);
            totals[label] = (totals[label] || 0) + (+row["Cantidad Real Turno"] || 0);
        });
        return totals;
    }

    // Cuenta transiciones de producto por máquina. Es una aproximación: los
    // datos solo permiten ordenar por fecha y turno, no por hora del evento.
    // En máquinas paralelas la secuencia se sigue por código de recurso: dos
    // moldes corriendo a la vez no son un cambio de molde.
    function computeCambiosDeMolde(rows) {
        const turnoOrden = { Dia: 1, Noche: 2 };
        const porRecurso = {};

        rows.forEach((row, sequence) => {
            const info = infoRecurso(row);
            const identity = info.paralelo
                ? `${info.maquina}|${resourceValue(row)}`
                : info.maquina;
            if (!porRecurso[identity]) {
                porRecurso[identity] = { machine: info.maquina, labels: new Set(), rows: [] };
            }
            porRecurso[identity].labels.add(machineLabel(row));
            porRecurso[identity].rows.push({ row, sequence });
        });

        let total = 0;
        const recursosConCambio = new Set();
        const porRecursoCount = {};
        const porDiaRecurso = {};

        Object.values(porRecurso).forEach(resource => {
            const seen = new Set();
            const events = [];

            resource.rows.forEach(({ row, sequence }) => {
                const itemId = String(row.ItemID || '').trim();
                if (!itemId) return;

                const fecha = normalizeFechaToISO(row.Fecha) || '';
                const turno = normalizeTurno(row.Turno);
                const key = `${fecha}|${turno}|${itemId}`;
                if (seen.has(key)) return;

                seen.add(key);
                events.push({ fecha, turno, itemId, sequence });
            });

            events.sort((a, b) => {
                if (a.fecha !== b.fecha) return a.fecha < b.fecha ? -1 : 1;
                const byShift = (turnoOrden[a.turno] || 9) - (turnoOrden[b.turno] || 9);
                return byShift || a.sequence - b.sequence;
            });

            let count = 0;
            for (let i = 1; i < events.length; i++) {
                if (events[i].itemId === events[i - 1].itemId) continue;
                count++;
                const dayKey = `${events[i].fecha}|${resource.machine}`;
                porDiaRecurso[dayKey] = (porDiaRecurso[dayKey] || 0) + 1;
            }

            resource.labels.forEach(label => {
                porRecursoCount[label] = (porRecursoCount[label] || 0) + count;
            });
            if (count > 0) recursosConCambio.add(resource.machine);
            total += count;
        });

        return { total, recursosConCambio, porRecursoCount, porDiaRecurso };
    }

    // "Hora Plan" pertenece a la OT/posición/recurso completa. Para mostrarla
    // en la tendencia se reparte entre los días activos de esa combinación.
    function apportionPlanPorDia(rows) {
        const combinations = {};

        rows.forEach(row => {
            const key = `${row.OT}|${row.PosicionOT}|${resourceValue(row)}`;
            const day = normalizeFechaToISO(row.Fecha) || '';
            if (!day) return;
            if (!combinations[key]) {
                combinations[key] = { plan: +row["Hora Plan"] || 0, days: new Set() };
            }
            combinations[key].days.add(day);
        });

        const planPorDia = {};
        Object.values(combinations).forEach(combination => {
            if (!combination.days.size) return;
            const dailyPlan = combination.plan / combination.days.size;
            combination.days.forEach(day => {
                planPorDia[day] = (planPorDia[day] || 0) + dailyPlan;
            });
        });
        return planPorDia;
    }

    const COMIDA_HORAS = 1;             // tiempo planificado, fuera del OEE
    const RENDIMIENTO_SOSPECHOSO = 1.2; // > 120%: estándar de BEAS dudoso
    const TOLERANCIA_HORAS = 0.01;

    function incluirManuales() {
        return Boolean(msel.mselTipoRecurso &&
            msel.mselTipoRecurso.getSelected().has('Proceso manual'));
    }

    function claveTurno(row) {
        const turno = normalizeTurno(row.Turno);
        if (!TURNOS_VALIDOS.includes(turno)) return null;
        return `${normalizeFechaToISO(row.Fecha) || ''}|${turno}|${machineValue(row)}`;
    }

    // Por cada máquina + fecha + turno con al menos una confirmación en BEAS:
    //   Reales           = horas de producción reportadas (ZEIT)
    //   Paro             = horas de paro reportadas (UDF4)
    //   Sin reportar     = 12 h − Reales − Paro
    //   Error digitación = lo que Reales + Paro exceda de 12 h
    // Un turno sin ninguna confirmación cuenta 12 h como Disponible.
    function computeTurnos(rows, conManuales) {
        const turnos = new Map();
        const maquinas = new Map(); // máquina → etiqueta

        rows.forEach(row => {
            if (!row.CodigoRecurso && !row.DescripcionRecurso) return;
            const info = infoRecurso(row);
            if (info.tipo === 'Proceso manual' && !conManuales) return;

            const nombre = machineLabel(row);
            maquinas.set(info.maquina, nombre);
            const key = claveTurno(row);
            if (!key) return;

            if (!turnos.has(key)) {
                turnos.set(key, {
                    fecha: normalizeFechaToISO(row.Fecha) || '',
                    turno: normalizeTurno(row.Turno),
                    maquina: info.maquina, nombre, paralelo: false,
                    realSum: 0, realMax: 0, paroSum: 0, paroMax: 0,
                    horasEstandar: 0, horasConEstandar: 0,
                    filas: 0, filasSinParo: 0, ots: new Set()
                });
            }

            const t = turnos.get(key);
            const horas = Math.max(+row["Hora Real Día"] || 0, 0);
            const paro = Math.max(+row["Horas Paro Reportadas"] || 0, 0);
            t.paralelo = t.paralelo || info.paralelo;
            t.realSum += horas;
            t.realMax = Math.max(t.realMax, horas);
            t.paroSum += paro;
            t.paroMax = Math.max(t.paroMax, paro);
            t.filas++;
            // El SQL cuenta confirmaciones; aquí se cuentan filas del detalle
            // para que "N de M registros" use la misma unidad.
            if (+row["Registros Sin Tiempo Paro"] > 0) t.filasSinParo++;
            t.ots.add(`${row.OT}/${row.PosicionOT}`);

            const planeada = +row["Cantidad Planeada"];
            const horaPlan = +row["Hora Plan"];
            const producida = +row["Cantidad Real Turno"];
            if (planeada > 0 && horaPlan > 0 && producida > 0 && horas > 0) {
                t.horasEstandar += producida * horaPlan / planeada;
                t.horasConEstandar += horas;
            }
        });

        turnos.forEach(t => {
            t.real = t.paralelo ? t.realMax : t.realSum;
            t.paro = t.paralelo ? t.paroMax : t.paroSum;
            const total = t.real + t.paro;
            t.error = total > TURNO_HORAS + TOLERANCIA_HORAS;
            t.exceso = t.error ? total - TURNO_HORAS : 0;
            t.sinReportar = Math.max(TURNO_HORAS - total, 0);
            // Lo que cabe en el turno; el exceso va solo en Error digitación.
            t.realCap = Math.min(t.real, TURNO_HORAS);
            t.paroCap = Math.min(t.paro, TURNO_HORAS - t.realCap);
            t.rendimiento = t.horasConEstandar > 0
                ? t.horasEstandar / t.horasConEstandar
                : null;
        });

        return { turnos, maquinas };
    }

    // Reales + Paro + Sin reportar + Disponible = capacidad de esas fechas.
    function desglosarDias(fechas, turnosInfo) {
        const total = {
            real: 0, realReportado: 0, paro: 0, sinReportar: 0, disponible: 0,
            exceso: 0, turnosError: 0, turnosConReporte: 0
        };
        fechas.forEach(fecha => {
            turnosInfo.maquinas.forEach((_, maquina) => {
                TURNOS_VALIDOS.forEach(turno => {
                    const t = turnosInfo.turnos.get(`${fecha}|${turno}|${maquina}`);
                    if (!t) {
                        total.disponible += TURNO_HORAS;
                        return;
                    }
                    total.turnosConReporte++;
                    total.real += t.realCap;
                    total.realReportado += t.real;
                    total.paro += t.paroCap;
                    total.sinReportar += t.sinReportar;
                    total.exceso += t.exceso;
                    if (t.error) total.turnosError++;
                });
            });
        });
        return total;
    }

    // OEE preliminar = Disponibilidad × Rendimiento × Calidad
    //   Disponibilidad = horas reales ÷ (12 h − 1 h de comida) por turno
    //   Rendimiento    = horas estándar de lo producido ÷ horas reales
    //                    (tope de 100% por turno)
    //   Calidad        = 100% hasta que se mida el scrap
    // Los turnos con error de digitación se excluyen.
    function computeOee(turnosInfo, fechas) {
        const horasProgramadas = TURNO_HORAS - COMIDA_HORAS;
        let programadas = 0;
        let reales = 0;
        let realesConEstandar = 0;
        let ponderado = 0;
        let excluidos = 0;
        let sospechosos = 0;

        turnosInfo.turnos.forEach(t => {
            if (fechas && !fechas.has(t.fecha)) return;
            if (t.error) {
                excluidos++;
                return;
            }
            const real = Math.min(t.real, horasProgramadas);
            programadas += horasProgramadas;
            reales += real;
            if (t.rendimiento === null) return;
            if (t.rendimiento > RENDIMIENTO_SOSPECHOSO) sospechosos++;
            realesConEstandar += real;
            ponderado += real * Math.min(t.rendimiento, 1);
        });

        const disponibilidad = programadas > 0 ? reales / programadas : null;
        const rendimiento = realesConEstandar > 0 ? ponderado / realesConEstandar : null;
        const calidad = 1;
        return {
            disponibilidad,
            rendimiento,
            calidad,
            oee: disponibilidad !== null && rendimiento !== null
                ? disponibilidad * rendimiento * calidad
                : null,
            excluidos,
            sospechosos
        };
    }

    // Horas reportadas por máquina (respeta las que corren en paralelo). Las
    // horas sin turno válido se suman tal cual para no ocultarlas.
    function computeHorasPorMaquina(rows) {
        const horas = {};
        computeTurnos(rows, true).turnos.forEach(t => {
            horas[t.nombre] = (horas[t.nombre] || 0) + t.real;
        });
        rows.forEach(row => {
            const sinTurno = +row["Hora Real Día"] || 0;
            if (!sinTurno || claveTurno(row)) return;
            const label = machineLabel(row);
            horas[label] = (horas[label] || 0) + sinTurno;
        });
        return horas;
    }

    // Horas reales (hasta 12 h por turno) contra 24 h por cada día con filas.
    function computeUtilizacion(rows) {
        const porMaquina = {};
        rows.forEach(row => {
            const label = machineLabel(row);
            if (!porMaquina[label]) porMaquina[label] = { real: 0, dias: new Set() };
            porMaquina[label].dias.add(normalizeFechaToISO(row.Fecha));
        });
        computeTurnos(rows, true).turnos.forEach(t => {
            if (porMaquina[t.nombre]) porMaquina[t.nombre].real += t.realCap;
        });
        return Object.entries(porMaquina).map(([label, value]) =>
            [label, +(value.real / (value.dias.size * 24) * 100).toFixed(1)]);
    }

    function enumerarDias(desde, hasta) {
        const days = [];
        if (!desde || !hasta) return days;

        const current = new Date(`${desde}T00:00:00Z`);
        const end = new Date(`${hasta}T00:00:00Z`);
        if (isNaN(current) || isNaN(end) || current > end) return days;

        while (current <= end) {
            days.push(current.toISOString().slice(0, 10));
            current.setUTCDate(current.getUTCDate() + 1);
        }
        return days;
    }

    let raw = [];
    let charts = {};
    const msel = {}; // id -> MultiSelect instance

    function isoWeek(d) {
        const date = new Date(d);
        date.setUTCDate(date.getUTCDate() + 4 - (date.getUTCDay() || 7));
        const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
        const wk = Math.ceil((((date - yearStart) / 86400000) + 1) / 7);
        return date.getUTCFullYear() + '-W' + String(wk).padStart(2, '00');
    }

    function effClass(pct) {
        if (pct === null || pct === undefined || isNaN(pct)) return '';
        if (pct >= 90) return 'eff-good';
        if (pct >= 60) return 'eff-warn';
        return 'eff-bad';
    }

    function destroyCharts() {
        Object.values(charts).forEach(c => { if (c) c.destroy(); });
        charts = {};
    }

    // =========================================================================
    // TEMA POR EMPRESA — swaps only the brand accent color (buttons, badge,
    // KPI highlight, primary chart series). The dark background/panels and the
    // semantic good/warn/bad colors (efficiency, utilization) are left alone on
    // purpose — a full reskin per company (BOLIK black+yellow, Escocesa
    // red+gold) would fight with those meaning-carrying colors and with chart
    // legibility. See README for the reasoning; easy to revisit if you want a
    // bolder reskin instead.
    // =========================================================================
    function applyPalette(empresa) {
        document.documentElement.setAttribute('data-empresa', empresa || 'GRACO');
        const badge = $('brandBadge');
        if (badge) {
            const initials = { GRACO: 'GP', BOLIK: 'BK', ESCOCESA: 'ES' };
            badge.textContent = initials[empresa] || '?';
        }
    }

    // =========================================================================
    // MULTI-SELECT — dependency-free checkbox dropdown with search. An empty
    // selection means "no filter" (show everything), matching how the old
    // single "Todos" option worked; checking specific items narrows to those.
    // =========================================================================
    function createMultiSelect(containerId, onChangeCb) {
        const root = $(containerId);
        const btn = root.querySelector('.msel-btn');
        const panel = root.querySelector('.msel-panel');
        const search = root.querySelector('.msel-search');
        const optionsBox = root.querySelector('.msel-options');
        const clearBtn = root.querySelector('[data-act="clear"]');

        let allValues = [];   // [{value, label}]
        let selected = new Set();

        function renderOptions() {
            const q = (search.value || '').trim().toLowerCase();
            while (optionsBox.firstChild) optionsBox.removeChild(optionsBox.firstChild);
            allValues
                .filter(o => !q || o.label.toLowerCase().includes(q))
                .forEach(o => {
                    const row = document.createElement('label');
                    const checkbox = document.createElement('input');
                    const text = document.createElement('span');
                    row.className = 'msel-option';
                    checkbox.type = 'checkbox';
                    checkbox.checked = selected.has(o.value);
                    text.textContent = o.label;
                    row.appendChild(checkbox);
                    row.appendChild(text);
                    row.addEventListener('click', (e) => {
                        e.preventDefault();
                        if (selected.has(o.value)) selected.delete(o.value); else selected.add(o.value);
                        renderOptions();
                        updateButtonLabel();
                        onChangeCb();
                    });
                    optionsBox.appendChild(row);
                });
        }

        function updateButtonLabel() {
            if (selected.size === 0) {
                btn.textContent = 'Todos';
                btn.classList.remove('filtered');
            } else if (selected.size === 1) {
                const o = allValues.find(v => v.value === [...selected][0]);
                btn.textContent = o ? o.label : '1 seleccionado';
                btn.classList.add('filtered');
            } else {
                btn.textContent = `${selected.size} seleccionados`;
                btn.classList.add('filtered');
            }
        }

        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            document.querySelectorAll('.msel.open').forEach(m => { if (m !== root) m.classList.remove('open'); });
            root.classList.toggle('open');
        });

        document.addEventListener('click', (e) => {
            // Use composedPath (captured at dispatch time) instead of root.contains(e.target):
            // selecting a checkbox re-renders the options list (removing the clicked row from
            // the DOM) before this bubbles up, which would make root.contains(e.target) wrongly
            // report "outside" and close the panel on every selection.
            const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
            if (!path.includes(root) && !root.contains(e.target)) root.classList.remove('open');
        });

        search.addEventListener('input', renderOptions);

        clearBtn.addEventListener('click', (e) => {
            e.preventDefault();
            selected.clear();
            renderOptions();
            updateButtonLabel();
            onChangeCb();
        });

        return {
            setOptions(values) {
                // values: array of {value, label}, or array of strings
                allValues = values.map(v => typeof v === 'string' ? { value: v, label: v } : v);
                // drop selections that no longer exist in the loaded data
                selected = new Set([...selected].filter(v => allValues.some(o => o.value === v)));
                renderOptions();
                updateButtonLabel();
            },
            getSelected() { return selected; },
            clear() { selected.clear(); updateButtonLabel(); }
        };
    }

    function onFilterChange() {
        populateFilterOptions();
        render();
    }

    function initMultiSelects() {
        ['mselItem', 'mselRecurso', 'mselFamilia', 'mselTipo', 'mselPlanta', 'mselTipoRecurso'].forEach(id => {
            msel[id] = createMultiSelect(id, onFilterChange);
        });
    }

    // ---- date range (client-side) — narrows whatever rows are currently
    // loaded (from the server fetch on Index.cshtml, or from the uploaded
    // file on local.html) without needing a new query. Blank = no filter. ----
    function dateInRange(r) {
        const fromEl = $('from'), toEl = $('to');
        const from = fromEl && fromEl.value;
        const to = toEl && toEl.value;
        if (!from && !to) return true;
        const fecha = String(r.Fecha || '').slice(0, 10);
        if (from && fecha < from) return false;
        if (to && fecha > to) return false;
        return true;
    }

    function initDateRangeIfEmpty() {
        const fromEl = $('from'), toEl = $('to');
        if (!fromEl || !toEl) return;
        if (fromEl.value || toEl.value) return; // don't clobber a range already set (e.g. by Index.cshtml)
        if (raw.length === 0) return;
        const dates = raw.map(r => String(r.Fecha || '').slice(0, 10)).filter(Boolean).sort();
        fromEl.value = dates[0];
        toEl.value = dates[dates.length - 1];
    }

    // ---- filter control population — CASCADING: each select's own option
    // list is built from rows matching every OTHER active filter (but not
    // itself), so e.g. picking a Recurso narrows which Familia/Categoría
    // values even show up as choices. ----
    function rowsMatchingFilters(except) {
        const skip = new Set(except || []);
        const fItems = skip.has('item') ? new Set() : msel.mselItem.getSelected();
        const fRecursos = skip.has('recurso') ? new Set() : msel.mselRecurso.getSelected();
        const fFamilias = skip.has('familia') ? new Set() : msel.mselFamilia.getSelected();
        const fTipos = skip.has('tipo') ? new Set() : msel.mselTipo.getSelected();
        const fPlantas = skip.has('planta') ? new Set() : msel.mselPlanta.getSelected();
        const fTiposRecurso = skip.has('tipoRecurso') ? new Set() : msel.mselTipoRecurso.getSelected();
        const fEstado = skip.has('estado') ? '' : ($('filEstado') ? $('filEstado').value : '');

        return raw.filter(r => {
            if (fItems.size && !fItems.has(r.ItemID)) return false;
            if (fRecursos.size && !fRecursos.has(machineValue(r))) return false;
            if (fFamilias.size && !fFamilias.has(r.FamilyName)) return false;
            if (fTipos.size && !fTipos.has(r.TipoItem)) return false;
            if (fPlantas.size && !fPlantas.has(plantaFromRecurso(r))) return false;
            if (fTiposRecurso.size && !fTiposRecurso.has(infoRecurso(r).tipo)) return false;
            if (fEstado && r.EstadoOT !== fEstado) return false;
            if (!skip.has('fecha') && !dateInRange(r)) return false;
            return true;
        });
    }

    function populateFilterOptions() {
        const items = new Map();   // code -> "code — desc"
        rowsMatchingFilters(['item']).forEach(r => {
            if (r.ItemID) items.set(r.ItemID, r.DescripcionItem ? `${r.ItemID} — ${r.DescripcionItem}` : r.ItemID);
        });
        msel.mselItem.setOptions([...items.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([value, label]) => ({ value, label })));

        const recursos = new Map();
        rowsMatchingFilters(['recurso']).forEach(r => {
            const value = machineValue(r);
            if (value !== '—') recursos.set(value, machineLabel(r));
        });
        msel.mselRecurso.setOptions(
            [...recursos.entries()]
                .sort((a, b) => a[1].localeCompare(b[1]))
                .map(([value, label]) => ({ value, label }))
        );

        const familias = new Set();
        rowsMatchingFilters(['familia']).forEach(r => { if (r.FamilyName) familias.add(r.FamilyName); });
        msel.mselFamilia.setOptions([...familias].sort());

        const tipos = new Set();
        rowsMatchingFilters(['tipo']).forEach(r => { if (r.TipoItem) tipos.add(r.TipoItem); });
        msel.mselTipo.setOptions([...tipos].sort());

        const plantas = new Set();
        rowsMatchingFilters(['planta']).forEach(r => {
            const planta = plantaFromRecurso(r);
            if (planta) plantas.add(planta);
        });
        msel.mselPlanta.setOptions([...plantas].sort());

        const tiposRecurso = new Set(
            rowsMatchingFilters(['tipoRecurso']).map(r => infoRecurso(r).tipo));
        msel.mselTipoRecurso.setOptions(TIPOS_RECURSO.filter(tipo => tiposRecurso.has(tipo)));
    }

    function applyFilters() {
        return rowsMatchingFilters([]);
    }

    function render() {
        if (raw.length === 0) {
            ['kpiOee', 'kpiReal', 'kpiPlan', 'kpiParo', 'kpiSinReportar', 'kpiDisponible',
                'kpiError', 'kpiEM', 'kpiCambios']
                .forEach(id => { if ($(id)) $(id).textContent = '—'; });
            ['kpiOeeSub', 'kpiRealSub', 'kpiPlanSub', 'kpiParoSub', 'kpiSinReportarSub',
                'kpiDisponibleSub', 'kpiErrorSub', 'kpiCambiosSub']
                .forEach(id => { if ($(id)) $(id).textContent = ''; });
            $('kpiError').className = 'value';
            clearChildren($('tabla').querySelector('tbody'));
            clearChildren($('tablaErrores').querySelector('tbody'));
            $('erroresCount').textContent = '—';
            $('erroresCount').className = 'collapse-count';
            destroyCharts();
            $('status').textContent = 'Sin datos cargados.';
            return;
        }

        const filtered = applyFilters();
        $('status').textContent = `${filtered.length} de ${raw.length} filas · filtros aplicados`;

        const cambios = computeCambiosDeMolde(filtered);

        renderKpis(filtered, cambios);
        drawTrend(filtered, cambios);
        drawQtyTrend(filtered);
        drawByResource(filtered, cambios);
        drawByResourceQty(filtered, cambios);
        drawUtil(filtered);
        drawByFamily(filtered);
        drawByItem(filtered);
        drawByTipo(filtered);
        drawMotivoParo(filtered);
        renderTable(filtered);
    }

    function computeMotivoParoDist(rows) {
        const counts = new Map();
        let sinRegistrar = 0;

        rows.forEach(row => {
            const rawValue = row["Motivo de Paro"];
            const value = rawValue === null || rawValue === undefined
                ? ''
                : String(rawValue).trim();
            if (!value) {
                sinRegistrar++;
                return;
            }

            const key = value.toLocaleLowerCase('es');
            if (!counts.has(key)) counts.set(key, { label: value, count: 0 });
            counts.get(key).count++;
        });

        const sorted = [...counts.values()].sort((a, b) =>
            b.count - a.count || a.label.localeCompare(b.label, 'es'));
        const top = sorted.slice(0, 12);
        const otrosCount = sorted.slice(12).reduce((total, item) => total + item.count, 0);
        return {
            top,
            otrosCount,
            sinRegistrar,
            totalConMotivo: sorted.reduce((total, item) => total + item.count, 0)
        };
    }

    function drawMotivoParo(rows) {
        const canvas = $('chartMotivoParo');
        if (!canvas) return;

        const distribution = computeMotivoParoDist(rows);
        const labels = distribution.top.map(item =>
            item.label.length > 40 ? item.label.slice(0, 37) + '…' : item.label);
        const data = distribution.top.map(item => item.count);
        const colors = distribution.top.map(() => patronParo());

        if (distribution.otrosCount > 0) {
            labels.push('Otros');
            data.push(distribution.otrosCount);
            colors.push('#94a3b8');
        }
        if (distribution.sinRegistrar > 0) {
            labels.push('Sin motivo registrado');
            data.push(distribution.sinRegistrar);
            colors.push('#334155');
        }

        charts.motivoParo?.destroy();
        charts.motivoParo = new Chart(canvas, {
            type: 'bar',
            data: {
                labels,
                datasets: [{ label: 'Filas', data, backgroundColor: colors }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                indexAxis: 'y',
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        callbacks: {
                            afterLabel: context => {
                                const total = distribution.totalConMotivo + distribution.sinRegistrar;
                                return `${fmtPct(total ? context.parsed.x / total * 100 : 0)} de las filas visibles`;
                            }
                        }
                    }
                },
                scales: {
                    x: { beginAtZero: true, ticks: { color: '#94a3b8' }, grid: { color: '#27344966' } },
                    y: { ticks: { color: '#94a3b8' }, grid: { color: '#27344966' } }
                }
            }
        });
    }

    function effectiveDateRange(rows, desde, hasta) {
        const dates = rows.map(row => normalizeFechaToISO(row.Fecha)).filter(Boolean).sort();
        return {
            desde: desde || dates[0],
            hasta: hasta || dates[dates.length - 1]
        };
    }

    function computeKpisData(rows, desde, hasta, cambios) {
        const planMap = {};
        rows.forEach(row => {
            const key = `${row.OT}|${row.PosicionOT}|${resourceValue(row)}`;
            if (!(key in planMap)) planMap[key] = +row["Hora Plan"] || 0;
        });

        const sumPlan = Object.values(planMap).reduce((total, value) => total + value, 0);
        const sumCant = aggregateDailyQuantity(rows, () => 'total', false).total || 0;
        const range = effectiveDateRange(rows, desde, hasta);
        const diasVistos = new Set(enumerarDias(range.desde, range.hasta));

        rows.forEach(row => {
            const fecha = normalizeFechaToISO(row.Fecha);
            if (fecha) diasVistos.add(fecha);
        });

        const turnosInfo = computeTurnos(rows, incluirManuales());
        const horas = desglosarDias(diasVistos, turnosInfo);
        const numMaquinas = turnosInfo.maquinas.size;
        const capacidadTotal = numMaquinas * diasVistos.size * 24;
        const asCapacityPercentage = value => capacidadTotal ? value / capacidadTotal * 100 : null;

        let filasSinParo = 0;
        let filasConTurno = 0;
        turnosInfo.turnos.forEach(t => {
            filasSinParo += t.filasSinParo;
            filasConTurno += t.filas;
        });

        return {
            sumReal: horas.real,
            sumRealReportado: horas.realReportado,
            sumPlan,
            sumCant,
            sumParo: horas.paro,
            sumSinReportar: horas.sinReportar,
            sumDisponible: horas.disponible,
            sumExceso: horas.exceso,
            turnosError: horas.turnosError,
            turnosConReporte: horas.turnosConReporte,
            capacidadTotal,
            pctUtil: asCapacityPercentage(horas.real),
            pctPlanCap: asCapacityPercentage(sumPlan),
            pctParoCap: asCapacityPercentage(horas.paro),
            pctSinRepCap: asCapacityPercentage(horas.sinReportar),
            pctDispCap: asCapacityPercentage(horas.disponible),
            numMaquinas,
            diasVistos,
            filasSinParo,
            filasConTurno,
            oee: computeOee(turnosInfo, diasVistos),
            turnosInfo,
            cambiosTotal: cambios ? cambios.total : 0,
            cambiosRecursos: cambios ? cambios.recursosConCambio.size : 0
        };
    }

    let turnosErrorKeys = new Set(); // fecha|turno|máquina con más de 12 h

    function renderKpis(rows, cambios) {
        const fromEl = $('from');
        const toEl = $('to');
        const kpis = computeKpisData(
            rows,
            fromEl && fromEl.value,
            toEl && toEl.value,
            cambios);
        const oee = kpis.oee;

        $('kpiOee').textContent = oee.oee === null ? '—' : fmtPct(oee.oee * 100);
        $('kpiOeeSub').textContent = oee.oee === null
            ? 'sin turnos con estándar'
            : `Disp. ${fmtPct(oee.disponibilidad * 100)} × Rend. ${fmtPct(oee.rendimiento * 100)} × Cal. 100% (sin scrap)`
                + (oee.excluidos ? ` · excluye ${oee.excluidos} turno(s) con error` : '')
                + (oee.sospechosos ? ` · ${oee.sospechosos} turno(s) con estándar sospechoso` : '');
        $('kpiReal').textContent = fmtPct(kpis.pctUtil);
        $('kpiRealSub').textContent = `${fmt(kpis.sumReal)} h · ${fmt(kpis.turnosConReporte)} turnos con reporte`
            + (kpis.sumRealReportado - kpis.sumReal > TOLERANCIA_HORAS
                ? ` · ${fmt(kpis.sumRealReportado)} h reportadas`
                : '');
        $('kpiParo').textContent = fmtPct(kpis.pctParoCap);
        $('kpiParoSub').textContent = `${fmt(kpis.sumParo)} h · ${fmt(kpis.filasSinParo)} de `
            + `${fmt(kpis.filasConTurno)} registros sin tiempo de paro`;
        $('kpiSinReportar').textContent = fmtPct(kpis.pctSinRepCap);
        $('kpiSinReportarSub').textContent = `${fmt(kpis.sumSinReportar)} h · 12 h − reales − paro`;
        $('kpiDisponible').textContent = fmtPct(kpis.pctDispCap);
        $('kpiDisponibleSub').textContent = `${fmt(kpis.sumDisponible)} h sin ningún reporte · `
            + `${kpis.numMaquinas} máquinas × ${kpis.diasVistos.size} días × 24 h = ${fmt(kpis.capacidadTotal)} h`;
        $('kpiError').textContent = fmt(kpis.turnosError);
        $('kpiError').className = 'value ' + (kpis.turnosError ? 'kpi-error' : 'eff-good');
        $('kpiErrorSub').textContent = kpis.turnosError
            ? `turno(s) con más de 12 h · ${fmt(kpis.sumExceso)} h de exceso`
            : 'ningún turno pasa de 12 h';
        $('kpiPlan').textContent = fmtPct(kpis.pctPlanCap);
        $('kpiPlanSub').textContent = `${fmt(kpis.sumPlan)} h`
            + (kpis.sumPlan ? ` · Δ ${fmt(kpis.sumReal - kpis.sumPlan)} h vs real` : '');
        $('kpiEM').textContent = fmt(kpis.sumCant);
        $('kpiCambios').textContent = fmt(kpis.cambiosTotal);
        $('kpiCambiosSub').textContent = `en ${kpis.cambiosRecursos} recurso(s) · estimado, sin duración`;

        turnosErrorKeys = new Set();
        kpis.turnosInfo.turnos.forEach((t, key) => { if (t.error) turnosErrorKeys.add(key); });
        renderErrores(kpis.turnosInfo);
    }

    function appendMessageRow(tbody, colSpan, message) {
        const tr = document.createElement('tr');
        const td = document.createElement('td');
        td.colSpan = colSpan;
        td.style.textAlign = 'center';
        td.style.color = '#94a3b8';
        td.textContent = message;
        tr.appendChild(td);
        tbody.appendChild(tr);
    }

    function appendTag(cell, text, className) {
        const tag = document.createElement('span');
        tag.className = className;
        tag.textContent = text;
        cell.appendChild(document.createTextNode(' '));
        cell.appendChild(tag);
    }

    // Turnos en los que una máquina suma más de 12 h (reales + paro).
    function renderErrores(turnosInfo) {
        const maxRows = 200;
        const tbody = $('tablaErrores').querySelector('tbody');
        const count = $('erroresCount');
        const errores = [...turnosInfo.turnos.values()]
            .filter(t => t.error)
            .sort((a, b) => b.exceso - a.exceso);
        const exceso = errores.reduce((total, t) => total + t.exceso, 0);

        count.textContent = errores.length
            ? `${errores.length} turno(s) · ${fmt(exceso)} h de exceso`
            : 'sin errores';
        count.className = 'collapse-count' + (errores.length ? ' has-errors' : '');

        clearChildren(tbody);
        if (!errores.length) {
            appendMessageRow(tbody, 7, 'Ningún turno pasa de 12 h con los filtros actuales.');
            return;
        }

        errores.slice(0, maxRows).forEach(t => {
            const tr = document.createElement('tr');
            appendTextCell(tr, t.fecha);
            appendTextCell(tr, t.turno);
            const maquina = appendTextCell(tr, t.nombre);
            if (t.paralelo) appendTag(maquina, 'paralelo', 'tag');
            appendTextCell(tr, fmt(t.real), 'num');
            appendTextCell(tr, fmt(t.paro), 'num');
            appendTextCell(tr, fmt(t.exceso), 'num kpi-error');
            appendTextCell(tr, [...t.ots].join(', '));
            tbody.appendChild(tr);
        });
        if (errores.length > maxRows) {
            appendMessageRow(tbody, 7, `Mostrando ${maxRows} de ${errores.length}`);
        }
    }

    function computeTrendSeries(rows, desde, hasta, bucket, cambios) {
        const range = effectiveDateRange(rows, desde, hasta);
        const planPorDia = apportionPlanPorDia(rows);
        const cambiosPorDia = {};

        Object.entries((cambios && cambios.porDiaRecurso) || {}).forEach(([key, count]) => {
            const fecha = key.split('|')[0];
            cambiosPorDia[fecha] = (cambiosPorDia[fecha] || 0) + count;
        });

        const turnosInfo = computeTurnos(rows, incluirManuales());
        const todosLosDias = new Set(enumerarDias(range.desde, range.hasta));
        rows.forEach(row => {
            const fecha = normalizeFechaToISO(row.Fecha);
            if (fecha) todosLosDias.add(fecha);
        });

        const agg = {};
        [...todosLosDias].sort().forEach(fecha => {
            const key = bucketKey(fecha, bucket);
            if (!agg[key]) {
                agg[key] = {
                    real: 0, plan: 0, paro: 0, sinReportar: 0, disponible: 0,
                    exceso: 0, turnosError: 0, capacidad: 0, cambios: 0, fechas: new Set()
                };
            }

            const detail = desglosarDias([fecha], turnosInfo);
            ['real', 'paro', 'sinReportar', 'disponible', 'exceso', 'turnosError']
                .forEach(field => { agg[key][field] += detail[field]; });
            agg[key].plan += planPorDia[fecha] || 0;
            agg[key].capacidad += turnosInfo.maquinas.size * 24;
            agg[key].cambios += cambiosPorDia[fecha] || 0;
            agg[key].fechas.add(fecha);
        });

        const keys = Object.keys(agg).sort();
        const hours = field => keys.map(key => agg[key][field]);
        const pct = field => keys.map(key =>
            agg[key].capacidad > 0 ? agg[key][field] / agg[key].capacidad * 100 : 0);

        return {
            keys,
            labels: keys.map(key => bucketLabel(key, bucket)),
            real: hours('real'),
            plan: hours('plan'),
            paro: hours('paro'),
            sinReportar: hours('sinReportar'),
            disponible: hours('disponible'),
            exceso: hours('exceso'),
            capacidad: hours('capacidad'),
            realPct: pct('real'),
            planPct: pct('plan'),
            paroPct: pct('paro'),
            sinReportarPct: pct('sinReportar'),
            disponiblePct: pct('disponible'),
            excesoPct: pct('exceso'),
            oeePct: keys.map(key => {
                const oee = computeOee(turnosInfo, agg[key].fechas).oee;
                return oee === null ? null : oee * 100;
            }),
            agg,
            bucket
        };
    }

    let paroPattern = null;

    // Franjas amarillo / negro para que el paro se distinga de inmediato.
    function patronParo() {
        if (paroPattern) return paroPattern;
        const size = 14;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const context = canvas.getContext('2d');
        context.fillStyle = COLORES.paroA;
        context.fillRect(0, 0, size, size);
        context.strokeStyle = COLORES.paroB;
        context.lineWidth = size / 2.8;
        context.lineCap = 'square';
        for (let x = -size; x <= size * 2; x += size) {
            context.beginPath();
            context.moveTo(x, size);
            context.lineTo(x + size, 0);
            context.stroke();
        }
        paroPattern = context.createPattern(canvas, 'repeat');
        return paroPattern;
    }

    function buildTrendChart(canvasId, chartsKey, series) {
        const bar = (label, data, rawHours, backgroundColor, extra) => ({
            type: 'bar', label, data, rawHours, backgroundColor, stack: 'pct', order: 2, ...extra
        });

        charts[chartsKey]?.destroy();
        charts[chartsKey] = new Chart($(canvasId), {
            data: {
                labels: series.labels,
                datasets: [
                    bar('Reales', series.realPct, series.real, COLORES.real),
                    bar('Paro reportado', series.paroPct, series.paro, patronParo(),
                        { borderColor: COLORES.paroA, borderWidth: 1 }),
                    bar('Sin reportar', series.sinReportarPct, series.sinReportar, COLORES.sinReportar),
                    bar('Disponible (sin programar)', series.disponiblePct, series.disponible,
                        COLORES.disponible),
                    bar('Error digitación (> 12 h)', series.excesoPct, series.exceso, COLORES.error,
                        { borderColor: '#fca5a5', borderWidth: 1 }),
                    {
                        type: 'line', label: 'OEE preliminar', data: series.oeePct,
                        borderColor: COLORES.oee, backgroundColor: COLORES.oee + '33', borderWidth: 2,
                        tension: .3, pointRadius: 3, spanGaps: true, order: 0
                    },
                    {
                        type: 'line', label: 'Planificadas (prorrateada)', data: series.planPct,
                        borderColor: COLORES.plan, backgroundColor: COLORES.plan + '33', borderWidth: 3,
                        tension: .3, borderDash: [5, 5], pointRadius: 4, rawHours: series.plan,
                        order: 0, hidden: true
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { labels: { color: '#e2e8f0' } },
                    tooltip: {
                        callbacks: {
                            label: context => {
                                const rawHours = context.dataset.rawHours;
                                const hours = rawHours ? rawHours[context.dataIndex] : null;
                                return `${context.dataset.label}: ${fmtPct(context.parsed.y)}`
                                    + (hours !== null ? ` (${fmt(hours)} h)` : '');
                            },
                            afterBody: items => {
                                if (!items.length) return [];
                                const detail = series.agg[series.keys[items[0].dataIndex]];
                                const lines = [
                                    `Capacidad: ${fmt(detail.capacidad)} h`,
                                    `Cambios de molde: ${fmt(detail.cambios)}`
                                ];
                                if (detail.turnosError) {
                                    lines.push(`⚠ ${detail.turnosError} turno(s) con más de 12 h`);
                                }
                                return lines;
                            }
                        }
                    }
                },
                scales: {
                    x: {
                        stacked: true,
                        ticks: {
                            color: '#94a3b8', maxRotation: 35, minRotation: 35,
                            autoSkip: true, maxTicksLimit: series.bucket === 'day' ? 20 : undefined
                        },
                        grid: { color: '#27344966' }
                    },
                    // Sin tope fijo: el error de digitación se dibuja sobre el 100%.
                    y: {
                        stacked: true, min: 0, suggestedMax: 100,
                        ticks: { color: '#94a3b8', callback: value => value + '%' },
                        grid: {
                            color: context => context.tick && context.tick.value === 100
                                ? '#e2e8f0'
                                : '#27344966'
                        }
                    }
                }
            }
        });
    }

    function drawTrend(rows, cambios) {
        const fromEl = $('from');
        const toEl = $('to');
        const series = computeTrendSeries(
            rows,
            fromEl && fromEl.value,
            toEl && toEl.value,
            $('bucket').value,
            cambios);
        buildTrendChart('chartTrend', 'trend', series);
    }

    // Cantidad producida a lo largo del tiempo — mismo eje X/bucket que
    // Tendencia, pero en unidades producidas en vez de horas. Usa la cantidad
    // diaria y elimina las repeticiones causadas por los múltiples recursos de
    // una misma OT/posición para reconciliar con el KPI y los demás desgloses.
    function drawQtyTrend(rows) {
        const bucket = $('bucket').value;
        const porDia = aggregateDailyQuantity(
            rows,
            r => normalizeFechaToISO(r.Fecha),
            false);

        const fromEl = $('from');
        const toEl = $('to');
        let desde = fromEl && fromEl.value;
        let hasta = toEl && toEl.value;
        if (!desde || !hasta) {
            const fechas = Object.keys(porDia).sort();
            desde = fechas[0];
            hasta = fechas[fechas.length - 1];
        }
        enumerarDias(desde, hasta).forEach(fecha => {
            if (!(fecha in porDia)) porDia[fecha] = 0;
        });

        const agg = {};
        Object.keys(porDia).sort().forEach(fecha => {
            const key = bucketKey(fecha, bucket);
            agg[key] = (agg[key] || 0) + porDia[fecha];
        });

        const keys = Object.keys(agg).sort();
        const labels = keys.map(k => bucketLabel(k, bucket));
        const qty = keys.map(k => agg[k]);

        charts.qty?.destroy();
        charts.qty = new Chart($('chartQty'), {
            type: 'bar',
            data: { labels, datasets: [{ label: 'Cantidad producida', data: qty, backgroundColor: COLORES.cantidad, borderColor: COLORES.cantidadBorde, borderWidth: 1 }] },
            options: {
                responsive: true, maintainAspectRatio: false,
                plugins: { legend: { display: false } },
                scales: {
                    x: {
                        ticks: {
                            color: '#94a3b8', maxRotation: 35, minRotation: 35,
                            autoSkip: true,
                            maxTicksLimit: bucket === 'day' ? 20 : undefined
                        },
                        grid: { color: '#27344966' }
                    },
                    y: { beginAtZero: true, ticks: { color: '#94a3b8' }, grid: { color: '#27344966' } }
                }
            }
        });
    }

    // Acorta solo el texto del eje; el tooltip conserva la etiqueta completa.
    const LABEL_TICKS = {
        color: '#94a3b8',
        callback: function (value) {
            const label = this.getLabelForValue(value);
            return label.length > 40 ? label.slice(0, 37) + '…' : label;
        }
    };

    function drawByResource(rows, cambios) {
        const pairs = Object.entries(computeHorasPorMaquina(rows))
            .sort((a, b) => b[1] - a[1])
            .slice(0, 15);

        charts.rec?.destroy();
        charts.rec = new Chart($('chartRec'), {
            type: 'bar',
            data: { labels: pairs.map(p => p[0]), datasets: [{ label: 'Horas reales', data: pairs.map(p => p[1]), backgroundColor: COLORES.real }] },
            options: {
                responsive: true, maintainAspectRatio: false, indexAxis: 'y',
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        callbacks: {
                            afterLabel: ctx => `Cambios de molde: ${fmt(cambios.porRecursoCount[ctx.label] || 0)}`
                        }
                    }
                },
                scales: {
                    x: { beginAtZero: true, ticks: { color: '#94a3b8' }, grid: { color: '#27344966' } },
                    y: { ticks: LABEL_TICKS, grid: { color: '#27344966' } }
                }
            }
        });
    }

    function drawByResourceQty(rows, cambios) {
        const agg = aggregateShiftQuantity(rows);
        const pairs = Object.entries(agg).sort((a, b) => b[1] - a[1]).slice(0, 15);

        charts.recQty?.destroy();
        charts.recQty = new Chart($('chartRecQty'), {
            type: 'bar',
            data: { labels: pairs.map(p => p[0]), datasets: [{ label: 'Cantidad real', data: pairs.map(p => p[1]), backgroundColor: COLORES.cantidad, borderColor: COLORES.cantidadBorde, borderWidth: 1 }] },
            options: {
                responsive: true, maintainAspectRatio: false, indexAxis: 'y',
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        callbacks: {
                            afterLabel: ctx => `Cambios de molde: ${fmt(cambios.porRecursoCount[ctx.label] || 0)}`
                        }
                    }
                },
                scales: {
                    x: { beginAtZero: true, ticks: { color: '#94a3b8' }, grid: { color: '#27344966' } },
                    y: { ticks: LABEL_TICKS, grid: { color: '#27344966' } }
                }
            }
        });
    }

    function drawByItem(rows) {
        const quantities = aggregateDailyQuantity(
            rows,
            r => r.ItemID || 'Sin código',
            false);
        const descriptions = {};
        rows.forEach(r => {
            const key = r.ItemID || 'Sin código';
            if (!(key in descriptions)) descriptions[key] = r.DescripcionItem || '';
        });
        const pairs = Object.entries(quantities)
            .map(([key, qty]) => [key, { qty, desc: descriptions[key] || '' }])
            .sort((a, b) => b[1].qty - a[1].qty)
            .slice(0, 15);
        // Full label kept intact — it's what Chart.js's default tooltip title
        // shows on hover. Only the Y-axis TICK TEXT is shortened, via the
        // callback below, so a long item description no longer gets cut to the
        // same 40 characters in both places (previously the label itself was
        // truncated, so even the tooltip only ever had the short version).
        const labels = pairs.map(([k, v]) => (v.desc ? `${k} — ${v.desc}` : k));

        charts.item?.destroy();
        charts.item = new Chart($('chartItem'), {
            type: 'bar',
            data: { labels, datasets: [{ label: 'Cantidad hecha', data: pairs.map(([, v]) => v.qty), backgroundColor: COLORES.cantidad, borderColor: COLORES.cantidadBorde, borderWidth: 1 }] },
            options: {
                responsive: true, maintainAspectRatio: false, indexAxis: 'y',
                plugins: { legend: { display: false } },
                scales: {
                    x: { beginAtZero: true, ticks: { color: '#94a3b8' }, grid: { color: '#27344966' } },
                    y: {
                        ticks: LABEL_TICKS,
                        grid: { color: '#27344966' }
                    }
                }
            }
        });
    }

    function drawUtil(rows) {
        const pairs = computeUtilizacion(rows);
        pairs.sort((a, b) => b[1] - a[1]);
        const top = pairs.slice(0, 15);

        charts.util?.destroy();
        charts.util = new Chart($('chartUtil'), {
            type: 'bar',
            data: {
                labels: top.map(p => p[0]),
                datasets: [{
                    label: '% Utilización', data: top.map(p => p[1]),
                    backgroundColor: top.map(p => p[1] >= 70 ? '#10b981' : p[1] >= 40 ? '#f59e0b' : '#ef4444')
                }]
            },
            options: {
                responsive: true, maintainAspectRatio: false, indexAxis: 'y',
                plugins: { legend: { display: false } },
                scales: {
                    x: { min: 0, max: 100, ticks: { color: '#94a3b8', callback: v => v + '%' }, grid: { color: '#27344966' } },
                    y: { ticks: LABEL_TICKS, grid: { color: '#27344966' } }
                }
            }
        });
    }

    function drawByFamily(rows) {
        const agg = aggregateDailyQuantity(
            rows,
            r => r.FamilyName || 'Sin familia',
            false);
        const pairs = Object.entries(agg).sort((a, b) => b[1] - a[1]).slice(0, 15);

        charts.fam?.destroy();
        charts.fam = new Chart($('chartFamilia'), {
            type: 'bar',
            data: { labels: pairs.map(p => p[0]), datasets: [{ label: 'Cantidad hecha', data: pairs.map(p => p[1]), backgroundColor: COLORES.cantidad, borderColor: COLORES.cantidadBorde, borderWidth: 1 }] },
            options: {
                responsive: true, maintainAspectRatio: false, indexAxis: 'y',
                plugins: { legend: { display: false } },
                scales: {
                    x: { beginAtZero: true, ticks: { color: '#94a3b8' }, grid: { color: '#27344966' } },
                    y: { ticks: { color: '#94a3b8' }, grid: { color: '#27344966' } }
                }
            }
        });
    }

    function drawByTipo(rows) {
        const agg = aggregateDailyQuantity(
            rows,
            r => r.TipoItem || 'Otro',
            false);
        const labels = Object.keys(agg);
        const data = labels.map(k => agg[k]);

        charts.tipo?.destroy();
        charts.tipo = new Chart($('chartTipo'), {
            type: 'doughnut',
            data: {
                labels,
                datasets: [{ data, backgroundColor: ['#60a5fa', '#1e40af', '#94a3b8', '#a78bfa', '#22d3ee', '#64748b'] }]
            },
            options: {
                responsive: true, maintainAspectRatio: false,
                plugins: { legend: { position: 'bottom', labels: { color: '#e2e8f0' } } }
            }
        });
    }

    // Horas de paro reportadas; si no hay número, lo que se capturó (ej. "!").
    function paroTexto(row) {
        const horas = +row["Horas Paro Reportadas"];
        return horas > 0 ? `${fmt(horas)} h` : row["Tiempo de Paro"];
    }

    function fillTable(rows) {
        const tb = $('tabla').querySelector('tbody');
        clearChildren(tb);

        rows.slice(0, 500).forEach(r => {
            const efDia = +r["Eficiencia Dia"];
            const efRango = r["Eficiencia Rango"];
            const cls = effClass(efDia);
            const estadoCls = (r.EstadoOT || '').toLowerCase() === 'cerrada' ? 'estado-cerrada' : 'estado-abierta';

            const tr = document.createElement('tr');
            appendTextCell(tr, String(r.Fecha || '').slice(0, 10));
            appendTextCell(tr, r.OT);
            appendTextCell(tr, r.PosicionOT);
            appendTextCell(tr, r.ItemID);
            appendTextCell(tr, r.DescripcionItem);
            appendTextCell(tr, r.UnidadMedida);
            appendTextCell(tr, r.FamilyName);
            appendTextCell(tr, r.TipoItem);
            appendTextCell(tr, r.DescripcionRecurso);
            const turnoCell = appendTextCell(tr, normalizeTurno(r.Turno) || r.Turno);
            appendTextCell(tr, r.Supervisor);
            appendTextCell(tr, r["Motivo de Paro"]);
            appendTextCell(tr, paroTexto(r));
            appendTextCell(tr, r.EstadoOT, estadoCls);
            appendTextCell(tr, fmt(r["Cantidad Planeada"]), 'num');
            appendTextCell(tr, fmt(r["Cantidad Hecha"]), 'num');
            appendTextCell(tr, fmt(r["Cantidad Real Turno"]), 'num');
            appendTextCell(tr, fmt(r["Hora Plan"]), 'num');
            appendTextCell(tr, fmt(r["Pieza*turnoPlan"]), 'num');
            appendTextCell(tr, fmt(r["Hora Real Día"]), 'num');
            appendTextCell(tr, fmt(r["Pieza*turnoReal"]), 'num');
            appendTextCell(tr, isNaN(efDia) ? '' : fmt(efDia) + '%', `num ${cls}`.trim());
            appendTextCell(tr, fmt(r["Hora Real Rango"]), 'num');
            appendTextCell(tr, efRango != null ? fmt(efRango) + '%' : '', 'num');
            appendTextCell(tr, fmt(r["Hora Real OT"]), 'num');
            if (turnosErrorKeys.has(claveTurno(r))) {
                tr.className = 'row-error';
                tr.title = 'Esta máquina suma más de 12 h (reales + paro) en este turno: error de digitación';
                appendTag(turnoCell, '>12 h', 'tag tag-error');
            }
            tb.appendChild(tr);
        });

        if (rows.length > 500) {
            appendMessageRow(tb, 25, `Mostrando 500 de ${rows.length} filas`);
        }
    }

    // ---- tabla: orden por columna, al hacer clic en el encabezado ----
    let tableSort = { key: null, dir: 1 };
    let lastTableRows = [];

    function sortTableRows(rows) {
        if (!tableSort.key) return rows;
        const key = tableSort.key, dir = tableSort.dir;
        return [...rows].sort((a, b) => {
            const av = a[key], bv = b[key];
            const an = Number(av), bn = Number(bv);
            const bothNumeric = av !== null && av !== undefined && av !== '' &&
                bv !== null && bv !== undefined && bv !== '' && !isNaN(an) && !isNaN(bn);
            if (bothNumeric) return (an - bn) * dir;
            const as = (av ?? '').toString().toLowerCase();
            const bs = (bv ?? '').toString().toLowerCase();
            if (as < bs) return -1 * dir;
            if (as > bs) return 1 * dir;
            return 0;
        });
    }

    function updateSortIndicators() {
        const table = $('tabla');
        if (!table) return;
        table.querySelectorAll('thead th').forEach(th => {
            th.classList.remove('sorted-asc', 'sorted-desc');
            if (th.dataset.key && th.dataset.key === tableSort.key) {
                th.classList.add(tableSort.dir === 1 ? 'sorted-asc' : 'sorted-desc');
            }
        });
    }

    function renderTable(rows) {
        lastTableRows = rows;
        fillTable(sortTableRows(rows));
        updateSortIndicators();
    }

    function wireTableSort() {
        const table = $('tabla');
        if (!table) return;
        table.querySelectorAll('thead th').forEach(th => {
            if (!th.dataset.key) return;
            th.classList.add('sortable');
            th.addEventListener('click', () => {
                if (tableSort.key === th.dataset.key) tableSort.dir = -tableSort.dir;
                else { tableSort.key = th.dataset.key; tableSort.dir = 1; }
                renderTable(lastTableRows);
            });
        });
    }

    // ---- comparación por rango u OT + posición ----
    let otPosLabelMap = new Map();

    function compareFilteredBase() {
        const selected = id => msel[id] ? msel[id].getSelected() : new Set();
        const items = selected('mselItemCmp');
        const resources = selected('mselRecursoCmp');
        const families = selected('mselFamiliaCmp');
        const types = selected('mselTipoCmp');
        const plants = selected('mselPlantaCmp');

        return raw.filter(row => {
            if (items.size && !items.has(row.ItemID)) return false;
            if (resources.size && !resources.has(machineValue(row))) return false;
            if (families.size && !families.has(row.FamilyName)) return false;
            if (types.size && !types.has(row.TipoItem)) return false;
            if (plants.size && !plants.has(plantaFromRecurso(row))) return false;
            return true;
        });
    }

    function populateCompareFilterOptions() {
        if (!msel.mselItemCmp) return;

        const items = new Map();
        const resources = new Map();
        const families = new Set();
        const types = new Set();
        const plants = new Set();

        raw.forEach(row => {
            if (row.ItemID) {
                items.set(row.ItemID, row.DescripcionItem
                    ? `${row.ItemID} — ${row.DescripcionItem}`
                    : row.ItemID);
            }
            const resource = machineValue(row);
            if (resource !== '—') resources.set(resource, machineLabel(row));
            if (row.FamilyName) families.add(row.FamilyName);
            if (row.TipoItem) types.add(row.TipoItem);
            const plant = plantaFromRecurso(row);
            if (plant) plants.add(plant);
        });

        msel.mselItemCmp.setOptions([...items.entries()]
            .sort((a, b) => a[0].localeCompare(b[0]))
            .map(([value, label]) => ({ value, label })));
        msel.mselRecursoCmp.setOptions([...resources.entries()]
            .sort((a, b) => a[1].localeCompare(b[1]))
            .map(([value, label]) => ({ value, label })));
        msel.mselFamiliaCmp.setOptions([...families].sort());
        msel.mselTipoCmp.setOptions([...types].sort());
        msel.mselPlantaCmp.setOptions([...plants].sort());
        populateOtPosDatalist();
    }

    function clearChildren(element) {
        while (element && element.firstChild) element.removeChild(element.firstChild);
    }

    function populateOtPosDatalist() {
        const datalist = $('dlOtPos');
        if (!datalist) return;

        const values = new Map();
        compareFilteredBase().forEach(row => {
            if (row.OT === null || row.OT === undefined ||
                row.PosicionOT === null || row.PosicionOT === undefined) return;

            const key = `${row.OT}|${row.PosicionOT}`;
            if (values.has(key)) return;
            const item = row.ItemID ? ` — ${row.ItemID}` : '';
            const description = row.DescripcionItem ? ` — ${row.DescripcionItem}` : '';
            values.set(key, `OT ${row.OT} | Pos ${row.PosicionOT}${item}${description}`);
        });

        clearChildren(datalist);
        const entries = [...values.entries()].sort((a, b) => a[1].localeCompare(b[1], 'es'));
        entries.forEach(([, label]) => {
            const option = document.createElement('option');
            option.value = label;
            datalist.appendChild(option);
        });

        otPosLabelMap = new Map(entries.map(([key, label]) => {
            const separator = key.indexOf('|');
            return [label, { ot: key.slice(0, separator), pos: key.slice(separator + 1) }];
        }));
    }

    function resolveOtPos(inputValue) {
        return otPosLabelMap.get(inputValue) || null;
    }

    function switchTab(name) {
        const selectedName = name === 'comparar' ? 'comparar' : 'dashboard';
        document.querySelectorAll('.tab-nav button[data-tab]').forEach(button => {
            const active = button.dataset.tab === selectedName;
            button.classList.toggle('active', active);
            button.setAttribute('aria-selected', String(active));
        });

        const dashboard = $('tabDashboard');
        const compare = $('tabComparar');
        if (dashboard) dashboard.hidden = selectedName !== 'dashboard';
        if (compare) compare.hidden = selectedName !== 'comparar';
        if (selectedName === 'comparar' && raw.length) populateCompareFilterOptions();

        if (typeof window !== 'undefined' && window.requestAnimationFrame) {
            window.requestAnimationFrame(() => {
                Object.values(charts).forEach(chart => { if (chart && chart.resize) chart.resize(); });
            });
        }
    }

    function fmtDelta(a, b, percentagePoints) {
        if (a === null || a === undefined || isNaN(a) ||
            b === null || b === undefined || isNaN(b)) return '—';
        const delta = Number(a) - Number(b);
        const sign = delta > 0 ? '+' : '';
        return percentagePoints ? `${sign}${delta.toFixed(1)} pp` : `${sign}${fmt(delta)}`;
    }

    function appendTextCell(row, value, className) {
        const cell = document.createElement('td');
        if (className) cell.className = className;
        cell.textContent = value === null || value === undefined ? '' : String(value);
        row.appendChild(cell);
        return cell;
    }

    function renderCompareKpiTable(kpisA, kpisB, titleA, titleB) {
        const container = $('cmpKpiGrid');
        if (!container) return;

        const oeePct = kpis => kpis.oee.oee === null ? null : kpis.oee.oee * 100;
        const oeeSub = kpis => kpis.oee.oee === null
            ? ''
            : `Disp. ${fmtPct(kpis.oee.disponibilidad * 100)} · Rend. ${fmtPct(kpis.oee.rendimiento * 100)}`;
        const hoursMetric = (label, pctField, hoursField, className) => ({
            label, className, pct: true,
            a: kpisA[pctField], b: kpisB[pctField],
            subA: `${fmt(kpisA[hoursField])} h`, subB: `${fmt(kpisB[hoursField])} h`
        });
        const metrics = [
            { label: 'OEE preliminar', a: oeePct(kpisA), b: oeePct(kpisB), pct: true, subA: oeeSub(kpisA), subB: oeeSub(kpisB) },
            hoursMetric('Horas Reales (% capacidad)', 'pctUtil', 'sumReal'),
            hoursMetric('Paro reportado (% capacidad)', 'pctParoCap', 'sumParo', 'cmp-row-paro'),
            hoursMetric('Sin reportar (% capacidad)', 'pctSinRepCap', 'sumSinReportar'),
            hoursMetric('Disponible sin programar (% capacidad)', 'pctDispCap', 'sumDisponible'),
            { label: 'Turnos con error de digitación', a: kpisA.turnosError, b: kpisB.turnosError, pct: false, subA: `${fmt(kpisA.sumExceso)} h de exceso`, subB: `${fmt(kpisB.sumExceso)} h de exceso` },
            hoursMetric('Horas Plan (% capacidad)', 'pctPlanCap', 'sumPlan'),
            { label: 'Cant. Producida', a: kpisA.sumCant, b: kpisB.sumCant, pct: false },
            { label: 'Cambios de Molde', a: kpisA.cambiosTotal, b: kpisB.cambiosTotal, pct: false, subA: `${kpisA.cambiosRecursos} recurso(s)`, subB: `${kpisB.cambiosRecursos} recurso(s)` }
        ];

        const formatValue = (value, isPercentage) =>
            value === null || value === undefined || isNaN(value)
                ? '—'
                : (isPercentage ? fmtPct(value) : fmt(value));

        clearChildren(container);
        const table = document.createElement('table');
        table.className = 'cmp-table';
        const thead = document.createElement('thead');
        const header = document.createElement('tr');
        ['Métrica', titleA, titleB, 'Δ (A − B)'].forEach(value => {
            const th = document.createElement('th');
            th.textContent = value;
            header.appendChild(th);
        });
        thead.appendChild(header);
        table.appendChild(thead);

        const tbody = document.createElement('tbody');
        metrics.forEach(metric => {
            const row = document.createElement('tr');
            if (metric.className) row.className = metric.className;
            appendTextCell(row, metric.label);

            [[metric.a, metric.subA], [metric.b, metric.subB]].forEach(([value, subtitle]) => {
                const cell = appendTextCell(row, formatValue(value, metric.pct));
                if (subtitle) {
                    const sub = document.createElement('div');
                    sub.className = 'cmp-sub';
                    sub.textContent = subtitle;
                    cell.appendChild(sub);
                }
            });
            appendTextCell(row, fmtDelta(metric.a, metric.b, metric.pct));
            tbody.appendChild(row);
        });
        table.appendChild(tbody);
        container.appendChild(table);
    }

    function filterRowsByRange(rows, desde, hasta) {
        return rows.filter(row => {
            const fecha = normalizeFechaToISO(row.Fecha);
            return fecha && fecha >= desde && fecha <= hasta;
        });
    }

    function filterRowsByOtPosition(rows, selection) {
        if (!selection) return [];
        return rows.filter(row =>
            String(row.OT) === String(selection.ot) &&
            String(row.PosicionOT) === String(selection.pos));
    }

    function validateCompareRanges(fromA, toA, fromB, toB, loadedFrom, loadedTo) {
        if (!fromA || !toA || !fromB || !toB) {
            return 'Selecciona las cuatro fechas de los rangos A y B.';
        }
        if (fromA > toA || fromB > toB) {
            return 'La fecha Desde no puede ser posterior a Hasta en ninguno de los rangos.';
        }
        if (!loadedFrom || !loadedTo) {
            return 'No se pudo determinar el rango principal de datos cargados.';
        }
        if (fromA < loadedFrom || toA > loadedTo || fromB < loadedFrom || toB > loadedTo) {
            return `Los rangos A y B deben estar dentro de los datos cargados (${loadedFrom} a ${loadedTo}).`;
        }
        return '';
    }

    function showCompareMessage(message) {
        const result = $('cmpResult');
        const note = $('cmpEmptyNote');
        if (result) result.hidden = false;
        if (note) {
            note.hidden = false;
            note.textContent = message;
        }
    }

    function renderCompare(rowsA, rowsB, fromA, toA, fromB, toB, titleA, titleB) {
        $('cmpResult').hidden = false;
        const note = $('cmpEmptyNote');
        const hasEmptySide = rowsA.length === 0 || rowsB.length === 0;
        note.hidden = !hasEmptySide;
        note.textContent = hasEmptySide
            ? 'Uno de los dos lados no tiene filas con los filtros y la selección actuales.'
            : '';

        const cambiosA = computeCambiosDeMolde(rowsA);
        const cambiosB = computeCambiosDeMolde(rowsB);
        const kpisA = computeKpisData(rowsA, fromA, toA, cambiosA);
        const kpisB = computeKpisData(rowsB, fromB, toB, cambiosB);
        renderCompareKpiTable(kpisA, kpisB, titleA, titleB);

        $('cmpTitleA').textContent = `Tendencia — ${titleA}`;
        $('cmpTitleB').textContent = `Tendencia — ${titleB}`;
        const bucket = $('bucketCmp').value;
        buildTrendChart('chartTrendA', 'trendA',
            computeTrendSeries(rowsA, fromA, toA, bucket, cambiosA));
        buildTrendChart('chartTrendB', 'trendB',
            computeTrendSeries(rowsB, fromB, toB, bucket, cambiosB));
    }

    function runCompareRange() {
        const fromA = $('fromA').value;
        const toA = $('toA').value;
        const fromB = $('fromB').value;
        const toB = $('toB').value;
        const error = validateCompareRanges(
            fromA, toA, fromB, toB, $('from').value, $('to').value);
        if (error) {
            showCompareMessage(error);
            return;
        }

        const base = compareFilteredBase();
        renderCompare(
            filterRowsByRange(base, fromA, toA),
            filterRowsByRange(base, fromB, toB),
            fromA, toA, fromB, toB,
            `Rango A (${fromA} a ${toA})`,
            `Rango B (${fromB} a ${toB})`);
    }

    function runCompareOtPosition() {
        const selectionA = resolveOtPos($('otposA').value.trim());
        const selectionB = resolveOtPos($('otposB').value.trim());
        if (!selectionA || !selectionB) {
            showCompareMessage('Selecciona una OT + Posición válida de la lista sugerida para A y B.');
            return;
        }

        const base = compareFilteredBase();
        renderCompare(
            filterRowsByOtPosition(base, selectionA),
            filterRowsByOtPosition(base, selectionB),
            null, null, null, null,
            `OT ${selectionA.ot} / Pos ${selectionA.pos}`,
            `OT ${selectionB.ot} / Pos ${selectionB.pos}`);
    }

    function wireCompareControls() {
        if (!$('tabComparar')) return;

        document.querySelectorAll('.tab-nav button[data-tab]').forEach(button => {
            button.addEventListener('click', () => switchTab(button.dataset.tab));
        });
        ['mselItemCmp', 'mselRecursoCmp', 'mselFamiliaCmp', 'mselTipoCmp', 'mselPlantaCmp']
            .forEach(id => {
                msel[id] = createMultiSelect(id, populateOtPosDatalist);
            });
        document.querySelectorAll('[data-cmpmode]').forEach(button => {
            button.addEventListener('click', () => {
                document.querySelectorAll('[data-cmpmode]').forEach(item => {
                    const active = item === button;
                    item.classList.toggle('active', active);
                    item.setAttribute('aria-pressed', String(active));
                });
                const mode = button.dataset.cmpmode;
                $('cmpModeRango').hidden = mode !== 'rango';
                $('cmpModeOT').hidden = mode !== 'ot';
            });
        });
        $('btnComparar').addEventListener('click', runCompareRange);
        $('btnCompararOT').addEventListener('click', runCompareOtPosition);
    }

    // ---- aviso de recursos renombrados 2026-05-01 (ver dashboard_v2.sql) ----
    function checkResourceRelabelBanner(fromStr, toStr) {
        const cutoff = new Date('2026-05-01');
        const from = new Date(fromStr);
        const to = new Date(toStr);
        const banner = $('bannerRecurso');
        if (!banner) return;
        if (!isNaN(from) && !isNaN(to) && from < cutoff && to >= cutoff) {
            banner.classList.add('show');
        } else {
            banner.classList.remove('show');
        }
    }

    function spreadsheetText(value) {
        if (value === null || value === undefined) return '';
        const text = String(value);
        return /^[=+\-@]/.test(text) ? `'${text}` : text;
    }

    function buildExportRows(rows) {
        return rows.map(row => ({
            'Fecha': normalizeFechaToISO(row.Fecha) || '',
            'OT': row.OT ?? '',
            'Pos': row.PosicionOT ?? '',
            'Item': spreadsheetText(row.ItemID),
            'Descripción Item': spreadsheetText(row.DescripcionItem),
            'UoM': spreadsheetText(row.UnidadMedida),
            'Familia': spreadsheetText(row.FamilyName),
            'Categoría': spreadsheetText(row.TipoItem),
            'Máquina': spreadsheetText(row.DescripcionRecurso),
            'Turno': spreadsheetText(normalizeTurno(row.Turno) || row.Turno),
            'Supervisor': spreadsheetText(row.Supervisor),
            'Motivo Paro': spreadsheetText(row["Motivo de Paro"]),
            'Tiempo Paro': spreadsheetText(row["Tiempo de Paro"]),
            'Paro (h)': row["Horas Paro Reportadas"] === null ||
                row["Horas Paro Reportadas"] === undefined
                ? ''
                : Number(row["Horas Paro Reportadas"]),
            'Estado OT': spreadsheetText(row.EstadoOT),
            'Cant.Plan': Number(row["Cantidad Planeada"]) || 0,
            'Cant.Hecha': Number(row["Cantidad Hecha"]) || 0,
            'Cant.Real Turno': row["Cantidad Real Turno"] === null ||
                row["Cantidad Real Turno"] === undefined ||
                row["Cantidad Real Turno"] === ''
                ? ''
                : Number(row["Cantidad Real Turno"]),
            'H.Plan': Number(row["Hora Plan"]) || 0,
            'P/Hr Plan': Number(row["Pieza*turnoPlan"]) || 0,
            'H.Real Día': Number(row["Hora Real Día"]) || 0,
            'P/Hr Real': Number(row["Pieza*turnoReal"]) || 0,
            'Efic.Día (%)': Number.isFinite(Number(row["Eficiencia Dia"]))
                ? Number(row["Eficiencia Dia"])
                : '',
            'H.Real Rango': Number(row["Hora Real Rango"]) || 0,
            'Efic.Rango (%)': row["Eficiencia Rango"] !== null &&
                row["Eficiencia Rango"] !== undefined && row["Eficiencia Rango"] !== ''
                ? Number(row["Eficiencia Rango"])
                : '',
            'H.Real OT': Number(row["Hora Real OT"]) || 0
        }));
    }

    function exportTableToExcel() {
        if (typeof XLSX === 'undefined') {
            alert('La librería de exportación a Excel no cargó. Revisa la conexión e intenta nuevamente.');
            return;
        }

        const data = buildExportRows(sortTableRows(lastTableRows));
        if (!data.length) {
            alert('No hay filas para exportar con los filtros actuales.');
            return;
        }

        const worksheet = XLSX.utils.json_to_sheet(data);
        worksheet['!cols'] = Object.keys(data[0]).map(header => ({
            wch: Math.max(10, Math.min(40, header.length + 4))
        }));
        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, worksheet, 'Detalle OT-Pos-Recurso');

        const now = new Date();
        const pad = value => String(value).padStart(2, '0');
        const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`
            + `_${pad(now.getHours())}${pad(now.getMinutes())}`;
        XLSX.writeFile(workbook, `Detalle_OT_Posicion_Recurso_${stamp}.xlsx`);
    }

    function preparePrintSummary() {
        const compareActive = $('tabComparar') && !$('tabComparar').hidden;
        const stamp = new Date().toLocaleString('es-GT');
        if (compareActive) {
            const summary = $('printSummaryComparar');
            if (summary) {
                summary.textContent = `Dashboard de Producción v2 — Comparación — generado ${stamp}`;
            }
            return;
        }

        const summary = $('printSummaryDashboard');
        if (!summary) return;
        const selectedSummary = (id, label) => {
            if (!msel[id]) return null;
            const count = msel[id].getSelected().size;
            return count ? `${label}: ${count} seleccionado(s)` : null;
        };
        const parts = [
            `Empresa: ${$('empresa') ? $('empresa').value : '—'}`,
            `Rango: ${$('from') ? $('from').value : '—'} a ${$('to') ? $('to').value : '—'}`,
            selectedSummary('mselItem', 'Producto'),
            selectedSummary('mselRecurso', 'Recurso'),
            selectedSummary('mselFamilia', 'Familia'),
            selectedSummary('mselTipo', 'Categoría'),
            selectedSummary('mselPlanta', 'Planta'),
            selectedSummary('mselTipoRecurso', 'Tipo de recurso'),
            $('filEstado') && $('filEstado').value ? `Estado OT: ${$('filEstado').value}` : null
        ].filter(Boolean);
        summary.textContent = `Dashboard de Producción v2 — generado ${stamp} — ${parts.join(' · ')}`;
    }

    function downloadPdf() {
        preparePrintSummary();
        window.print();
    }

    function setRawData(rows) {
        raw = (Array.isArray(rows) ? rows : []).map(r => (
            r && r.Fecha !== undefined ? { ...r, Fecha: normalizeFechaToISO(r.Fecha) } : r
        ));
        setResourceDescriptions(raw);
        initDateRangeIfEmpty();
        populateFilterOptions();
        populateCompareFilterOptions();
        const compareResult = $('cmpResult');
        if (compareResult) compareResult.hidden = true;
        ['trendA', 'trendB'].forEach(key => {
            if (charts[key]) charts[key].destroy();
            delete charts[key];
        });
        render();
    }

    function wireFilterControls(options) {
        const settings = options || {};
        initMultiSelects();
        wireTableSort();
        wireCompareControls();
        $('filEstado').addEventListener('change', onFilterChange);
        $('bucket').addEventListener('change', () => { if (raw.length > 0) render(); });
        // Client-side date range — narrows whatever is currently loaded and also
        // re-runs the cascading filter options (e.g. Familia options should
        // reflect only what happened within the selected dates).
        const fromEl = $('from'), toEl = $('to');
        const onDateChange = typeof settings.onDateChange === 'function'
            ? settings.onDateChange
            : onFilterChange;
        if (fromEl) fromEl.addEventListener('change', onDateChange);
        if (toEl) toEl.addEventListener('change', onDateChange);
        $('btnDescargarPdf').addEventListener('click', downloadPdf);
        $('btnExportExcel').addEventListener('click', exportTableToExcel);
        window.addEventListener('beforeprint', preparePrintSummary);
    }

    // ---- date range presets ----
    function applyDatePreset(preset, fromEl, toEl, todayOverride) {
        const today = todayOverride ? new Date(todayOverride) : new Date();
        let from = new Date(today), to = new Date(today);

        switch (preset) {
            case 'hoy':
                break;
            case '7d':
                from.setDate(today.getDate() - 6);
                break;
            case '30d':
                from.setDate(today.getDate() - 29);
                break;
            case 'mes':
                from = new Date(today.getFullYear(), today.getMonth(), 1);
                break;
            case 'mes-pasado':
                from = new Date(today.getFullYear(), today.getMonth() - 1, 1);
                to = new Date(today.getFullYear(), today.getMonth(), 0);
                break;
            case 'anio':
                from = new Date(today.getFullYear(), 0, 1);
                break;
        }

        fromEl.value = formatLocalDateISO(from);
        toEl.value = formatLocalDateISO(to);
    }

    return {
        setRawData, wireFilterControls, render, checkResourceRelabelBanner,
        applyPalette, applyDatePreset, downloadPdf, exportTableToExcel, switchTab,
        __test: {
            normalizeFechaToISO,
            bucketKey,
            bucketHours,
            isoWeek,
            formatLocalDateISO,
            resourceValue,
            resourceLabel,
            plantaFromRecurso,
            dailyProductionKey,
            aggregateDailyQuantity,
            normalizeTurno,
            computeCambiosDeMolde,
            apportionPlanPorDia,
            RECURSO_CONFIG,
            infoRecurso,
            machineValue,
            machineLabel,
            setResourceDescriptions,
            aggregateShiftQuantity,
            computeTurnos,
            desglosarDias,
            computeOee,
            computeHorasPorMaquina,
            computeUtilizacion,
            paroTexto,
            enumerarDias,
            computeMotivoParoDist,
            computeKpisData,
            computeTrendSeries,
            filterRowsByRange,
            filterRowsByOtPosition,
            validateCompareRanges,
            spreadsheetText,
            buildExportRows,
            TURNO_HORAS
        }
    };
})();

if (typeof module !== 'undefined' && module.exports) {
    module.exports = ProduccionV2Dashboard;
}
