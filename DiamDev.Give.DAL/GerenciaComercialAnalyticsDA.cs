using System;
using System.Collections.Generic;
using System.Data;
using System.Data.Odbc;
using System.Linq;
using System.Globalization;

namespace DiamDev.Give.DAL
{
    public sealed partial class GerenciaComercialDA
    {
        private static readonly string[] AnalyticsVistas = { "general", "agentes", "clientes", "productos", "producto-agente", "tendencia", "conteos" };
        private const string AnalyticsVendedoresExcluidos = "('OTROS','EMPLEADOS')";

        // AlcanceTotal solo afecta a Analytics. Las consultas operativas siguen usando ValidarEmpresa, PermisoSap y ConsultaHana.
        public bool AlcanceTotal { get; private set; }

        public void ValidarEmpresaAnalytics(string empresa)
        {
            if (!AlcanceTotal) { ValidarEmpresa(empresa); return; }
            if (!string.IsNullOrEmpty(empresa) && !EmpresaIds.ContainsKey(empresa)) throw new ArgumentException("Empresa inválida.");
        }

        public void ValidarAgenteAnalytics(string empresa, string agente)
        {
            if (!AlcanceTotal) { ValidarAgente(empresa, agente, true); return; }
            ValidarEmpresaAnalytics(empresa);
            if (string.IsNullOrWhiteSpace(agente)) return;
            int separador = agente.IndexOf('|'), codigo;
            string empresaAgente = separador < 0 ? "" : agente.Substring(0, separador);
            if (!EmpresaIds.ContainsKey(empresaAgente) || (!string.IsNullOrEmpty(empresa) && empresa != empresaAgente) ||
                !int.TryParse(agente.Substring(separador + 1), NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out codigo))
                throw new ArgumentException("Agente inválido.");
        }

        private IEnumerable<string> EmpresasAnalytics(string empresa)
        {
            if (!AlcanceTotal) return SeleccionarEmpresas(empresa);
            ValidarEmpresaAnalytics(empresa);
            return string.IsNullOrEmpty(empresa) ? Empresas : new[] { empresa };
        }

        private DataTable ConsultaAnalytics(string sql, OdbcParameter[] parametros = null)
        {
            return AlcanceTotal ? HanaHelper.EjecutarConsulta(sql, parametros) : ConsultaHana(sql, parametros);
        }

        // Selector de agentes para quien consulta el total: vendedores de SAP, con las exclusiones del Analytics original.
        public DataTable AnalyticsAgentes()
        {
            if (!AlcanceTotal) throw new UnauthorizedAccessException("No tiene permiso para consultar todos los agentes.");
            string union = string.Join(" UNION ALL ", Empresas.Select(e => "SELECT '" + e + "' AS \"company\", S.\"SlpCode\" AS \"agentCode\", S.\"SlpName\" AS \"agent\" FROM " + Schema(e) + ".\"OSLP\" S WHERE S.\"SlpName\" NOT IN " + AnalyticsVendedoresExcluidos));
            return ConsultaAnalytics("SELECT * FROM (" + union + ") X ORDER BY X.\"agent\", X.\"company\", X.\"agentCode\"");
        }

        public DataTable AnalyticsFamiliasPtBolik()
        {
            ValidarEmpresaAnalytics("BOLIK");
            string schema = Schema("BOLIK");
            return ConsultaAnalytics("SELECT G.\"ItmsGrpCod\" AS \"code\", G.\"ItmsGrpNam\" AS \"name\" FROM " + schema + ".\"OITB\" G WHERE UPPER(G.\"ItmsGrpNam\") LIKE 'PT%' AND EXISTS (SELECT 1 FROM " + schema + ".\"OITM\" I WHERE I.\"ItmsGrpCod\"=G.\"ItmsGrpCod\") ORDER BY G.\"ItmsGrpNam\"");
        }

        private static string AnalyticsPatron(string cliente)
        {
            return "%" + (cliente ?? "").Trim().ToUpperInvariant().Replace("\\","\\\\").Replace("%","\\%").Replace("_","\\_") + "%";
        }

        private static string AnalyticsPatronNumero(string buscar)
        {
            decimal numero;
            string texto=(buscar ?? "").Trim();
            if(decimal.TryParse(texto,NumberStyles.AllowLeadingSign | NumberStyles.AllowDecimalPoint,CultureInfo.InvariantCulture,out numero))
                texto=numero.ToString("0.############################",CultureInfo.InvariantCulture);
            return AnalyticsPatron(texto);
        }

