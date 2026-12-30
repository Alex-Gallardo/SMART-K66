using System;
using System.Collections.Generic;
using System.Configuration;
using System.Data.Odbc;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Web;
using System.Web.Mvc;
using System.Web.SessionState;
using DiamDev.Give.UI.App_Start;

namespace DiamDev.Give.UI.Controllers
{
    /// <summary>
    /// Status MP: papel para vasos, pedido a proveedor y producción (SAP B1 + BEAS).
    /// Solo Graco: el grupo 158 (PT VASOS PAPEL) y los códigos de bobina de la página
    /// existen únicamente en SBO_GRACO.
    /// La sesión es de solo lectura para que las nueve consultas de la página corran en
    /// paralelo; con la sesión normal ASP.NET las atendería una por una.
    /// </summary>
    [StatusMPPermiso("Control.Dashboards.Ver_dashboard_StatusMP")]
    [SessionState(SessionStateBehavior.ReadOnly)]
    public class StatusMPController : Controller
    {
        private const string CompanySchema = "SBO_GRACO";
        private const int GrupoVasosPapel = 158;
        private const int MaxRangeDays = 1827;
        private const int CommandTimeoutSeconds = 120;
        private const int MaxJsonLengthBytes = 50 * 1024 * 1024;

        public ActionResult Index()
        {
            return View();
        }

        [HttpGet]
        public JsonResult GetComprasMP(string from, string to)
        {
            return ConsultarRango("ordenes_compra_mp.sql", from, to);
        }

        [HttpGet]
        public JsonResult GetLeadTimeMP(string from, string to)
        {
            return ConsultarRango("leadtime_realizado_mp.sql", from, to);
        }

        [HttpGet]
        public JsonResult GetConsumoPT(string from, string to)
        {
            return ConsultarRango("consumo_pt_vasos_papel.sql", from, to);
        }

        [HttpGet]
        public JsonResult GetStockMP()
        {
            return Consultar("stock_bobinas_papel.sql", null, null, null);
        }

        [HttpGet]
        public JsonResult GetConsumoMP()
        {
            return Consultar("consumo_general_cadena.sql", null, null, SoloCadenaDePapel);
        }

        [HttpGet]
        public JsonResult GetStockPT()
        {
            return Consultar("stock_pt_vasos_papel.sql", null, null, null);
        }

        [HttpGet]
        public JsonResult GetConsumoClientePT()
        {
            return Consultar("consumo_cliente_pt.sql", null, null, null);
        }

        [HttpGet]
        public JsonResult GetPedidosPT()
        {
            return Consultar("pedidos_pendientes_pt.sql", null, null, null);
        }

        [HttpGet]
        public JsonResult GetProdAbiertaPT()
        {
            return Consultar("produccion_abierta_pt.sql", null, null, null);
        }

        private JsonResult ConsultarRango(string sqlFile, string from, string to)
        {
            DateTime fromDate;
            DateTime toDate;
            if (!TryParseDateRange(from, to, out fromDate, out toDate))
            {
                return JsonError(
                    400,
                    "Las fechas deben usar el formato yyyy-MM-dd, el inicio no puede ser posterior al fin y el rango máximo es de cinco años.");
            }

            return Consultar(sqlFile, fromDate, toDate, null);
        }

        private JsonResult Consultar(
            string sqlFile,
            DateTime? fromDate,
            DateTime? toDate,
            Func<List<Dictionary<string, object>>, List<Dictionary<string, object>>> transform)
        {
            try
            {
                var connectionSetting = ConfigurationManager.ConnectionStrings["HanaOdbc"];
                if (connectionSetting == null ||
                    string.IsNullOrWhiteSpace(connectionSetting.ConnectionString))
                {
                    throw new ConfigurationErrorsException(
                        "No se encontró la cadena de conexión HanaOdbc.");
                }

                var connectionBuilder = new OdbcConnectionStringBuilder(
                    connectionSetting.ConnectionString);
                connectionBuilder["CS"] = CompanySchema;

                var sqlPath = Server.MapPath("~/App_Data/StatusMP/" + sqlFile);
                if (string.IsNullOrWhiteSpace(sqlPath) || !System.IO.File.Exists(sqlPath))
                {
                    throw new FileNotFoundException(
                        "No se encontró una consulta de Status MP.", sqlPath);
                }

                var rows = ExecuteQuery(
                    connectionBuilder.ConnectionString,
                    System.IO.File.ReadAllText(sqlPath),
                    fromDate,
                    toDate);
                if (transform != null) rows = transform(rows);

                NoCache();
                var result = Json(new { rows = rows }, JsonRequestBehavior.AllowGet);
                result.MaxJsonLength = MaxJsonLengthBytes;
                return result;
            }
            catch (Exception ex)
            {
                Trace.TraceError(
                    "StatusMP: falló {0}, rango {1:yyyy-MM-dd}..{2:yyyy-MM-dd}: {3}",
                    sqlFile, fromDate, toDate, ex);
                return JsonError(
                    500,
                    "No fue posible consultar SAP. Intenta nuevamente o contacta a IT.");
            }
        }

