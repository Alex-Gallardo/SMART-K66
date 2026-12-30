using System;
using System.Collections.Generic;
using System.Configuration;
using System.Data;
using System.Data.Common;
using System.Data.Odbc;
using System.Data.SqlClient;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Web;
using System.Web.Mvc;
using DiamDev.Give.UI.App_Start;

namespace DiamDev.Give.UI.Controllers
{
    /// <summary>
    /// Dashboard Rutas vs Facturación: cruza las rutas de APK66 con facturas, entregas y traslados de SAP.
    /// Solo lee. El cruce y los indicadores se calculan en Scripts/App/rutas-facturacion.js.
    /// </summary>
    [Authorize]
    public class RutasFacturacionController : Controller
    {
        internal const string PermisoVer = "Control.RutasFacturacion.Ver";

        private const int CommandTimeoutSeconds = 120;
        private const int MaxJsonLengthBytes = 50 * 1024 * 1024;
        private const int DiasVentana = 30;
        private const int DiasPendientes = 90;
        // Una factura o entrega puede ser anterior a la ruta que la lleva.
        private const int DiasMargenDocumento = 30;

        private static readonly DateTime FechaMinima = new DateTime(2015, 1, 1);

        private static readonly string[] CamposLineaFactura =
            { "NumeroFactura", "FechaFactura", "ItemID", "DescripcionItem", "Cajas", "BodegaLinea" };
        private static readonly string[] CamposLineaEntrega =
            { "NumeroEntrega", "ItemID", "DescripcionItem", "Cajas", "BodegaLinea" };
        private static readonly string[] CamposEntregaAbierta =
            { "NumeroEntrega", "EstadoEntrega", "ComentarioEntrega", "Cajas" };
        private static readonly string[] CamposEncabezado =
            { "NumeroFactura", "FechaFactura", "EstadoFactura", "EsFacturaReserva", "CardCode", "NombreCliente" };

        [HttpGet]
        [Permiso(PermisoVer)]
        public ActionResult Index()
        {
            SinCache();
            return View();
        }

        [HttpGet]
        public JsonResult GetData(string fecha, string empresa)
        {
            if (!TienePermiso())
            {
                return JsonError(403, "No tienes permiso para consultar este dashboard.");
            }

            DateTime dia;
            if (!TryParseFecha(fecha, DateTime.Today, out dia))
            {
                return JsonError(400, "La fecha no es válida. Usa el formato yyyy-MM-dd.");
            }

            string esquemaSap;
            string empresaRutas;
            if (!TryGetEmpresa(empresa, out esquemaSap, out empresaRutas))
            {
                return JsonError(400, "La empresa indicada no es válida.");
            }

            try
            {
                var datos = Consultar(dia, DateTime.Today, esquemaSap, empresaRutas);
                SinCache();
                var resultado = Json(datos, JsonRequestBehavior.AllowGet);
                resultado.MaxJsonLength = MaxJsonLengthBytes;
                return resultado;
            }
            catch (Exception ex)
            {
                Trace.TraceError(
                    "RutasFacturacion.GetData falló para empresa {0}, fecha {1:yyyy-MM-dd}: {2}",
                    empresaRutas,
                    dia,
                    ex);
                return JsonError(
                    500,
                    "No fue posible consultar rutas y facturación. Intenta nuevamente o contacta a IT.");
            }
        }

        // Internos y sustituibles para probar validaciones sin base de datos.
        internal virtual bool TienePermiso()
        {
            return CustomHelper.Permiso(PermisoVer);
        }

