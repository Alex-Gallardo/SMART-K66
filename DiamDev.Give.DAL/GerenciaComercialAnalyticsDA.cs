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
        private static readonly string[] AnalyticsVistas = { "general", "agentes", "clientes", "productos", "producto-agente", "tendencia", "conteos", "clientes-ranking" };


        public DataTable AnalyticsFamiliasPtBolik()
        {
            ValidarEmpresa("BOLIK");
            string schema = Schema("BOLIK");
            return ConsultaHana("SELECT G.\"ItmsGrpCod\" AS \"code\", G.\"ItmsGrpNam\" AS \"name\" FROM " + schema + ".\"OITB\" G WHERE UPPER(G.\"ItmsGrpNam\") LIKE 'PT%' AND EXISTS (SELECT 1 FROM " + schema + ".\"OITM\" I WHERE I.\"ItmsGrpCod\"=G.\"ItmsGrpCod\") ORDER BY G.\"ItmsGrpNam\"");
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
                    campos.AddRange(new[] { "code", "name", "unit", "qtyPrevious", "qtyCurrent" });
                    if (vista != "productos") campos.Add("agent");
                    break;
                case "clientes-ranking": campos.AddRange(new[] { "code", "name", "agent" }); break;
                default: campos.AddRange(new[] { "monthKey", "month" }); break;
            }
            // Solo columnas de negocio conocidas; no se busca en claves internas ni metadatos de paginación.
            var numericos = new[] { "previous", "current", "diff", "growth", "participation", "rank", "qtyPrevious", "qtyCurrent", "month" };
            return "(" + string.Join(" OR ", campos.Select(c => "UPPER(COALESCE(TO_NVARCHAR(G.\"" + c + "\"),'')) LIKE B.\"" + (numericos.Contains(c) ? "Numero" : "Termino") + "\" ESCAPE '\\'")) + ")";
        }

        private static string AnalyticsConteos(bool soloLocal)
        {
            const string agrupar = " FROM V GROUP BY \"company\"";
            if (soloLocal)
                // Como el Resumen original, un grupo por código en cualquiera de los dos períodos.
                // COUNT DISTINCT omite NULL, pero GROUP BY conserva su grupo cuando existe.
                return "SELECT \"company\", COUNT(DISTINCT \"clientCode\")+MAX(CASE WHEN \"clientCode\" IS NULL THEN 1 ELSE 0 END) AS \"clients\"," +
                    "COUNT(DISTINCT \"code\")+MAX(CASE WHEN \"code\" IS NULL THEN 1 ELSE 0 END) AS \"products\"" + agrupar;

            return "SELECT \"company\",COUNT(DISTINCT CASE WHEN \"current\"<>0 THEN \"clientCode\" END) AS \"clients\"," +
                "COUNT(DISTINCT CASE WHEN \"current\"<>0 THEN \"code\" END) AS \"products\"" + agrupar;
        }

        public DataTable Analytics(Filtro f, string vista, string agente = "", string cliente = "", string codigo = "", string producto = "", string orden = "current", bool descendente = true, bool origen = false, IList<int> familias = null, bool soloTotal = false, bool soloLocal = false)
        {
            ValidarAgente(f.Empresa,agente,true);
            if (!AnalyticsVistas.Contains(vista)) throw new ArgumentException("Vista inválida.");
            if (familias != null && (f.Empresa != "BOLIK" || familias.Count == 0 || familias.Count > 100 || familias.Any(c => c < 0))) throw new ArgumentException("Seleccione familias válidas de BOLIK.");
            if (soloLocal && f.Moneda != "GTQ") throw new ArgumentException("El resumen LOCAL se expresa en GTQ.");
            bool vistaProductos = vista == "productos" || vista == "producto-agente";
            bool filtrarCliente = vistaProductos && !string.IsNullOrWhiteSpace(cliente);
            string filtroFamilias = familias == null ? "" : " AND I.\"ItmsGrpCod\" IN (" + string.Join(",", familias.Select(c => "?")) + ")";
            // LOCAL es una clasificación comercial; LineTotal ya contiene el importe en moneda local SAP.
            string importe = soloLocal ? "L.\"LineTotal\"" : "CASE WHEN P.\"Currency\"='USD' THEN L.\"TotalFrgn\" ELSE L.\"LineTotal\" END";
            string filtroComercial = soloLocal ? " AND H.\"CardCode\" LIKE 'CL%'" : " AND CASE WHEN H.\"DocCur\" IN ('Q','QTZ','GTQ') THEN 'GTQ' ELSE H.\"DocCur\" END=P.\"Currency\"";
            // El resumen reproduce los criterios comerciales del SQL original, sin ampliar el alcance del usuario.
            string filtroArticulo = soloLocal ? "" : " AND COALESCE(L.\"ItemCode\",'')<>''";
            string filtroExclusiones = soloLocal
                ? " AND H.\"CardCode\"<>'CL0149' AND S.\"SlpName\" NOT IN ('OTROS','EMPLEADOS')"
                : (origen ? " AND H.\"CardCode\"<>'CL0149' AND COALESCE(S.\"SlpName\",'') NOT IN ('OTROS','EMPLEADOS')" : "");
            var movimientos = new List<string>();
            foreach (string empresa in SeleccionarEmpresas(f.Empresa))
            foreach (bool credito in new[] { false, true })
            {
                string s = Schema(empresa), h = credito ? "ORIN" : "OINV", l = credito ? "RIN1" : "INV1", signo = credito ? "-1" : "1";
                movimientos.Add("SELECT '" + empresa + "' AS \"company\", TO_NVARCHAR(COALESCE(H.\"SlpCode\",-1)) AS \"agentCode\", '" + empresa + "|' || TO_NVARCHAR(COALESCE(H.\"SlpCode\",-1)) AS \"agentKey\", COALESCE(S.\"SlpName\",'Sin agente') AS \"agent\", H.\"CardCode\" AS \"clientCode\", H.\"CardName\" AS \"clientName\", L.\"ItemCode\" AS \"code\", COALESCE(I.\"ItemName\",L.\"Dscription\") AS \"name\", COALESCE(NULLIF(TRIM(L.\"unitMsr\"),''),'Sin unidad') AS \"unit\", CASE WHEN H.\"CardCode\" LIKE 'CL%' THEN 'LOCAL' ELSE 'EXPORTACION' END AS \"type\", H.\"DocDate\" AS \"date\", " + signo + "*" + importe + " AS \"amount\", " + signo + "*L.\"Quantity\" AS \"qty\" FROM " + s + ".\"" + h + "\" H JOIN " + s + ".\"" + l + "\" L ON H.\"DocEntry\"=L.\"DocEntry\"" + (soloLocal ? " JOIN " : " LEFT JOIN ") + s + ".\"OSLP\" S ON H.\"SlpCode\"=S.\"SlpCode\" LEFT JOIN " + s + ".\"OITM\" I ON L.\"ItemCode\"=I.\"ItemCode\" CROSS JOIN P WHERE " + PermisoSap(empresa,"H.\"SlpCode\"") + " AND H.\"CANCELED\"='N' AND H.\"DocType\"='I'" + filtroArticulo + " AND (H.\"DocDate\" BETWEEN P.\"From\" AND P.\"To\" OR H.\"DocDate\" BETWEEN P.\"BeforeFrom\" AND P.\"BeforeTo\")" + filtroComercial + filtroExclusiones + filtroFamilias);
            }
            string cte = "WITH P AS (SELECT CAST(? AS DATE) AS \"From\", CAST(? AS DATE) AS \"To\", CAST(? AS DATE) AS \"BeforeFrom\", CAST(? AS DATE) AS \"BeforeTo\", CAST(? AS NVARCHAR(3)) AS \"Currency\" FROM DUMMY), M AS (" + string.Join(" UNION ALL ", movimientos) + "), V AS (SELECT M.*, CASE WHEN M.\"date\" BETWEEN P.\"From\" AND P.\"To\" THEN M.\"amount\" ELSE 0 END AS \"current\", CASE WHEN M.\"date\" BETWEEN P.\"BeforeFrom\" AND P.\"BeforeTo\" THEN M.\"amount\" ELSE 0 END AS \"previous\", CASE WHEN M.\"date\" BETWEEN P.\"From\" AND P.\"To\" THEN M.\"qty\" ELSE 0 END AS \"qtyCurrent\", CASE WHEN M.\"date\" BETWEEN P.\"BeforeFrom\" AND P.\"BeforeTo\" THEN M.\"qty\" ELSE 0 END AS \"qtyPrevious\", MONTH(CASE WHEN M.\"date\" BETWEEN P.\"From\" AND P.\"To\" THEN M.\"date\" ELSE ADD_YEARS(M.\"date\",1) END) AS \"month\", TO_VARCHAR(CASE WHEN M.\"date\" BETWEEN P.\"From\" AND P.\"To\" THEN M.\"date\" ELSE ADD_YEARS(M.\"date\",1) END,'YYYY-MM') AS \"monthKey\" FROM M CROSS JOIN P WHERE (?='' OR M.\"agentKey\"=?))";
            // V conserva el total autorizado. VC restringe el cliente antes de agrupar productos.
            if (filtrarCliente)
                cte += ", VC AS (SELECT * FROM V WHERE UPPER(COALESCE(\"clientCode\",'')) LIKE ? ESCAPE '\\' OR UPPER(COALESCE(\"clientName\",'')) LIKE ? ESCAPE '\\'), BaseCliente AS (SELECT \"company\" AS \"baseCompany\", SUM(\"current\") AS \"baseCurrent\" FROM V GROUP BY \"company\")";
            bool productoResumen = soloLocal && vista == "productos";
            string dims;
            switch (vista) {
                case "general": dims = "\"company\",\"type\""; break;
                case "agentes": dims = "\"company\",\"agentKey\",\"agentCode\",\"agent\""; break;
                case "clientes-ranking": dims = "\"company\",\"clientCode\",\"agentKey\",\"agent\""; break;
                case "clientes": dims = "\"company\",\"clientCode\""; break;
                case "productos": dims = productoResumen ? "\"company\",\"code\"" : "\"company\",\"code\",\"name\",\"unit\""; break;
                case "producto-agente": dims = "\"company\",\"code\",\"name\",\"agentKey\",\"agent\",\"unit\""; break;
                case "tendencia": dims = "\"company\",\"monthKey\",\"month\""; break;
                default: dims = "\"company\""; break;
            }
            string select = vista == "clientes-ranking" ? "\"company\",\"clientCode\" AS \"code\",MAX(\"clientName\") AS \"name\",\"agentKey\",\"agent\"" : vista == "clientes" ? "\"company\",\"clientCode\" AS \"code\",MAX(\"clientName\") AS \"name\",CASE WHEN COUNT(DISTINCT \"agentKey\")=1 THEN MAX(\"agentKey\") ELSE NULL END AS \"agentKey\",CASE WHEN COUNT(DISTINCT \"agentKey\")=1 THEN MAX(\"agent\") ELSE 'VARIOS AGENTES' END AS \"agent\",CASE WHEN COUNT(DISTINCT \"unit\")=1 THEN MAX(\"unit\") ELSE 'UNIDADES MIXTAS' END AS \"unit\"" : dims;
            if (productoResumen)
                select = dims + ", MAX(\"name\") AS \"name\", CASE WHEN COUNT(DISTINCT \"unit\")=1 THEN MAX(\"unit\") ELSE 'UNIDADES MIXTAS' END AS \"unit\"";
            string cantidades = vista == "clientes" || productoResumen
                ? "CASE WHEN COUNT(DISTINCT \"unit\")=1 THEN SUM(\"qtyCurrent\") ELSE NULL END AS \"qtyCurrent\", CASE WHEN COUNT(DISTINCT \"unit\")=1 THEN SUM(\"qtyPrevious\") ELSE NULL END AS \"qtyPrevious\""
                : "SUM(\"qtyCurrent\") AS \"qtyCurrent\", SUM(\"qtyPrevious\") AS \"qtyPrevious\"";
            string agregado = vista == "conteos" ? AnalyticsConteos(soloLocal) :
                "SELECT " + select + ", SUM(\"current\") AS \"current\", SUM(\"previous\") AS \"previous\", " + cantidades + " FROM " + (filtrarCliente ? "VC" : "V") + " GROUP BY " + dims;
            var ps = new List<OdbcParameter> {
                new OdbcParameter("from",OdbcType.Date){Value=f.Desde.Date}, new OdbcParameter("to",OdbcType.Date){Value=f.Hasta.Date},
                new OdbcParameter("beforeFrom",OdbcType.Date){Value=f.Desde.AddYears(-1).Date}, new OdbcParameter("beforeTo",OdbcType.Date){Value=f.Hasta.AddYears(-1).Date},
                new OdbcParameter("currency",OdbcType.NVarChar){Value=f.Moneda}
            };
            // ODBC usa posiciones: primero fechas/moneda, luego los filtros de cada movimiento y finalmente agente.
            if (familias != null) foreach (string movimiento in movimientos) foreach (int familia in familias)
                ps.Add(new OdbcParameter("familia", OdbcType.Int) { Value = familia });
            ps.Add(new OdbcParameter("agent",OdbcType.NVarChar){Value=agente ?? ""});
            ps.Add(new OdbcParameter("agent2",OdbcType.NVarChar){Value=agente ?? ""});
            if (filtrarCliente) {
                ps.Add(new OdbcParameter("clientCode",OdbcType.NVarChar){Value=AnalyticsPatron(cliente)});
                ps.Add(new OdbcParameter("clientName",OdbcType.NVarChar){Value=AnalyticsPatron(cliente)});
            }
            if (vista == "conteos") return ConsultaHana(cte + " " + agregado, ps.ToArray());
            string campoNombre = new[] { "clientes","clientes-ranking","productos","producto-agente" }.Contains(vista) ? "G.\"name\"" : vista == "agentes" ? "G.\"agent\"" : "G.\"company\"";
            string campoCodigo = new[] { "clientes","clientes-ranking","productos","producto-agente" }.Contains(vista) ? "G.\"code\"" : "G.\"company\"";
            cte += ", Busqueda AS (SELECT CAST(? AS NVARCHAR(402)) AS \"Termino\", CAST(? AS NVARCHAR(402)) AS \"Numero\" FROM DUMMY)";
            ps.Add(new OdbcParameter("search",OdbcType.NVarChar){Value=AnalyticsPatron(f.Buscar)});
            ps.Add(new OdbcParameter("searchNumber",OdbcType.NVarChar){Value=AnalyticsPatronNumero(f.Buscar)});
            ps.Add(new OdbcParameter("client",OdbcType.NVarChar){Value=vistaProductos ? "%" : AnalyticsPatron(cliente)});
            ps.Add(new OdbcParameter("code",OdbcType.NVarChar){Value=AnalyticsPatron(codigo)});
            ps.Add(new OdbcParameter("product",OdbcType.NVarChar){Value=AnalyticsPatron(producto)});
            string orderColumn = new[] { "current","previous","qtyCurrent","qtyPrevious","company","diff","growth","participation","name","code","agent","unit","type","month","rank","indicator" }.Contains(orden) ? orden : "current";
            // Los identificadores de orden se limitan también a columnas presentes en cada dimensión.
            if (!new[] {"current","previous","qtyCurrent","qtyPrevious","diff","growth","participation","rank","indicator","company"}.Contains(orderColumn) && !select.Contains("\"" + orderColumn + "\"")) orderColumn = "current";
            string estable = vista=="general" ? "\"company\",\"type\"" : vista=="agentes" ? "\"company\",\"agentKey\"" : vista=="clientes-ranking" ? "\"company\",\"code\",\"agentKey\"" : vista=="clientes" ? "\"company\",\"code\"" : vista=="productos" ? "\"company\",\"code\",\"name\",\"unit\"" : vista=="producto-agente" ? "\"company\",\"code\",\"name\",\"agentKey\",\"unit\"" : "\"company\",\"monthKey\",\"month\"";
            if (productoResumen) estable = dims;
            string baseCrecimiento = soloLocal ? "\"previous\"" : "ABS(\"previous\")";
            string baseParticipacion = filtrarCliente ? "\"baseCurrent\"" : "SUM(\"current\") OVER(PARTITION BY \"company\")";
            string origenGrupo = filtrarCliente ? "G0 JOIN BaseCliente ON BaseCliente.\"baseCompany\"=G0.\"company\"" : "G0";
            string sql = cte + ", G0 AS (" + agregado + "), G AS (SELECT G0.*, \"current\"-\"previous\" AS \"diff\", CASE WHEN \"previous\"=0 THEN NULL ELSE 100*(\"current\"-\"previous\")/" + baseCrecimiento + " END AS \"growth\", CASE WHEN " + baseParticipacion + "=0 THEN NULL ELSE 100*\"current\"/" + baseParticipacion + " END AS \"participation\", CASE WHEN \"current\">\"previous\" THEN 'SUBE' WHEN \"current\"<\"previous\" THEN 'BAJA' ELSE 'IGUAL' END AS \"indicator\", ROW_NUMBER() OVER(ORDER BY \"current\" DESC," + estable + ") AS \"rank\" FROM " + origenGrupo + "), R AS (SELECT G.*,COUNT(*) OVER() AS \"total\",ROW_NUMBER() OVER(ORDER BY G.\"" + orderColumn + "\" " + (descendente ? "DESC" : "ASC") + ",G.\"rank\") AS \"rowNumber\" FROM G CROSS JOIN Busqueda B WHERE " + AnalyticsBusqueda(vista) + " AND UPPER(COALESCE(" + campoNombre + ",'') || ' ' || COALESCE(" + campoCodigo + ",'')) LIKE ? ESCAPE '\\' AND UPPER(COALESCE(" + campoCodigo + ",'')) LIKE ? ESCAPE '\\' AND UPPER(COALESCE(" + campoNombre + ",'')) LIKE ? ESCAPE '\\')";
            if (soloTotal) {
                return ConsultaHana(sql + " SELECT COUNT(*) AS \"total\" FROM R",ps.ToArray());
            }
            ps.Add(new OdbcParameter("offset",OdbcType.Int){Value=(f.Pagina-1)*f.Tamano});
            ps.Add(new OdbcParameter("end",OdbcType.Int){Value=f.Pagina*f.Tamano});
            return ConsultaHana(sql + " SELECT * FROM R WHERE \"rowNumber\">? AND \"rowNumber\"<=? ORDER BY \"rowNumber\"", ps.ToArray());
        }
    }
}