        private static string AnalyticsBusqueda(string vista)
        {
            var campos = new List<string> { "company", "previous", "current", "diff", "growth", "participation" };
            switch (vista) {
                case "general": campos.AddRange(new[] { "type", "rank" }); break;
                case "agentes": campos.AddRange(new[] { "agent", "agentCode", "indicator" }); break;
                case "clientes":
                case "productos":
                case "producto-agente":
                    campos.AddRange(new[] { "code", "name", "qtyPrevious", "qtyCurrent" });
                    if (vista == "clientes") campos.Add("unit");
                    if (vista != "productos") campos.Add("agent");
                    break;
                default: campos.AddRange(new[] { "monthKey", "month" }); break;
            }
            // Solo columnas de negocio conocidas; no se busca en claves internas ni metadatos de paginación.
            var numericos = new[] { "previous", "current", "diff", "growth", "participation", "rank", "qtyPrevious", "qtyCurrent", "month" };
            return "(" + string.Join(" OR ", campos.Select(c => "UPPER(COALESCE(TO_NVARCHAR(" + (c == "company" ? "CASE WHEN G.\"company\"='FAES' THEN 'FAES / ESCOCESA' ELSE G.\"company\" END" : "G.\"" + c + "\"") + "),'')) LIKE B.\"" + (numericos.Contains(c) ? "Numero" : "Termino") + "\" ESCAPE '\\'")) + ")";
        }