        internal virtual Dictionary<string, object> Consultar(
            DateTime dia,
            DateTime hoy,
            string esquemaSap,
            string empresaRutas)
        {
            var datos = new Dictionary<string, object>();
            var menor = dia < hoy ? dia : hoy;
            var mayor = dia > hoy ? dia : hoy;
            var desdeDia = dia.AddDays(-DiasVentana);
            var desdeHoy = hoy.AddDays(-DiasVentana);

            List<Dictionary<string, object>> rutas;
            List<Dictionary<string, object>> pendientesDia;
            List<Dictionary<string, object>> pendientesHoy;
            List<Dictionary<string, object>> documentosEnRuta;

            using (var conexion = new SqlConnection(Cadena("APK66Context")))
            {
                conexion.Open();
                rutas = EjecutarRutas(conexion, "rutas_dia.sql", empresaRutas, dia, null);
                pendientesDia = EjecutarRutas(
                    conexion, "rutas_pendientes.sql", empresaRutas, dia.AddDays(-DiasPendientes), dia);
                pendientesHoy = dia == hoy
                    ? pendientesDia
                    : EjecutarRutas(
                        conexion, "rutas_pendientes.sql", empresaRutas, hoy.AddDays(-DiasPendientes), hoy);
                // Hasta 30 días adelante: una ruta ya planificada también cuenta como ruta asignada.
                documentosEnRuta = EjecutarRutas(
                    conexion,
                    "rutas_documentos.sql",
                    empresaRutas,
                    menor.AddDays(-DiasVentana - 5),
                    mayor.AddDays(DiasMargenDocumento));
                datos["confirmacionMotoristas"] =
                    EjecutarRutas(conexion, "rutas_motoristas.sql", empresaRutas, desdeHoy, hoy);
                datos["cambiosEnvios"] =
                    EjecutarRutas(conexion, "rutas_cambios.sql", empresaRutas, desdeHoy, hoy);
            }

            var sap = new OdbcConnectionStringBuilder(Cadena("HanaOdbc"));
            sap["CS"] = esquemaSap;
            using (var conexion = new OdbcConnection(sap.ConnectionString))
            {
                conexion.Open();

                var lineasFactura = EjecutarSap(conexion, "hana_facturas.sql", desdeDia, dia);
                var encabezados = AgruparFacturas(lineasFactura);
                datos["facturas"] = encabezados
                    .Where(f => Texto(f, "FechaFactura") == Fecha(dia)).ToList();
                datos["facturasParaItems"] = LineasDeDocumentos(
                    lineasFactura, "NumeroFactura", Documentos(rutas, "FACTURA"), CamposLineaFactura);
                datos["facturasEncabezado"] = encabezados;
                datos["facturasEncabezadoHoy"] = dia == hoy
                    ? null
                    : EjecutarSap(conexion, "hana_facturas_encabezado.sql", desdeHoy, hoy);

                var origenes = EjecutarSap(conexion, "hana_facturas_entregas.sql", desdeDia, dia);
                if (dia != hoy)
                {
                    origenes.AddRange(EjecutarSap(conexion, "hana_facturas_entregas.sql", desdeHoy, hoy));
                }
                datos["facturasConRuta"] = FacturasConRuta(documentosEnRuta, origenes);

                var reserva = EjecutarSap(conexion, "hana_reserva.sql", mayor);
                datos["reserva"] = HastaFecha(reserva, "FechaFactura", dia);
                datos["reservaLive"] = HastaFecha(reserva, "FechaFactura", hoy);

                var lineasEntrega = EjecutarSap(conexion, "hana_entregas.sql", desdeDia, dia);
                datos["entregas"] = Proyectar(
                    lineasEntrega.Where(e =>
                        Texto(e, "FechaEntrega") == Fecha(dia) && Texto(e, "EstadoEntrega") == "O"),
                    CamposEntregaAbierta);
                datos["entregasParaItems"] = LineasDeDocumentos(
                    lineasEntrega, "NumeroEntrega", Documentos(rutas, "ENTREGA"), CamposLineaEntrega);

                var abiertas = new HashSet<string>(EjecutarSap(
                        conexion,
                        "hana_entregas_abiertas.sql",
                        menor.AddDays(-DiasPendientes - DiasMargenDocumento))
                    .Select(e => Texto(e, "NumeroEntrega")));
                datos["rutas"] = MarcarSinFacturar(rutas, abiertas);
                datos["rutasPendientesAlDia"] = SoloSinFacturar(pendientesDia, abiertas);
                datos["rutasPendientesLive"] = SoloSinFacturar(pendientesHoy, abiertas);

                var traslados = Documentos(rutas, "TRASLADO");
                datos["trasladosParaItems"] = traslados.Count == 0
                    ? new List<Dictionary<string, object>>()
                    : LineasDeDocumentos(
                        EjecutarSap(conexion, "hana_traslados.sql", desdeDia, dia),
                        "NumeroTraslado",
                        traslados,
                        null);

                // Dato complementario: si falla, el resto del dashboard sigue siendo válido.
                try
                {
                    datos["respaldoCambios"] = EjecutarSap(
                        conexion, "hana_cambios_respaldo.sql", hoy.AddDays(-DiasVentana - 5), hoy);
                    datos["respaldoCambiosError"] = false;
                }
                catch (OdbcException ex)
                {
                    Trace.TraceError("RutasFacturacion: falló el respaldo de cambios y envíos: {0}", ex);
                    datos["respaldoCambios"] = new List<Dictionary<string, object>>();
                    datos["respaldoCambiosError"] = true;
                }
            }

            datos["fechaReferencia"] = Fecha(dia);
            datos["fechaHoy"] = Fecha(hoy);
            return datos;
        }

