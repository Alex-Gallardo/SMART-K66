using System;
using System.Collections.Generic;
using System.Configuration;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using DiamDev.Give.DAL;
using DiamDev.Give.Entities;

namespace DiamDev.Give.BLL
{
    /// <summary>
    /// Lógica de negocio del módulo Borradores de Nota de Crédito.
    /// ★ VERSIÓN FINAL — reemplaza a cualquier versión anterior.
    ///
    /// Esta capa NO existía en el desktop: su NBorradoresNC era un passthrough
    /// de una línea, y todas las reglas vivían dentro de los eventos de los
    /// botones del formulario. Aquí es donde de verdad mejora la migración:
    /// las reglas quedan en un solo lugar, probables sin levantar la UI, y del
    /// lado del servidor, que es el único que no se puede saltar.
    ///
    /// Las 11 reglas están numeradas (R1..R11) para poder rastrearlas contra
    /// el plan de implementación.
    /// </summary>
    public class BorradorNcBLL
    {
        private const string PERMISO_AUTORIZAR = "Control.BorradorNC.Autorizar";
        private const string PERMISO_ANULAR = "Control.BorradorNC.Anular";

        private readonly BorradorNcDA _da = new BorradorNcDA();
        private readonly HanaRepository _hana = new HanaRepository();
        private readonly RolBL _roles = new RolBL();

        public const int MaximoArchivosAdjuntos = 5;
        public const int MaximoEnlacesAdjuntos = 5;
        public const long MaximoBytesPorArchivo = 10L * 1024L * 1024L;
        public const long MaximoBytesAdjuntos = 25L * 1024L * 1024L;