        /// <summary>
        /// Ventas netas con los mismos criterios de K66-Analytics-Agentes-03 (backend/src/sql.js): facturas menos notas
        /// de crédito de artículos, LineTotal en moneda local sin importar la moneda del documento, sin CL0149, OTROS ni EMPLEADOS.
        /// Con menores, agrega a la página las filas de menor venta mayor a cero (lowRank), sin otra consulta; en productos omite las bonificaciones.
        /// </summary>
        public DataTable Analytics(Filtro f, string vista, string agente = "", string cliente = "", string codigo = "", string producto = "", string orden = "current", bool descendente = true, IList<int> familias = null, bool soloTotal = false, int menores = 0)
        {
            ValidarAgenteAnalytics(f.Empresa,agente);
            if (!AnalyticsVistas.Contains(vista)) throw new ArgumentException("Vista inválida.");
            if (familias != null && (f.Empresa != "BOLIK" || familias.Count == 0 || familias.Count > 100 || familias.Any(c => c < 0))) throw new ArgumentException("Seleccione familias válidas de BOLIK.");
            bool vistaProductos = vista == "productos" || vista == "producto-agente";
            // Los productos se filtran por cliente y los clientes por producto sobre las líneas, antes de agrupar.
            bool filtrarCliente = vistaProductos && !string.IsNullOrWhiteSpace(cliente);
            bool filtrarProducto = vista == "clientes" && !string.IsNullOrWhiteSpace(producto);
            string[] camposLinea = filtrarCliente ? new[] { "clientCode", "clientName" } : filtrarProducto ? new[] { "code", "name" } : new string[0];
            bool filtrarAgente = !string.IsNullOrWhiteSpace(agente);
            string filtroFamilias = familias == null ? "" : " AND I.\"ItmsGrpCod\" IN (" + string.Join(",", familias.Select(c => "?")) + ")";
            var movimientos = new List<string>();
            foreach (string empresa in EmpresasAnalytics(f.Empresa))
            foreach (bool credito in new[] { false, true })
            {
                string s = Schema(empresa), h = credito ? "ORIN" : "OINV", l = credito ? "RIN1" : "INV1", signo = credito ? "-" : "";
                movimientos.Add("SELECT '" + empresa + "' AS \"company\", TO_NVARCHAR(H.\"SlpCode\") AS \"agentCode\", '" + empresa + "|' || TO_NVARCHAR(H.\"SlpCode\") AS \"agentKey\", S.\"SlpName\" AS \"agent\"," +
                    " H.\"CardCode\" AS \"clientCode\", H.\"CardName\" AS \"clientName\", L.\"ItemCode\" AS \"code\", COALESCE(I.\"ItemName\",L.\"Dscription\") AS \"name\"," +
                    " COALESCE(NULLIF(L.\"unitMsr\",''),I.\"InvntryUom\",'SIN UNIDAD') AS \"unit\", CASE WHEN H.\"CardCode\" LIKE 'CL%' THEN 'LOCAL' ELSE 'EXPORTACION' END AS \"type\"," +
                    " H.\"DocDate\" AS \"date\", " + signo + "L.\"LineTotal\" AS \"amount\", " + signo + "L.\"Quantity\" AS \"qty\"" +
                    " FROM " + s + ".\"" + h + "\" H JOIN " + s + ".\"" + l + "\" L ON H.\"DocEntry\"=L.\"DocEntry\" JOIN " + s + ".\"OSLP\" S ON H.\"SlpCode\"=S.\"SlpCode\" LEFT JOIN " + s + ".\"OITM\" I ON L.\"ItemCode\"=I.\"ItemCode\" CROSS JOIN P" +
                    " WHERE " + (AlcanceTotal ? "" : PermisoSap(empresa,"H.\"SlpCode\"") + " AND ") + "H.\"CANCELED\"='N' AND H.\"DocType\"='I'" +
                    " AND H.\"CardCode\"<>'CL0149' AND S.\"SlpName\" NOT IN " + AnalyticsVendedoresExcluidos +
                    " AND (H.\"DocDate\" BETWEEN P.\"From\" AND P.\"To\" OR H.\"DocDate\" BETWEEN P.\"BeforeFrom\" AND P.\"BeforeTo\")" + filtroFamilias);
            }
            // BaseVentas es la base de participación (con cliente o producto y familias, antes del agente); V contiene lo que se agrupa.
            string cte = "WITH P AS (SELECT CAST(? AS DATE) AS \"From\", CAST(? AS DATE) AS \"To\", CAST(? AS DATE) AS \"BeforeFrom\", CAST(? AS DATE) AS \"BeforeTo\" FROM DUMMY), M AS (" + string.Join(" UNION ALL ", movimientos) + ")," +
                " BaseVentas AS (SELECT M.*, CASE WHEN M.\"date\" BETWEEN P.\"From\" AND P.\"To\" THEN M.\"amount\" ELSE 0 END AS \"current\", CASE WHEN M.\"date\" BETWEEN P.\"BeforeFrom\" AND P.\"BeforeTo\" THEN M.\"amount\" ELSE 0 END AS \"previous\"," +
                " CASE WHEN M.\"date\" BETWEEN P.\"From\" AND P.\"To\" THEN M.\"qty\" ELSE 0 END AS \"qtyCurrent\", CASE WHEN M.\"date\" BETWEEN P.\"BeforeFrom\" AND P.\"BeforeTo\" THEN M.\"qty\" ELSE 0 END AS \"qtyPrevious\"," +
                " MONTH(CASE WHEN M.\"date\" BETWEEN P.\"From\" AND P.\"To\" THEN M.\"date\" ELSE ADD_YEARS(M.\"date\",1) END) AS \"month\", TO_VARCHAR(CASE WHEN M.\"date\" BETWEEN P.\"From\" AND P.\"To\" THEN M.\"date\" ELSE ADD_YEARS(M.\"date\",1) END,'YYYY-MM') AS \"monthKey\"" +
                " FROM M CROSS JOIN P" + (camposLinea.Length > 0 ? " WHERE " + string.Join(" OR ", camposLinea.Select(c => "UPPER(COALESCE(M.\"" + c + "\",'')) LIKE ? ESCAPE '\\'")) : "") + ")," +
                " V AS (SELECT * FROM BaseVentas" + (filtrarAgente ? " WHERE \"agentKey\"=?" : "") + ")";
            const string claveAgente = "CASE WHEN COUNT(DISTINCT \"agentKey\")=1 THEN MAX(\"agentKey\") ELSE NULL END AS \"agentKey\"";
            string dims, select, cantidades = "SUM(\"qtyCurrent\") AS \"qtyCurrent\", SUM(\"qtyPrevious\") AS \"qtyPrevious\"";
            switch (vista) {
                case "general": dims = select = "\"company\",\"type\""; break;
                case "agentes":
                    dims = "\"company\",\"agent\"";
                    select = dims + "," + claveAgente + ",CASE WHEN COUNT(DISTINCT \"agentKey\")=1 THEN MAX(\"agentCode\") ELSE NULL END AS \"agentCode\"";
                    break;
                case "clientes":
                    dims = "\"company\",\"clientCode\"";
                    select = "\"company\",\"clientCode\" AS \"code\",MAX(\"clientName\") AS \"name\",CASE WHEN MIN(\"agent\")=MAX(\"agent\") THEN MAX(\"agent\") ELSE 'VARIOS AGENTES' END AS \"agent\",CASE WHEN COUNT(DISTINCT \"unit\")=1 THEN MAX(\"unit\") ELSE 'UNIDADES MIXTAS' END AS \"unit\"";
                    cantidades = "CASE WHEN COUNT(DISTINCT \"unit\")=1 THEN SUM(\"qtyCurrent\") ELSE NULL END AS \"qtyCurrent\", CASE WHEN COUNT(DISTINCT \"unit\")=1 THEN SUM(\"qtyPrevious\") ELSE NULL END AS \"qtyPrevious\"";
                    break;
                case "productos": dims = "\"company\",\"code\""; select = dims + ",MAX(\"name\") AS \"name\""; break;
                case "producto-agente": dims = "\"company\",\"code\",\"agent\""; select = dims + ",MAX(\"name\") AS \"name\"," + claveAgente; break;
                case "tendencia": dims = select = "\"company\",\"monthKey\",\"month\""; break;
                default: dims = select = "\"company\""; break;
            }
            var ps = new List<OdbcParameter> {
                new OdbcParameter("from",OdbcType.Date){Value=f.Desde.Date}, new OdbcParameter("to",OdbcType.Date){Value=f.Hasta.Date},
                new OdbcParameter("beforeFrom",OdbcType.Date){Value=f.Desde.AddYears(-1).Date}, new OdbcParameter("beforeTo",OdbcType.Date){Value=f.Hasta.AddYears(-1).Date}
            };
            // ODBC usa posiciones: fechas, familias de cada movimiento, cliente o producto y finalmente agente.
            if (familias != null) foreach (string movimiento in movimientos) foreach (int familia in familias)
                ps.Add(new OdbcParameter("familia", OdbcType.Int) { Value = familia });
            foreach (string campo in camposLinea)
                ps.Add(new OdbcParameter(filtrarCliente ? campo : "line_" + campo, OdbcType.NVarChar) { Value = AnalyticsPatron(filtrarCliente ? cliente : producto) });
            if (filtrarAgente) ps.Add(new OdbcParameter("agent",OdbcType.NVarChar){Value=agente});
            if (vista == "conteos") {
                // Resumen cuenta los grupos de ambos períodos; el perfil solo los que tienen venta neta actual, como el original.
                string conVenta = filtrarAgente ? " HAVING SUM(\"current\")<>0" : "";
                return ConsultaAnalytics(cte + " SELECT X.\"company\", SUM(X.\"clients\") AS \"clients\", SUM(X.\"products\") AS \"products\" FROM (" +
                    "SELECT \"company\",1 AS \"clients\",0 AS \"products\" FROM V GROUP BY \"company\",\"clientCode\"" + conVenta +
                    " UNION ALL SELECT \"company\",0 AS \"clients\",1 AS \"products\" FROM V GROUP BY \"company\",\"code\"" + conVenta + ") X GROUP BY X.\"company\"", ps.ToArray());
            }
            string agregado = "SELECT " + select + ", SUM(\"current\") AS \"current\", SUM(\"previous\") AS \"previous\", " + cantidades + " FROM V GROUP BY " + dims;
            string campoNombre = new[] { "clientes","productos","producto-agente" }.Contains(vista) ? "G.\"name\"" : vista == "agentes" ? "G.\"agent\"" : "G.\"company\"";
            string campoCodigo = new[] { "clientes","productos","producto-agente" }.Contains(vista) ? "G.\"code\"" : "G.\"company\"";
            cte += ", Busqueda AS (SELECT CAST(? AS NVARCHAR(402)) AS \"Termino\", CAST(? AS NVARCHAR(402)) AS \"Numero\" FROM DUMMY)";
            ps.Add(new OdbcParameter("search",OdbcType.NVarChar){Value=AnalyticsPatron(f.Buscar)});
            ps.Add(new OdbcParameter("searchNumber",OdbcType.NVarChar){Value=AnalyticsPatronNumero(f.Buscar)});
            ps.Add(new OdbcParameter("client",OdbcType.NVarChar){Value=vistaProductos ? "%" : AnalyticsPatron(cliente)});
            ps.Add(new OdbcParameter("code",OdbcType.NVarChar){Value=AnalyticsPatron(codigo)});
            ps.Add(new OdbcParameter("product",OdbcType.NVarChar){Value=vista == "clientes" ? "%" : AnalyticsPatron(producto)});
            string orderColumn = new[] { "current","previous","qtyCurrent","qtyPrevious","company","diff","growth","participation","name","code","agent","unit","type","month","rank","indicator" }.Contains(orden) ? orden : "current";
            // Los identificadores de orden se limitan también a columnas presentes en cada dimensión.
            if (!new[] {"current","previous","qtyCurrent","qtyPrevious","diff","growth","participation","rank","indicator","company"}.Contains(orderColumn) && !select.Contains("\"" + orderColumn + "\"")) orderColumn = "current";
            string estable = vista=="general" ? "\"company\",\"type\"" : vista=="agentes" ? "\"company\",\"agent\"" : vista=="clientes" || vista=="productos" ? "\"company\",\"code\"" : vista=="producto-agente" ? "\"company\",\"code\",\"agent\"" : "\"company\",\"monthKey\",\"month\"";
            // "_" admite BONIFICACION y BONIFICACIÓN. Solo afecta a lowRank: la página, los totales y el Excel las conservan.
            string esMenor = "ROUND(\"current\",2)>0" + (vistaProductos ? " AND UPPER(COALESCE(\"name\",'')) NOT LIKE 'BONIFICACI_N%'" : "");
            string sql = cte + ", BaseTotal AS (SELECT SUM(\"current\") AS \"baseCurrent\" FROM BaseVentas), G0 AS (" + agregado + ")," +
                " G AS (SELECT G0.*, \"current\"-\"previous\" AS \"diff\", CASE WHEN \"previous\"=0 THEN NULL ELSE 100*(\"current\"-\"previous\")/\"previous\" END AS \"growth\", CASE WHEN \"baseCurrent\"=0 THEN NULL ELSE 100*\"current\"/\"baseCurrent\" END AS \"participation\"," +
                " CASE WHEN \"current\">\"previous\" THEN 'SUBE' WHEN \"current\"<\"previous\" THEN 'BAJA' ELSE 'IGUAL' END AS \"indicator\", ROW_NUMBER() OVER(ORDER BY \"current\" DESC," + estable + ") AS \"rank\" FROM G0 CROSS JOIN BaseTotal)," +
                " R AS (SELECT G.*,COUNT(*) OVER() AS \"total\",ROW_NUMBER() OVER(ORDER BY G.\"" + orderColumn + "\" " + (descendente ? "DESC" : "ASC") + ",G.\"rank\") AS \"rowNumber\"" + (menores > 0 ? ",ROW_NUMBER() OVER(ORDER BY CASE WHEN " + esMenor + " THEN 0 ELSE 1 END,G.\"current\",G.\"rank\" DESC) AS \"lowRank\"" : "") + " FROM G CROSS JOIN Busqueda B WHERE " + AnalyticsBusqueda(vista) + " AND UPPER(COALESCE(" + campoNombre + ",'') || ' ' || COALESCE(" + campoCodigo + ",'')) LIKE ? ESCAPE '\\' AND UPPER(COALESCE(" + campoCodigo + ",'')) LIKE ? ESCAPE '\\' AND UPPER(COALESCE(" + campoNombre + ",'')) LIKE ? ESCAPE '\\')";
            if (soloTotal) {
                return ConsultaAnalytics(sql + " SELECT COUNT(*) AS \"total\" FROM R",ps.ToArray());
            }
            ps.Add(new OdbcParameter("offset",OdbcType.Int){Value=(f.Pagina-1)*f.Tamano});
            ps.Add(new OdbcParameter("end",OdbcType.Int){Value=f.Pagina*f.Tamano});
            if (menores > 0) ps.Add(new OdbcParameter("low",OdbcType.Int){Value=menores});
            return ConsultaAnalytics(sql + " SELECT * FROM R WHERE (\"rowNumber\">? AND \"rowNumber\"<=?)" + (menores > 0 ? " OR (\"lowRank\"<=? AND " + esMenor + ")" : "") + " ORDER BY \"rowNumber\"", ps.ToArray());
        }
    }
}