        internal static List<Dictionary<string, object>> AgruparFacturas(
            IEnumerable<Dictionary<string, object>> lineas)
        {
            return lineas
                .GroupBy(l => Texto(l, "NumeroFactura"))
                .Select(g =>
                {
                    var factura = Proyectar(g.Take(1), CamposEncabezado)[0];
                    factura["Cajas"] = g.Sum(l => Convert.ToDecimal(l["Cajas"] ?? 0, CultureInfo.InvariantCulture));
                    return factura;
                })
                .ToList();
        }

        internal static HashSet<string> Documentos(
            IEnumerable<Dictionary<string, object>> filas,
            string tipo)
        {
            return new HashSet<string>(filas
                .Where(f => EsTipo(f, tipo))
                .Select(f => Texto(f, "NumeroDocumento"))
                .Where(d => d.Length > 0));
        }

        // El navegador solo necesita el detalle de productos de los documentos que van en las rutas del día.
        internal static List<Dictionary<string, object>> LineasDeDocumentos(
            IEnumerable<Dictionary<string, object>> lineas,
            string campo,
            HashSet<string> documentos,
            string[] campos)
        {
            var filtradas = lineas.Where(l => documentos.Contains(Texto(l, campo)));
            return campos == null ? filtradas.ToList() : Proyectar(filtradas, campos);
        }

        // Una factura tiene ruta si viajó ella misma o si viajó la entrega de la que nació.
        internal static List<string> FacturasConRuta(
            IEnumerable<Dictionary<string, object>> documentosEnRuta,
            IEnumerable<Dictionary<string, object>> origenes)
        {
            var filas = documentosEnRuta.ToList();
            var facturas = Documentos(filas, "FACTURA");
            var entregas = Documentos(filas, "ENTREGA");
            foreach (var origen in origenes)
            {
                if (entregas.Contains(Texto(origen, "NumeroEntrega")))
                {
                    facturas.Add(Texto(origen, "NumeroFactura"));
                }
            }
            return facturas.ToList();
        }

        internal static List<Dictionary<string, object>> MarcarSinFacturar(
            List<Dictionary<string, object>> filas,
            HashSet<string> entregasAbiertas)
        {
            foreach (var fila in filas)
            {
                fila["SinFacturar"] = EsTipo(fila, "ENTREGA") &&
                    entregasAbiertas.Contains(Texto(fila, "NumeroDocumento"));
            }
            return filas;
        }

        internal static List<Dictionary<string, object>> SoloSinFacturar(
            List<Dictionary<string, object>> filas,
            HashSet<string> entregasAbiertas)
        {
            return MarcarSinFacturar(filas, entregasAbiertas).Where(f => (bool)f["SinFacturar"]).ToList();
        }

        // Las fechas llegan como texto yyyy-MM-dd, que se ordena igual que la fecha.
        internal static List<Dictionary<string, object>> HastaFecha(
            IEnumerable<Dictionary<string, object>> filas,
            string campo,
            DateTime limite)
        {
            return filas
                .Where(f => string.CompareOrdinal(Texto(f, campo), Fecha(limite)) <= 0)
                .ToList();
        }

        internal static bool TryParseFecha(string valor, DateTime hoy, out DateTime fecha)
        {
            return DateTime.TryParseExact(
                    valor,
                    "yyyy-MM-dd",
                    CultureInfo.InvariantCulture,
                    DateTimeStyles.None,
                    out fecha) &&
                fecha >= FechaMinima &&
                fecha <= hoy.AddYears(1);
        }

        // SAP y Rutas nombran distinto a las empresas: Escocesa es FAES en APK66.
        internal static bool TryGetEmpresa(string empresa, out string esquemaSap, out string empresaRutas)
        {
            switch ((empresa ?? string.Empty).Trim().ToUpperInvariant())
            {
                case "GRACO":
                    esquemaSap = "SBO_GRACO";
                    empresaRutas = "GRACO";
                    return true;

                case "BOLIK":
                    esquemaSap = "SBOBOLIK";
                    empresaRutas = "BOLIK";
                    return true;

                case "ESCOCESA":
                    esquemaSap = "SBOESCOCESA";
                    empresaRutas = "FAES";
                    return true;

                default:
                    esquemaSap = null;
                    empresaRutas = null;
                    return false;
            }
        }