        private static readonly Dictionary<string, string> FormatosAdjuntos =
            new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
            {
                { ".pdf", "application/pdf" },
                { ".jpg", "image/jpeg" },
                { ".jpeg", "image/jpeg" },
                { ".png", "image/png" },
                { ".webp", "image/webp" },
                { ".doc", "application/msword" },
                { ".docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document" },
                { ".xls", "application/vnd.ms-excel" },
                { ".xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
                { ".txt", "text/plain" }
            };

        // Consulta bajo demanda; no es un sincronizador ni cambia el estado del borrador.
        public static int IntervaloConsultaSapSegundos
        {
            get
            {
                int segundos;
                return int.TryParse(ConfigurationManager.AppSettings["BorradorNC.IntervaloConsultaSapSegundos"],
                    out segundos) ? Math.Max(30, Math.Min(600, segundos)) : 60;
            }
        }

        // Temporal para pruebas. Cuando el appSetting cambie a false, el BLL
        // vuelve a exigir los permisos incluso si alguien lo invoca sin MVC.
        private static bool OmitirPermisos =>
            string.Equals(ConfigurationManager.AppSettings["BorradorNC.OmitirPermisos"],
                          "true", StringComparison.OrdinalIgnoreCase);

        /// <summary>
        /// Interruptor temporal mientras Créditos define la regla definitiva.
        /// Ausente o false: el selector muestra únicamente facturas con saldo
        /// pendiente. true: recupera el comportamiento anterior.
        /// </summary>
        private static bool MostrarFacturasPagadas =>
            string.Equals(ConfigurationManager.AppSettings["BorradorNC.MostrarFacturasPagadas"],
                          "true", StringComparison.OrdinalIgnoreCase);

        // =====================================================================
        //  CONSULTA DE FACTURAS  (HANA + datos locales)
        // =====================================================================

        /// <summary>
        /// Facturas del cliente disponibles para NC, enriquecidas con lo ya
        /// solicitado en otros borradores (informativo) y con las NC vigentes de SAP.
        ///
        /// Es la mejora más visible sobre el desktop: allá el usuario elegía la
        /// factura, llenaba el importe, presionaba Agregar y RECIÉN ahí
        /// descubría —por un MessageBox— que el monto no cabía. Aquí lo ve
        /// antes de elegir.
        ///
        ///   Disponible      = DocTotal (tope independiente por borrador)
        ///   DisponibleNeto  = Disponible − NC previas en SAP    (advertencia)
        ///
        /// PaidToDate no reduce el tope. EXPORTACION puede consultar todas sus
        /// facturas emitidas desde el inicio del año hasta hoy, incluidas las
        /// pagadas. Para los demás agentes, las facturas pagadas se excluyen
        /// mediante configuración. Cualquier diferencia mantiene la factura
        /// abierta: no se aplica tolerancia a esta comparación.
        /// </summary>
        public List<FacturaBorradorNc> BuscarFacturas(
            string empresa, string clienteId, string agente, string filtro)
        {
            var facturas = _hana.ObtenerFacturasBorradorNc(empresa, clienteId, agente, filtro);

            bool esExportacion = string.Equals((agente ?? "").Trim(), "EXPORTACION",
                                               StringComparison.OrdinalIgnoreCase);
            if (esExportacion)
            {
                DateTime hoy = DateTime.Today;
                DateTime desde = new DateTime(hoy.Year, 1, 1);
                facturas = facturas.Where(f => f.DocDate.Date >= desde &&
                                               f.DocDate.Date <= hoy).ToList();
            }
            else if (!MostrarFacturasPagadas)
                facturas = facturas.Where(EsFacturaAbierta).ToList();

            if (facturas.Count == 0) return facturas;

            var docs = facturas.Select(f => f.DocNum).ToList();

            // Dos consultas por lote, no dos por cada factura.
            var acumulados = _da.ObtenerAcumuladoDocumentos(empresa, docs);
            var ncPrevias = _hana.ObtenerNotasCreditoPrevias(empresa, docs);

            foreach (var f in facturas)
            {
                string doc = f.DocNum ?? "";

                decimal acum;
                f.Acumulado = acumulados.TryGetValue(doc, out acum) ? acum : 0m;

                List<NotaCreditoPreviaSap> notas;
                if (ncPrevias.TryGetValue(doc, out notas))
                {
                    f.NotasPrevias = notas;
                    f.NcPreviaSap = notas.Sum(n => n.Total);
                }

                // Los otros borradores son antecedentes, no reservas de saldo.
                f.Disponible = f.DocTotal;
                f.DisponibleNeto = f.Disponible - f.NcPreviaSap;
                f.GeneraSaldoAFavor = f.Pagado >= f.DocTotal;

                if (f.Acumulado > 0)
                    f.BorradoresRelacionados = string.Join(", ",
                        _da.ObtenerBorradoresConDocumento(empresa, doc));
            }

            return facturas;
        }

        /// <summary>
        /// Una factura conserva estado abierto mientras exista cualquier saldo
        /// pendiente. Solo la igualdad o un pago superior al total la cierran.
        /// </summary>
        private static bool EsFacturaAbierta(FacturaBorradorNc factura)
        {
            return factura != null && factura.Pagado < factura.DocTotal;
        }

        /// <summary>
        /// Estado de UNA factura. Lo usa la UI mientras el usuario teclea el
        /// importe, para avisar en vivo antes de que intente agregar la línea.
        /// </summary>
        public FacturaBorradorNc ObtenerEstadoFactura(
            string empresa, string documento, decimal docTotal, decimal pagado)
        {
            var notas = _hana.ObtenerNotasCreditoPrevias(empresa, documento);

            var f = new FacturaBorradorNc
            {
                DocNum = documento,
                DocTotal = docTotal,
                Pagado = pagado,
                Acumulado = _da.ObtenerAcumuladoDocumento(empresa, documento),
                NotasPrevias = notas,
                NcPreviaSap = notas.Sum(n => n.Total)
            };

            f.Disponible = f.DocTotal;
            f.DisponibleNeto = f.Disponible - f.NcPreviaSap;
            f.GeneraSaldoAFavor = f.Pagado >= f.DocTotal;
            f.BorradoresRelacionados = f.Acumulado > 0
                ? string.Join(", ", _da.ObtenerBorradoresConDocumento(empresa, documento))
                : null;

            return f;
        }

        // =====================================================================
        //  GUARDADO
        // =====================================================================

        /// <summary>
        /// Valida las 11 reglas y guarda. Devuelve el ID generado, más las
        /// advertencias que el usuario debe ver aunque no impidan guardar.
        /// </summary>
        public ResultadoBorradorNc GuardarBorrador(
            BorradorNcEncabezado enc, string loginUsuario)
        {
            if (enc == null)
                return ResultadoBorradorNc.Error("No se recibió información del borrador.");

            var advertencias = new List<string>();

            // ── R6: encabezado completo ──────────────────────────────────────
            if (string.IsNullOrWhiteSpace(enc.IdEmpresa))
                return ResultadoBorradorNc.Error("Debe seleccionar una empresa.");
            if (string.IsNullOrWhiteSpace(enc.IdCliente))
                return ResultadoBorradorNc.Error("Debe seleccionar un cliente.");
            if (string.IsNullOrWhiteSpace(enc.Agente))
                return ResultadoBorradorNc.Error("No se pudo determinar el agente del cliente.");
            if (string.IsNullOrWhiteSpace(enc.Moneda))
                return ResultadoBorradorNc.Error("Debe seleccionar una moneda.");
            if (enc.Detalles == null || enc.Detalles.Count == 0)
                return ResultadoBorradorNc.Error("El borrador debe tener al menos una línea.");

            enc.IdEmpresa = enc.IdEmpresa.Trim().ToUpperInvariant();
            enc.IdCliente = enc.IdCliente.Trim();
            enc.Agente = enc.Agente.Trim();
            enc.Moneda = enc.Moneda.Trim().ToUpperInvariant();
            enc.IdUsr = (loginUsuario ?? "").Trim();
            enc.Depto = Limpiar(enc.Depto);
            enc.CodigoOperador = Limpiar(enc.CodigoOperador);

            if (enc.IdEmpresa.Length > 15)
                return ResultadoBorradorNc.Error("La empresa excede los 15 caracteres permitidos.");
            if (enc.IdCliente.Length > 20)
                return ResultadoBorradorNc.Error("El código del cliente excede los 20 caracteres permitidos.");
            if (enc.Agente.Length > 155)
                return ResultadoBorradorNc.Error("El agente excede los 155 caracteres permitidos.");
            if (enc.Moneda.Length > 5)
                return ResultadoBorradorNc.Error("La moneda excede los 5 caracteres permitidos.");
            if (enc.IdUsr.Length == 0 || enc.IdUsr.Length > 50)
                return ResultadoBorradorNc.Error("No se pudo identificar correctamente al usuario que captura.");
            if (Longitud(enc.Depto) > 50 || Longitud(enc.CodigoOperador) > 50)
                return ResultadoBorradorNc.Error(
                    "La asignación de empresa del usuario contiene datos que exceden el tamaño permitido.");

            var lineaConceptoInvalido = enc.Detalles.FirstOrDefault(
                d => d != null && !ConceptosBorradorNc.EsValido(d.Concepto));
            if (enc.Detalles.Any(d => d == null) || lineaConceptoInvalido != null)
                return ResultadoBorradorNc.Error(string.Format(
                    "Concepto no válido: '{0}'. Use DEVOLUCION, DESCUENTO, " +
                    "DESCUENTO AUTORIZADO u OTROS.",
                    lineaConceptoInvalido == null ? "" : lineaConceptoInvalido.Concepto));

            string errorAdjuntos = ValidarYNormalizarAdjuntos(enc);
            if (!string.IsNullOrWhiteSpace(errorAdjuntos))
                return ResultadoBorradorNc.Error(errorAdjuntos);

            if (RequiereDocumentoRespaldo(enc.Detalles) &&
                !enc.Adjuntos.Any(a => a != null && a.EsArchivo))
                return ResultadoBorradorNc.Error(
                    "Debe adjuntar al menos un documento de respaldo para los conceptos seleccionados.");

            // El navegador solo propone estos datos. Antes de aplicar las reglas,
            // se reconstruyen desde HANA para impedir que una petición manipulada
            // cambie el cliente, el total, la fecha o la moneda de una factura.
            var clienteSap = _hana.BuscarClientes(enc.IdEmpresa, enc.Agente)
                .FirstOrDefault(c => string.Equals(c.CardCode, enc.IdCliente,
                                                   StringComparison.OrdinalIgnoreCase));
            if (clienteSap == null)
                return ResultadoBorradorNc.Error(
                    "El cliente ya no está disponible para el agente seleccionado en SAP.");

            string agenteOperador = enc.Agente;
            bool encabezadoEditable = EsEncabezadoEditable(agenteOperador);
            AplicarDatosCliente(enc, clienteSap, encabezadoEditable);

            if (string.IsNullOrWhiteSpace(enc.IdCliente))
                return ResultadoBorradorNc.Error(
                    "El cliente no tiene código y nombre completos en SAP.");
            if (string.IsNullOrWhiteSpace(enc.Nombre))
                return ResultadoBorradorNc.Error(encabezadoEditable
                    ? "Ingrese el nombre del cliente."
                    : "El cliente no tiene código y nombre completos en SAP.");
            if (string.IsNullOrWhiteSpace(enc.Nit))
                return ResultadoBorradorNc.Error(encabezadoEditable
                    ? "Ingrese el NIT del cliente."
                    : "El cliente no tiene NIT registrado en SAP. Corríjalo antes de continuar.");

            if (Longitud(enc.IdCliente) > 20)
                return ResultadoBorradorNc.Error("El código del cliente de SAP excede 20 caracteres.");
            if (Longitud(enc.Nombre) > 200)
                return ResultadoBorradorNc.Error("El nombre del cliente excede 200 caracteres.");
            if (Longitud(enc.Nit) > 50)
                return ResultadoBorradorNc.Error("El NIT del cliente excede 50 caracteres.");
            if (Longitud(enc.Agente) > 155)
                return ResultadoBorradorNc.Error("El nombre del agente de SAP excede 155 caracteres.");
            if (Longitud(enc.Direccion) > 200)
                return ResultadoBorradorNc.Error("La dirección no puede exceder 200 caracteres.");
            if (Longitud(enc.Correo) > 100)
                return ResultadoBorradorNc.Error("El correo no puede exceder 100 caracteres.");

            var facturasSap = _hana.ObtenerFacturasBorradorNc(
                enc.IdEmpresa, enc.IdCliente, encabezadoEditable ? agenteOperador : enc.Agente, "")
                .GroupBy(f => (f.DocNum ?? "").Trim(), StringComparer.OrdinalIgnoreCase)
                .ToDictionary(g => g.Key, g => g.First(), StringComparer.OrdinalIgnoreCase);

            foreach (var detalle in enc.Detalles)
            {
                string documento = (detalle.Documento ?? "").Trim();
                FacturaBorradorNc facturaSap;
                if (documento.Length == 0 || !facturasSap.TryGetValue(documento, out facturaSap))
                    return ResultadoBorradorNc.Error(string.Format(
                        "El documento {0} no pertenece al cliente o ya no está disponible en SAP.",
                        documento.Length == 0 ? "indicado" : documento));

                string errorFactura = AplicarDatosFactura(detalle, facturaSap, enc.Fecha, encabezadoEditable);
                if (errorFactura != null)
                    return ResultadoBorradorNc.Error(errorFactura);
            }

            // Una sola ida a HANA para todas las líneas. Además de reducir la
            // latencia, todas las advertencias del borrador se calculan sobre la
            // misma fotografía temporal de INF_VRC_FACRNC.
            var notasPreviasSap = _hana.ObtenerNotasCreditoPrevias(
                enc.IdEmpresa,
                enc.Detalles.Select(d => d.Documento)
                    .Distinct(StringComparer.OrdinalIgnoreCase).ToList());

            // ── R8: la serie debe existir ANTES de abrir la transacción ──────
            if (!_da.ExisteSerie(enc.IdEmpresa))
                return ResultadoBorradorNc.Error(string.Format(
                    "No hay serie de borradores configurada para {0}. " +
                    "Pídale al administrador que la registre.", enc.IdEmpresa));

            // ── R2: sin documentos repetidos en el mismo borrador ────────────
            var repetido = enc.Detalles
                .GroupBy(d => (d.Documento ?? "").Trim(), StringComparer.OrdinalIgnoreCase)
                .FirstOrDefault(g => g.Count() > 1);
            if (repetido != null)
                return ResultadoBorradorNc.Error(string.Format(
                    "El documento {0} está agregado más de una vez.", repetido.Key));

            // ── Validación línea por línea ───────────────────────────────────
            foreach (var d in enc.Detalles)
            {
                string doc = (d.Documento ?? "").Trim();

                // R5: línea completa
                if (doc.Length == 0)
                    return ResultadoBorradorNc.Error("Hay una línea sin número de documento.");
                if (string.IsNullOrWhiteSpace(d.Descripcion))
                    return ResultadoBorradorNc.Error(string.Format(
                        "La línea del documento {0} no tiene descripción.", doc));
                d.Descripcion = d.Descripcion.Trim();
                if (Longitud(d.Descripcion) > 500)
                    return ResultadoBorradorNc.Error(string.Format(
                        "La descripción del documento {0} no puede exceder 500 caracteres.", doc));
                // El esquema persiste tres decimales. Normalizar antes de validar
                // y sumar evita que TOTAL difiera de la suma del detalle por
                // redondeos independientes en SQL Server.
                d.Importe = decimal.Round(d.Importe, 3, MidpointRounding.AwayFromZero);
                if (d.Importe <= 0)
                    return ResultadoBorradorNc.Error(string.Format(
                        "El importe del documento {0} debe ser mayor a cero.", doc));
                if (d.TotalFactura <= 0)
                    return ResultadoBorradorNc.Error(string.Format(
                        "El documento {0} no trae el total de la factura.", doc));

                // R11: una sola moneda por borrador.
                // En el desktop, elegir una factura sobrescribía la moneda del
                // encabezado (CbbMoneda.Text = Variables.Moneda), así que se
                // podían mezclar GTQ y USD y el total los sumaba como iguales.
                string monedaLinea = string.IsNullOrWhiteSpace(d.Moneda)
                                        ? enc.Moneda : d.Moneda.Trim();
                if (!string.Equals(monedaLinea, enc.Moneda, StringComparison.OrdinalIgnoreCase))
                    return ResultadoBorradorNc.Error(string.Format(
                        "El documento {0} está en {1} y el borrador es en {2}. " +
                        "Un borrador no puede mezclar monedas: haga uno por cada una.",
                        doc, monedaLinea, enc.Moneda));

                // Tope por borrador, independiente de los importes de otros borradores.
                if (d.Importe > d.TotalFactura)
                    return ResultadoBorradorNc.Error(string.Format(
                        "El importe del documento {0} supera su total ({1:N2}).",
                        doc, d.TotalFactura));

                var otros = _da.ObtenerBorradoresConDocumento(enc.IdEmpresa, doc);
                if (otros.Count > 0)
                    advertencias.Add(string.Format(
                        "La factura {0} también está incluida en otros borradores vigentes: {1}. " +
                        "Esto no impide crear este borrador.", doc, string.Join(", ", otros)));

                // Snapshot histórico de NC vigentes de la factura; no vincula NC al borrador.
                List<NotaCreditoPreviaSap> notasPrevias;
                if (!notasPreviasSap.TryGetValue(doc, out notasPrevias))
                    notasPrevias = new List<NotaCreditoPreviaSap>();
                d.NcPreviaSap = notasPrevias.Sum(n => n.Total);

                if (d.NcPreviaSap > 0)
                {
                    advertencias.Add(string.Format(
                        "La factura {0} tiene NC vigentes en SAP: {1} ({2:N2}). " +
                        "Son antecedentes de la factura, no una aplicación a este borrador.",
                        doc, string.Join(", ", notasPrevias.Select(n => "NC " + n.Nota)), d.NcPreviaSap));
                }

                // ── Factura ya pagada: no bloquea, pero hay que decirlo ──────
                if (d.Pagado >= d.TotalFactura)
                    advertencias.Add(string.Format(
                        "El documento {0} ya está pagado por completo: la nota de crédito " +
                        "generará saldo a favor del cliente.", doc));

                d.Documento = doc;
                d.IdEmpresa = enc.IdEmpresa;
                d.Concepto = d.Concepto.Trim().ToUpperInvariant();
                d.Moneda = enc.Moneda;
            }

            // ── El total lo calcula el servidor ──────────────────────────────
            // El desktop lo tomaba de un TextBox y lo enviaba como string.
            // Nunca confiamos en un total que venga del navegador.
            enc.Total = enc.Detalles.Sum(d => d.Importe);
            enc.Estado = EstadosBorradorNc.Pendiente;

            if (enc.Total <= 0)
                return ResultadoBorradorNc.Error("El total del borrador debe ser mayor a cero.");

            try
            {
                _da.GuardarBorradorCompleto(enc);

                var ok = ResultadoBorradorNc.Ok(enc.IdBorrador, string.Format(
                    "Borrador {0} creado. Queda pendiente de autorización.", enc.IdBorrador));
                ok.Advertencias = advertencias;
                return ok;
            }
            catch (Exception ex)
            {
                if (ex is BorradorNcDisponibilidadException)
                    return ResultadoBorradorNc.Error(ex.Message);

                // La UNIQUE de documento por borrador es la última defensa:
                // si dos peticiones simultáneas pasaran la validación, truena aquí.
                if (ex.Message.IndexOf("UQ_BORR_NC_DET_DOC",
                        StringComparison.OrdinalIgnoreCase) >= 0)
                    return ResultadoBorradorNc.Error(
                        "El borrador tiene un documento repetido. Revise el detalle.");
                throw;
            }
        }

        // =====================================================================
        //  RESOLUCIÓN
        // =====================================================================

        /// <summary>
        /// Autoriza o rechaza un borrador PENDIENTE.
        ///
        /// El permiso ya se validó en el Controller con [Permiso], pero el BLL
        /// no debe confiar en su llamador: si mañana alguien invoca esto desde
        /// un job o desde otro controller, las reglas siguen puestas.
        /// </summary>
        public ResultadoBorradorNc Resolver(
            string empresa, string idBorrador, string usuario,
            string accion, string motivo)
        {
            // R9 también se defiende aquí. El atributo MVC sigue siendo la
            // primera barrera, pero un job o controller futuro no puede saltarse
            // el permiso invocando directamente esta capa.
            if (!OmitirPermisos &&
                !_roles.AutorizacionPermisoPorUsuario(usuario, PERMISO_AUTORIZAR))
                return ResultadoBorradorNc.Error(
                    "El usuario no tiene permiso para autorizar o rechazar borradores.");

            if (string.IsNullOrWhiteSpace(empresa) || string.IsNullOrWhiteSpace(idBorrador))
                return ResultadoBorradorNc.Error("Falta identificar el borrador.");

            string estado = (accion ?? "").Trim().ToUpperInvariant();

            if (estado != EstadosBorradorNc.Autorizado &&
                estado != EstadosBorradorNc.Rechazado)
                return ResultadoBorradorNc.Error("Acción no válida.");

            // R10: rechazar exige motivo; autorizar no.
            if (estado == EstadosBorradorNc.Rechazado && string.IsNullOrWhiteSpace(motivo))
                return ResultadoBorradorNc.Error("Debe indicar el motivo del rechazo.");
            if (Longitud(motivo) > 1000)
                return ResultadoBorradorNc.Error("El motivo o comentario no puede exceder 1000 caracteres.");

            int filas = _da.Resolver(empresa, idBorrador, estado, usuario, motivo);

            if (filas == 0)
            {
                // El "AND ESTADO='PENDIENTE'" del UPDATE es el candado optimista.
                // 0 filas = alguien más ya lo resolvió. Le decimos quién, en vez
                // de dejar al usuario adivinando por qué no pasó nada.
                var actual = _da.ObtenerPorId(empresa, idBorrador);
                if (actual == null)
                    return ResultadoBorradorNc.Error("El borrador no existe.");

                return ResultadoBorradorNc.Error(string.Format(
                    "Este borrador ya fue {0} por {1} el {2:dd/MM/yyyy HH:mm}.",
                    actual.Estado.ToLower(), actual.ResueltoPor, actual.FechaResolucion));
            }

            return ResultadoBorradorNc.Ok(idBorrador,
                estado == EstadosBorradorNc.Autorizado
                    ? "Borrador autorizado."
                    : "Borrador rechazado.");
        }

        /// <summary>
        /// Anula un borrador pendiente, autorizado o rechazado.
        /// Requiere el permiso Control.BorradorNC.Anular.
        /// </summary>
        public ResultadoBorradorNc Anular(
            string empresa, string idBorrador, string usuario, string motivo)
        {
            if (!OmitirPermisos &&
                !_roles.AutorizacionPermisoPorUsuario(usuario, PERMISO_ANULAR))
                return ResultadoBorradorNc.Error(
                    "El usuario no tiene permiso para anular borradores.");

            if (string.IsNullOrWhiteSpace(empresa) || string.IsNullOrWhiteSpace(idBorrador))
                return ResultadoBorradorNc.Error("Falta identificar el borrador.");
            if (string.IsNullOrWhiteSpace(motivo))
                return ResultadoBorradorNc.Error("Debe indicar el motivo de la anulación.");
            if (Longitud(motivo) > 1000)
                return ResultadoBorradorNc.Error("El motivo de la anulación no puede exceder 1000 caracteres.");

            int filas = _da.Anular(empresa, idBorrador, usuario, motivo);

            if (filas == 0)
            {
                var actual = _da.ObtenerPorId(empresa, idBorrador);
                if (actual == null)
                    return ResultadoBorradorNc.Error("El borrador no existe.");

                return ResultadoBorradorNc.Error(string.Format(
                    "Solo se pueden anular borradores pendientes, autorizados o rechazados. Este está {0}.",
                    actual.Estado.ToLower()));
            }

            return ResultadoBorradorNc.Ok(idBorrador, "Borrador anulado.");
        }

        // =====================================================================
        //  LISTADOS
        // =====================================================================

        /// <summary>
        /// Borradores pendientes visibles para el usuario en Seguimiento. El
        /// alcance se compone de lo capturado por él y de todos los agentes que
        /// tiene asignados en Usuario_Empresa para la empresa consultada.
        /// </summary>
        public List<BorradorNcEncabezado> ListarPendientes(
            string login, IEnumerable<string> agentes, string empresa)
        {
            return _da.ListarVisibles(
                empresa, EstadosBorradorNc.Pendiente, login, agentes);
        }

        /// <summary>
        /// Pestaña de Seguimiento: lo ya resuelto. Equivale a
        /// rec_borr_listar_seg, que filtraba STATUS IN ('R','X').
        /// </summary>
        public List<BorradorNcEncabezado> ListarSeguimiento(
            string login, IEnumerable<string> agentes,
            string empresa, DateTime? desde = null, DateTime? hasta = null)
        {
            var resueltos = new[] { EstadosBorradorNc.Autorizado,
                                    EstadosBorradorNc.Rechazado,
                                    EstadosBorradorNc.Anulado };
            var todos = new List<BorradorNcEncabezado>();

            foreach (var estado in resueltos)
            {
                todos.AddRange(_da.ListarVisibles(
                    empresa, estado, login, agentes, desde, hasta));
            }

            return todos.OrderByDescending(b => b.Fecha)
                        .ThenByDescending(b => b.IdBorrador)
                        .ToList();
        }

        /// <summary>Bandeja de autorización: todos los pendientes.</summary>
        public List<BorradorNcEncabezado> ListarParaAutorizar(string empresa = null) =>
            _da.Listar(empresa: empresa, estado: EstadosBorradorNc.Pendiente);

        /// <summary>Un borrador con su detalle. Null si no existe.</summary>
        public BorradorNcEncabezado ObtenerPorId(string empresa, string idBorrador) =>
            _da.ObtenerPorId(empresa, idBorrador);

        public List<BorradorNcEncabezado> ObtenerParaIndicadores(IList<string> claves) =>
            _da.ObtenerParaIndicadores(claves);

        public BorradorNcAdjunto ObtenerAdjunto(
            string empresa, string idBorrador, long adjuntoId) =>
            _da.ObtenerAdjunto(empresa, idBorrador, adjuntoId);

        /// <summary>
        /// Renglones originales en SAP de todas las facturas asociadas al
        /// borrador. La consulta es por lote para no hacer una llamada HANA por
        /// cada documento.
        /// </summary>
        public List<FacturaDetalleSap> ObtenerDetallesFacturas(
            string empresa, string clienteId, IEnumerable<string> documentos) =>
            _hana.ObtenerDetallesFacturas(empresa, clienteId, documentos);

        /// <summary>
        /// Devuelve únicamente direcciones web absolutas y navegables del PDF
        /// oficial de SAP. La aplicación redirige al recurso, nunca lo descarga
        /// en el servidor ni acepta una URL proporcionada por el navegador.
        /// </summary>
        public string ObtenerUrlPdfFactura(
            string empresa, string clienteId, string documento)
        {
            string valor = _hana.ObtenerUrlPdfFactura(
                empresa, clienteId, documento);
            if (string.IsNullOrWhiteSpace(valor)) return string.Empty;

            Uri uri;
            if (!Uri.TryCreate(valor.Trim(), UriKind.Absolute, out uri) ||
                (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps))
                return string.Empty;

            return uri.AbsoluteUri;
        }

        /// <summary>Prefijo de la serie, solo para mostrarlo en la UI.</summary>
        public string ObtenerPrefijoSerie(string empresa) =>
            _da.ObtenerPrefijoSerie(empresa);

        /// <summary>
        /// NC previas de SAP contra un documento. Lo usa la pantalla de
        /// autorización para mostrarle al aprobador qué se emitió antes —era
        /// una pestaña completa en FrmAutorizaciones del desktop.
        /// </summary>
        public List<NotaCreditoPreviaSap> ObtenerNotasCreditoPrevias(
            string empresa, string documento) =>
            _hana.ObtenerNotasCreditoPrevias(empresa, documento);

        /// <summary>
        /// Notas de crédito y devoluciones previas relacionadas con las
        /// facturas del borrador. Este contrato resuelve el documento real de
        /// SAP y elimina las clasificaciones duplicadas NC / NC RECON para su
        /// presentación. Los indicadores actuales no reescriben el snapshot del borrador.
        /// </summary>
        public List<DocumentoPrevioSap> ObtenerDocumentosPrevios(
            string empresa, IEnumerable<string> facturas) =>
            _hana.ObtenerDocumentosPrevios(empresa, facturas);

        /// <summary>Relación NC/factura, nunca NC/borrador. Puro: no consulta ni escribe datos.</summary>
        public static List<DocumentoPrevioSap> NotasCreditoDelBorrador(
            BorradorNcEncabezado enc, IEnumerable<DocumentoPrevioSap> documentos)
        {
            if (enc == null) throw new ArgumentNullException(nameof(enc));
            var facturas = new HashSet<string>(enc.Detalles.Select(x => x.Documento));
            return (documentos ?? Enumerable.Empty<DocumentoPrevioSap>())
                .Where(x => x.Clase == "NOTA_CREDITO" && facturas.Contains(x.Factura) &&
                    string.Equals(x.CardCode, enc.IdCliente, StringComparison.OrdinalIgnoreCase))
                .GroupBy(x => new { x.DocEntry, x.Factura })
                .Select(g => g.First()).ToList();
        }

        public DocumentoPrevioSap ObtenerDetalleDocumentoPrevio(
            string empresa, string clase, int docEntry, string clienteId) =>
            _hana.ObtenerDetalleDocumentoPrevio(
                empresa, clase, docEntry, clienteId);

        /// <summary>
        /// Solo permite redirigir a una URL HTTP(S) absoluta recuperada por el
        /// servidor directamente desde SAP.
        /// </summary>
        public string ObtenerUrlPdfDocumentoPrevio(
            string empresa, string clase, int docEntry, string clienteId)
        {
            var documento = ObtenerDetalleDocumentoPrevio(
                empresa, clase, docEntry, clienteId);
            string valor = documento == null ? null : documento.UrlPdf;
            if (string.IsNullOrWhiteSpace(valor)) return string.Empty;

            Uri uri;
            if (!Uri.TryCreate(valor.Trim(), UriKind.Absolute, out uri) ||
                (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps))
                return string.Empty;

            return uri.AbsoluteUri;
        }

        // =====================================================================
        //  CLIENTES  (reutiliza lo que ya existe para recibos)
        // =====================================================================

        /// <summary>
        /// Clientes del agente en SAP. El SP INF_CLIENTES_REC es el mismo que
        /// usa ReciboCaja, así que se reaprovecha HanaRepository.BuscarClientes.
        /// El filtro de texto se aplica en memoria: el SP no lo acepta y la
        /// lista de un agente cabe de sobra.
        /// </summary>
        public List<ClienteHana> BuscarClientes(string empresa, string agente, string filtro)
        {
            var clientes = _hana.BuscarClientes(empresa, agente);
            if (string.IsNullOrWhiteSpace(filtro)) return clientes.Take(50).ToList();

            string f = filtro.Trim();
            return clientes.Where(c => Contiene(c.CardName, f) ||
                                       Contiene(c.CardCode, f) ||
                                       Contiene(c.LicTradNum, f))
                            .Take(50)
                            .ToList();
        }

        private static bool Contiene(string texto, string busqueda) =>
            !string.IsNullOrEmpty(texto) &&
            CultureInfo.InvariantCulture.CompareInfo.IndexOf(
                texto, busqueda, CompareOptions.IgnoreCase) >= 0;

        public static bool EsEncabezadoEditable(string agenteOperador)
        {
            return string.Equals((agenteOperador ?? "").Trim(), "SALA DE VENTAS",
                StringComparison.OrdinalIgnoreCase);
        }

        private static void AplicarDatosCliente(
            BorradorNcEncabezado enc, ClienteHana clienteSap, bool encabezadoEditable)
        {
            enc.IdCliente = Limpiar(clienteSap.CardCode);
            enc.Agente = Limpiar(clienteSap.SlpName) ?? enc.Agente;
            enc.Nombre = Limpiar(encabezadoEditable ? enc.Nombre : clienteSap.CardName);
            enc.Nit = Limpiar(encabezadoEditable ? enc.Nit : clienteSap.LicTradNum);
            enc.Direccion = Limpiar(enc.Direccion);
            enc.Correo = Limpiar(enc.Correo);
            if (!encabezadoEditable)
            {
                enc.Direccion = enc.Direccion ?? Limpiar(clienteSap.Address);
                enc.Correo = enc.Correo ?? Limpiar(clienteSap.Email);
            }
        }

        private static string AplicarDatosFactura(
            BorradorNcDetalle detalle, FacturaBorradorNc facturaSap, DateTime fechaBorrador,
            bool detalleEditable)
        {
            detalle.Documento = facturaSap.DocNum;
            detalle.TotalFactura = facturaSap.DocTotal;
            detalle.Pagado = facturaSap.Pagado;
            detalle.Moneda = facturaSap.Moneda;
            detalle.FechaDoc = detalleEditable ? detalle.FechaDoc.Date : facturaSap.DocDate;
            detalle.SerieFel = detalleEditable ? Limpiar(detalle.SerieFel) : facturaSap.SerieFel;
            detalle.NumeroFel = detalleEditable ? Limpiar(detalle.NumeroFel) : facturaSap.NumeroFel;

            // R1 también se aplica a la fecha oficial cuando se captura una fecha distinta.
            DateTime fechaValidar = facturaSap.DocDate.Date > detalle.FechaDoc.Date
                ? facturaSap.DocDate.Date : detalle.FechaDoc.Date;
            if (fechaValidar > fechaBorrador.Date)
                return string.Format(
                    "La fecha del documento {0} ({1:dd/MM/yyyy}) es posterior a la del " +
                    "borrador ({2:dd/MM/yyyy}).", detalle.Documento, fechaValidar, fechaBorrador);
            if (detalleEditable && (Longitud(detalle.SerieFel) > 20 || Longitud(detalle.NumeroFel) > 150))
                return string.Format(
                    "En el documento {0}, la serie FEL admite 20 caracteres y el número FEL admite 150.",
                    detalle.Documento);
            return null;
        }

        private static string Limpiar(string valor) =>
            string.IsNullOrWhiteSpace(valor) ? null : valor.Trim();

        private static int Longitud(string valor) => valor == null ? 0 : valor.Length;

        private static bool RequiereDocumentoRespaldo(
            IEnumerable<BorradorNcDetalle> detalles)
        {
            return (detalles ?? Enumerable.Empty<BorradorNcDetalle>())
                .Any(d => d == null ||
                          !ConceptosBorradorNc.EsDescuentoAutorizado(d.Concepto));
        }

        private static string ValidarYNormalizarAdjuntos(BorradorNcEncabezado enc)
        {
            enc.Adjuntos = enc.Adjuntos ?? new List<BorradorNcAdjunto>();
            var archivos = enc.Adjuntos.Where(x => x != null && x.EsArchivo).ToList();
            var enlaces = enc.Adjuntos.Where(x => x != null && x.EsEnlace).ToList();

            if (enc.Adjuntos.Any(x => x == null || (!x.EsArchivo && !x.EsEnlace)))
                return "La documentación contiene un tipo de adjunto no válido.";
            if (archivos.Count > MaximoArchivosAdjuntos)
                return string.Format("Puede adjuntar como máximo {0} archivos.",
                                     MaximoArchivosAdjuntos);
            if (enlaces.Count > MaximoEnlacesAdjuntos)
                return string.Format("Puede agregar como máximo {0} enlaces.",
                                     MaximoEnlacesAdjuntos);

            long total = 0;
            var huellas = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            short orden = 1;

            foreach (var adjunto in enc.Adjuntos)
            {
                adjunto.IdEmpresa = enc.IdEmpresa;
                adjunto.IdUsr = enc.IdUsr;
                adjunto.Orden = orden++;

                if (adjunto.EsArchivo)
                {
                    string nombre = Path.GetFileName(adjunto.Nombre ?? "").Trim();
                    if (nombre.Length == 0)
                        return "Hay un archivo adjunto sin nombre.";
                    if (nombre.Length > 255)
                        return string.Format("El nombre del archivo {0} excede 255 caracteres.",
                                             nombre);
                    if (nombre.Any(char.IsControl))
                        return string.Format("El nombre del archivo {0} contiene caracteres no válidos.",
                                             nombre);

                    string extension = (Path.GetExtension(nombre) ?? "").ToLowerInvariant();
                    string contentType;
                    if (!FormatosAdjuntos.TryGetValue(extension, out contentType))
                        return string.Format("El formato {0} no está permitido.",
                                             extension.Length == 0 ? "sin extensión" : extension);

                    byte[] contenido = adjunto.Contenido;
                    if (contenido == null || contenido.LongLength == 0)
                        return string.Format("El archivo {0} está vacío.", nombre);
                    if (contenido.LongLength > MaximoBytesPorArchivo)
                        return string.Format("El archivo {0} excede el límite de 10 MB.", nombre);
                    if (!FirmaValida(extension, contenido))
                        return string.Format(
                            "El contenido del archivo {0} no coincide con su formato.", nombre);

                    total += contenido.LongLength;
                    if (total > MaximoBytesAdjuntos)
                        return "Los archivos adjuntos exceden el límite total de 25 MB.";

                    adjunto.Nombre = nombre;
                    adjunto.Extension = extension;
                    adjunto.ContentType = contentType;
                    adjunto.Tamano = contenido.LongLength;
                    adjunto.Url = null;
                    adjunto.HashSha256 = CalcularHash(contenido);
                }
                else
                {
                    Uri uri;
                    string url = (adjunto.Url ?? "").Trim();
                    if (url.Length == 0 || url.Length > 2048 ||
                        !Uri.TryCreate(url, UriKind.Absolute, out uri) ||
                        (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps) ||
                        string.IsNullOrWhiteSpace(uri.Host))
                        return "Cada enlace debe ser una dirección HTTP o HTTPS válida.";

                    string nombre = (adjunto.Nombre ?? "").Trim();
                    if (nombre.Length == 0) nombre = uri.Host;
                    if (nombre.Length > 255)
                        return "El nombre automático del enlace no puede exceder 255 caracteres.";
                    if (nombre.Any(char.IsControl))
                        return "El nombre automático del enlace contiene caracteres no válidos.";

                    adjunto.Nombre = nombre;
                    adjunto.Url = uri.AbsoluteUri;
                    adjunto.Extension = null;
                    adjunto.ContentType = null;
                    adjunto.Tamano = 0;
                    adjunto.Contenido = null;
                    adjunto.HashSha256 = CalcularHash(
                        Encoding.UTF8.GetBytes(adjunto.Url.ToLowerInvariant()));
                }

                string huella = adjunto.Tipo + ":" +
                    Convert.ToBase64String(adjunto.HashSha256);
                if (!huellas.Add(huella))
                    return string.Format("El adjunto {0} está agregado más de una vez.",
                                         adjunto.Nombre);
            }

            return null;
        }

        private static byte[] CalcularHash(byte[] contenido)
        {
            using (var sha = SHA256.Create()) return sha.ComputeHash(contenido);
        }

        private static bool FirmaValida(string extension, byte[] contenido)
        {
            if (extension == ".txt")
                return !contenido.Take(Math.Min(contenido.Length, 4096)).Any(x => x == 0);
            if (extension == ".pdf")
                return EmpiezaCon(contenido, 0x25, 0x50, 0x44, 0x46, 0x2D);
            if (extension == ".jpg" || extension == ".jpeg")
                return EmpiezaCon(contenido, 0xFF, 0xD8, 0xFF);
            if (extension == ".png")
                return EmpiezaCon(contenido, 0x89, 0x50, 0x4E, 0x47,
                                  0x0D, 0x0A, 0x1A, 0x0A);
            if (extension == ".webp")
                return contenido.Length >= 12 &&
                       Encoding.ASCII.GetString(contenido, 0, 4) == "RIFF" &&
                       Encoding.ASCII.GetString(contenido, 8, 4) == "WEBP";
            if (extension == ".doc" || extension == ".xls")
                return EmpiezaCon(contenido, 0xD0, 0xCF, 0x11, 0xE0,
                                  0xA1, 0xB1, 0x1A, 0xE1);
            if (extension == ".docx" || extension == ".xlsx")
                return EmpiezaCon(contenido, 0x50, 0x4B, 0x03, 0x04);
            return false;
        }

        private static bool EmpiezaCon(byte[] contenido, params byte[] firma)
        {
            if (contenido == null || contenido.Length < firma.Length) return false;
            for (int i = 0; i < firma.Length; i++)
                if (contenido[i] != firma[i]) return false;
            return true;
        }
    }
}