        private static List<Dictionary<string, object>> ExecuteQuery(
            string connectionString,
            string sql,
            DateTime? fromDate,
            DateTime? toDate)
        {
            var rows = new List<Dictionary<string, object>>();

            using (var connection = new OdbcConnection(connectionString))
            {
                connection.Open();

                using (var command = new OdbcCommand(sql, connection))
                {
                    command.CommandTimeout = CommandTimeoutSeconds;

                    // ODBC usa parámetros posicionales: los dos signos ? del archivo.
                    if (fromDate.HasValue && toDate.HasValue)
                    {
                        command.Parameters.Add("@p1", OdbcType.VarChar, 10).Value =
                            fromDate.Value.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
                        command.Parameters.Add("@p2", OdbcType.VarChar, 10).Value =
                            toDate.Value.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
                    }

                    using (var reader = command.ExecuteReader())
                    {
                        while (reader.Read())
                        {
                            var row = new Dictionary<string, object>(
                                StringComparer.OrdinalIgnoreCase);

                            for (var i = 0; i < reader.FieldCount; i++)
                            {
                                var value = reader.IsDBNull(i) ? null : reader.GetValue(i);
                                row[reader.GetName(i)] = value is DateTime
                                    ? ((DateTime)value).ToString(
                                        "yyyy-MM-dd", CultureInfo.InvariantCulture)
                                    : value;
                            }

                            rows.Add(row);
                        }
                    }
                }
            }

            return rows;
        }

        /// <summary>
        /// Deja solo las órdenes de artículos a los que llega alguna bobina de papel, en
        /// cualquier nivel, y las de vasos de papel. Conserva todas las filas de cada
        /// artículo porque su producción se suma por orden; así la página calcula lo mismo
        /// que con el consumo completo de la empresa, con una respuesta mucho menor.
        /// </summary>
        internal static List<Dictionary<string, object>> SoloCadenaDePapel(
            List<Dictionary<string, object>> rows)
        {
            var producidosPorComponente = new Dictionary<string, HashSet<string>>(StringComparer.Ordinal);
            var porVisitar = new Queue<string>();
            var visitados = new HashSet<string>(StringComparer.Ordinal);

            foreach (var row in rows)
            {
                var componente = Texto(row, "Componente");
                HashSet<string> producidos;
                if (!producidosPorComponente.TryGetValue(componente, out producidos))
                {
                    producidos = new HashSet<string>(StringComparer.Ordinal);
                    producidosPorComponente.Add(componente, producidos);
                }
                producidos.Add(Texto(row, "ItemProducido"));

                if (Entero(row, "EsBobinaPapel") == 1 && visitados.Add(componente))
                    porVisitar.Enqueue(componente);
            }

            var alcanzados = new HashSet<string>(StringComparer.Ordinal);
            while (porVisitar.Count > 0)
            {
                HashSet<string> producidos;
                if (!producidosPorComponente.TryGetValue(porVisitar.Dequeue(), out producidos))
                    continue;
                foreach (var producido in producidos)
                {
                    alcanzados.Add(producido);
                    if (visitados.Add(producido)) porVisitar.Enqueue(producido);
                }
            }

            var cadena = rows
                .Where(row => alcanzados.Contains(Texto(row, "ItemProducido")) ||
                              Entero(row, "GrupoProducido") == GrupoVasosPapel)
                .ToList();
            foreach (var row in cadena)
            {
                row.Remove("EsBobinaPapel");
                row.Remove("GrupoProducido");
            }
            return cadena;
        }

        private static string Texto(Dictionary<string, object> row, string key)
        {
            object value;
            return row.TryGetValue(key, out value) && value != null
                ? Convert.ToString(value, CultureInfo.InvariantCulture)
                : string.Empty;
        }

        private static int Entero(Dictionary<string, object> row, string key)
        {
            object value;
            return row.TryGetValue(key, out value) && value != null
                ? Convert.ToInt32(value, CultureInfo.InvariantCulture)
                : 0;
        }

        private static bool TryParseDateRange(
            string from,
            string to,
            out DateTime fromDate,
            out DateTime toDate)
        {
            var validFrom = DateTime.TryParseExact(
                from, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out fromDate);
            var validTo = DateTime.TryParseExact(
                to, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out toDate);

            return validFrom && validTo && fromDate <= toDate &&
                   (toDate - fromDate).TotalDays < MaxRangeDays;
        }

        private void NoCache()
        {
            Response.Cache.SetCacheability(HttpCacheability.NoCache);
            Response.Cache.SetNoStore();
        }

        private JsonResult JsonError(int statusCode, string message)
        {
            Response.StatusCode = statusCode;
            Response.TrySkipIisCustomErrors = true;
            NoCache();
            return Json(new { error = message }, JsonRequestBehavior.AllowGet);
        }
    }
}