        private List<Dictionary<string, object>> EjecutarRutas(
            SqlConnection conexion,
            string archivo,
            string empresaRutas,
            DateTime desde,
            DateTime? hasta)
        {
            using (var comando = new SqlCommand(LeerSql(archivo), conexion))
            {
                comando.CommandTimeout = CommandTimeoutSeconds;
                comando.Parameters.Add("@empresa", SqlDbType.NVarChar, 15).Value = empresaRutas;
                comando.Parameters.Add(hasta.HasValue ? "@desde" : "@fecha", SqlDbType.Date).Value = desde;
                if (hasta.HasValue)
                {
                    comando.Parameters.Add("@hasta", SqlDbType.Date).Value = hasta.Value;
                }
                return Leer(comando);
            }
        }

        private List<Dictionary<string, object>> EjecutarSap(
            OdbcConnection conexion,
            string archivo,
            params DateTime[] fechas)
        {
            using (var comando = new OdbcCommand(LeerSql(archivo), conexion))
            {
                comando.CommandTimeout = CommandTimeoutSeconds;
                // ODBC usa parámetros posicionales: el orden debe coincidir con los del archivo.
                for (var i = 0; i < fechas.Length; i++)
                {
                    comando.Parameters.Add("@p" + i, OdbcType.VarChar, 10).Value = Fecha(fechas[i]);
                }
                return Leer(comando);
            }
        }

        private static List<Dictionary<string, object>> Leer(DbCommand comando)
        {
            var filas = new List<Dictionary<string, object>>();
            using (var lector = comando.ExecuteReader())
            {
                while (lector.Read())
                {
                    var fila = new Dictionary<string, object>(lector.FieldCount);
                    for (var i = 0; i < lector.FieldCount; i++)
                    {
                        fila[lector.GetName(i)] = lector.IsDBNull(i)
                            ? null
                            : ValorJson(lector.GetValue(i), lector.GetDataTypeName(i));
                    }
                    filas.Add(fila);
                }
            }
            return filas;
        }

        // Json() convierte DateTime y TimeSpan a formatos que el navegador no entiende.
        internal static object ValorJson(object valor, string tipo)
        {
            if (valor is DateTime)
            {
                return ((DateTime)valor).ToString(
                    string.Equals(tipo, "date", StringComparison.OrdinalIgnoreCase)
                        ? "yyyy-MM-dd"
                        : "yyyy-MM-dd HH:mm",
                    CultureInfo.InvariantCulture);
            }
            if (valor is TimeSpan)
            {
                return ((TimeSpan)valor).ToString(@"hh\:mm", CultureInfo.InvariantCulture);
            }
            return valor;
        }

        private static List<Dictionary<string, object>> Proyectar(
            IEnumerable<Dictionary<string, object>> filas,
            string[] campos)
        {
            return filas.Select(f => campos.ToDictionary(c => c, c => f[c])).ToList();
        }

        private static bool EsTipo(Dictionary<string, object> fila, string tipo)
        {
            return string.Equals(Texto(fila, "TipoDocumento"), tipo, StringComparison.OrdinalIgnoreCase);
        }

        private static string Texto(Dictionary<string, object> fila, string campo)
        {
            return (Convert.ToString(fila[campo], CultureInfo.InvariantCulture) ?? string.Empty).Trim();
        }

        private static string Fecha(DateTime fecha)
        {
            return fecha.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        }

        private string LeerSql(string archivo)
        {
            var ruta = Server.MapPath("~/App_Data/RutasFacturacion/" + archivo);
            if (string.IsNullOrWhiteSpace(ruta) || !System.IO.File.Exists(ruta))
            {
                throw new FileNotFoundException("No se encontró una consulta de Rutas vs Facturación.", archivo);
            }
            return System.IO.File.ReadAllText(ruta);
        }

        private static string Cadena(string nombre)
        {
            var conexion = ConfigurationManager.ConnectionStrings[nombre];
            if (conexion == null || string.IsNullOrWhiteSpace(conexion.ConnectionString))
            {
                throw new ConfigurationErrorsException("No se encontró la cadena de conexión " + nombre + ".");
            }
            return conexion.ConnectionString;
        }

        private void SinCache()
        {
            Response.Cache.SetCacheability(HttpCacheability.NoCache);
            Response.Cache.SetNoStore();
        }

        private JsonResult JsonError(int statusCode, string message)
        {
            Response.StatusCode = statusCode;
            Response.TrySkipIisCustomErrors = true;
            return Json(new { error = message }, JsonRequestBehavior.AllowGet);
        }
    }
}
