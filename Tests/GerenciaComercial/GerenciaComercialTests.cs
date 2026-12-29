using System;
using System.Collections.Generic;
using System.Data;
using System.Globalization;
using System.Linq;
using System.Reflection;
using System.Security.Principal;
using System.Web;
using DiamDev.Give.DAL;
using DiamDev.Give.BLL;
using DiamDev.Give.UI.App_Start;
using DiamDev.Give.UI.Controllers;

public static class GerenciaComercialTests
{
    private sealed class ContextoPrueba : HttpContextBase
    {
        private readonly IPrincipal _usuario;
        private readonly RespuestaPrueba _respuesta = new RespuestaPrueba();
        public override HttpResponseBase Response { get { return _respuesta; } }
        public ContextoPrueba(string login) { _usuario = new GenericPrincipal(new GenericIdentity(login), new string[0]); }
        public override IPrincipal User { get { return _usuario; } set { } }
    }
    private sealed class CachePrueba : HttpCachePolicyBase { public override void SetNoStore() {} }
    private sealed class RespuestaPrueba : HttpResponseBase { public override int StatusCode { get; set; } public override HttpCachePolicyBase Cache { get { return new CachePrueba(); } } }
    private static GerenciaComercialDA DatosPrueba() { return new GerenciaComercialDA(UsuarioEmpresaBL.Asignaciones[1]); }
    private static System.Data.Odbc.OdbcParameter[] ParametrosComerciales(int i) { return HanaHelper.Parametros[i].Where(p=>!p.ParameterName.StartsWith("gc")).ToArray(); }
    private static int ColumnaExcel(OfficeOpenXml.ExcelWorksheet hoja, string titulo)
    {
        for (int c = 1; c <= hoja.Dimension.End.Column; c++) if (Convert.ToString(hoja.Cells[5,c].Value) == titulo) return c;
        throw new Exception("Falta la columna " + titulo + " en " + hoja.Name);
    }
    private static int _passed;
    private static object Invoke(string name, params object[] args)
    {
        var method = typeof(GerenciaComercialController).GetMethod(name, BindingFlags.NonPublic | BindingFlags.Static);
        return method.Invoke(null, args);
    }
    private static void Check(bool valid, string message)
    {
        if (!valid) throw new Exception(message);
        _passed++;
    }
    private static void Reject(params object[] args)
    {
        try { Invoke("FiltroValido", args); }
        catch (TargetInvocationException ex) { Check(ex.InnerException is ArgumentException, "El filtro debe rechazarse como entrada inválida."); return; }
        throw new Exception("El filtro inválido fue aceptado.");
    }
    private static object[] Filter(string empresa, string desde, string hasta, string buscar, string moneda, string estado)
    {
        return new object[] { empresa, desde, hasta, buscar, moneda, 1, 25, estado, "", "" };
    }
    public static int Main()
    {
        var today = DateTime.Today.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        var yesterday = DateTime.Today.AddDays(-1).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        var valid = (GerenciaComercialDA.Filtro)Invoke("FiltroValido", Filter(" faes ", yesterday, today, " prueba ", "gtq", "Y"));
        Check(valid.Empresa == "FAES" && valid.Moneda == "GTQ" && valid.Buscar == "prueba" && valid.Estado == "Y", "Normalización de filtros.");
        Reject(Filter("OTRA", yesterday, today, "", "", ""));
        Reject(Filter("FAES", today, yesterday, "", "", ""));
        Reject(Filter("FAES", yesterday, DateTime.Today.AddDays(1).ToString("yyyy-MM-dd"), "", "", ""));
        Reject(Filter("FAES", yesterday, today, "", "EUR", ""));
        Reject(Filter("FAES", yesterday, today, "", "", "INVALIDO"));
        Reject(Filter("FAES", yesterday, today, new string('x', 101), "", ""));

        var table = new DataTable();
        table.Columns.Add("Nombre", typeof(string)); table.Columns.Add("Pass", typeof(string));
        table.Columns.Add("Fecha", typeof(DateTime)); table.Columns.Add("Adjunto", typeof(byte[]));
        table.Rows.Add("Cliente", "secreto", new DateTime(2026, 10, 28), new byte[] { 1, 2 });
        var rows = (List<Dictionary<string, object>>)Invoke("Filas", table);
        Check(rows.Count == 1 && !rows[0].ContainsKey("Pass"), "El panel no debe enviar contraseñas.");
        Check((string)rows[0]["Fecha"] == "2026-10-28 00:00:00", "Formato de fechas estable.");
        Check((string)rows[0]["Adjunto"] == "Archivo binario", "No enviar binarios al navegador.");
        Check((string)Invoke("CeldaSegura", "  =2+2") == "'  =2+2", "Neutralizar fórmulas en Excel.");
        Check((string)Invoke("CeldaSegura", "Cliente") == "Cliente", "Conservar texto normal en Excel.");
        var permiso = (PermisoAttribute)Attribute.GetCustomAttribute(typeof(GerenciaComercialController), typeof(PermisoAttribute));
        Check(permiso != null && permiso.Permiso == "Control.GerenciaComercial.Ver", "Vista y endpoints deben exigir el mismo permiso comercial.");
        var autorizar = typeof(PermisoAttribute).GetMethod("AuthorizeCore", BindingFlags.NonPublic | BindingFlags.Instance);
        RolBL.Permitido = false;
        Check(!(bool)autorizar.Invoke(permiso, new object[] { new ContextoPrueba("vendedor") }), "Un usuario sin permiso no debe acceder al panel.");
        RolBL.Permitido = true;
        Check((bool)autorizar.Invoke(permiso, new object[] { new ContextoPrueba("gerencia") }) && RolBL.UltimoPermiso == "Control.GerenciaComercial.Ver", "El acceso debe consultar el permiso comercial exacto.");

        var sqlVentas = (string)typeof(GerenciaComercialDA).GetMethod("ParteSap", BindingFlags.NonPublic | BindingFlags.Instance).Invoke(DatosPrueba(), new object[] { "ventas", "FAES" });
        Check(sqlVentas.Contains("\"SBOESCOCESA\".\"OINV\"") && sqlVentas.Contains("\"SBOESCOCESA\".\"ORIN\""), "FAES debe consultar facturas y notas de crédito en su schema configurado.");
        Check(sqlVentas.Contains("'QTZ','Q','GTQ'") && sqlVentas.Contains("'GTQ' ELSE"), "La moneda local SAP debe normalizarse a GTQ.");
        Check(sqlVentas.Contains("-1 * CASE"), "Las notas de crédito deben descontarse de las ventas.");
        Check(sqlVentas.Contains("P.\"Agente\"") && sqlVentas.Contains("P.\"Cliente\"") && sqlVentas.Contains("P.\"Estado\""), "Los filtros avanzados deben aplicarse en SAP.");
        var types = (string[])typeof(GerenciaComercialController).GetField("Tipos", BindingFlags.NonPublic | BindingFlags.Static).GetValue(null);
        Check(Array.IndexOf(types, "productos") < 0 && Array.IndexOf(types, "clientesSql") < 0 && Array.IndexOf(types, "productosSql") < 0, "Las tres secciones en desarrollo no deben admitir listados, detalles ni exportaciones.");
        Check(Array.IndexOf(types, "ventas") >= 0 && Array.IndexOf(types, "clientes") >= 0, "Las secciones activas deben permanecer disponibles.");

        HanaHelper.Consultas.Clear();
        DatosPrueba().DetalleSap("ventas", "FAES", "123");
        Check(HanaHelper.Consultas.Count == 2, "El detalle de ventas debe consultar encabezado y productos.");
        Check(HanaHelper.Consultas[0].Contains("\"SBOESCOCESA\".\"OINV\"") && HanaHelper.Consultas[1].Contains("\"SBOESCOCESA\".\"INV1\""), "La factura debe usar el esquema y tablas SAP correctos.");
        Check(!HanaHelper.Consultas[0].Contains("SELECT *") && !HanaHelper.Consultas[1].Contains("SELECT *"), "El detalle de ventas no debe devolver todas las columnas técnicas SAP.");
        Check(HanaHelper.Consultas[0].Contains("\"Subtotal\"") && HanaHelper.Consultas[0].Contains("\"Cliente\"") && HanaHelper.Consultas[1].Contains("\"PrecioUnitario\""), "El detalle debe conservar importes y datos comerciales útiles.");
        HanaHelper.Consultas.Clear();
        DatosPrueba().DetalleSap("notas", "BOLIK", "456");
        Check(HanaHelper.Consultas[0].Contains("\"ORIN\"") && HanaHelper.Consultas[1].Contains("\"RIN1\""), "Las notas de crédito deben consultar sus propias tablas.");
        HanaHelper.Consultas.Clear();
        DatosPrueba().Comparar("agentes", valid, "caida");
        Check(HanaHelper.Consultas.Count == 1 && HanaHelper.Consultas[0].Contains("\"OINV\"") && HanaHelper.Consultas[0].Contains("\"ORIN\""), "El comparativo debe contar y paginar facturas menos notas de crédito en una consulta.");
        Check(HanaHelper.Consultas[0].Contains("\"AnteriorDesde\"") && HanaHelper.Consultas[0].Contains("\"AnteriorHasta\""), "Debe comparar contra las mismas fechas del año anterior.");
        Check(HanaHelper.Consultas[0].Contains("PARTITION BY G.\"Empresa\", G.\"Moneda\"") && HanaHelper.Consultas[0].Contains("\"Participacion\""), "La participación debe usar el total de cada empresa y moneda antes de buscar.");
        Check(HanaHelper.Consultas[0].Contains("R.\"Delta\" ASC") && HanaHelper.Consultas[0].Contains("ROW_NUMBER()") && HanaHelper.Consultas[0].Contains("COUNT(*) OVER"), "La mayor caída debe ordenarse y paginarse en SAP.");
        HanaHelper.Consultas.Clear();
        DatosPrueba().Comparar("productos", valid, "cantidad");
        Check(HanaHelper.Consultas[0].Contains("\"INV1\"") && HanaHelper.Consultas[0].Contains("\"RIN1\"") && HanaHelper.Consultas[0].Contains("\"TotalFrgn\""), "Productos deben usar líneas SAP en moneda de documento.");
        Check(HanaHelper.Consultas[0].Contains("D.\"TotalEmpresa\" FROM G LEFT JOIN D") && HanaHelper.Consultas[0].Contains("SUM(\"Monto\"*\"Signo\")"), "La participación de productos debe dividirse entre la venta neta completa de su empresa, no entre líneas.");
        HanaHelper.Consultas.Clear();
        DatosPrueba().Historico("clientes", valid, "C001");
        Check(HanaHelper.Consultas[0].Contains("'YYYY-MM'") && HanaHelper.Consultas[0].Contains("P.\"Codigo\""), "El histórico individual debe agruparse por mes y filtrar el código.");
        Check((string)Invoke("Frente", "SALA DE VENTAS") == "Sala de Ventas" && (string)Invoke("Frente", "EXPORTACIÓN") == "Exportaciones", "Clasificación exacta de frentes comerciales.");
        var agentes = new DataTable(); agentes.Columns.Add("Empresa", typeof(string)); agentes.Columns.Add("Codigo", typeof(string)); agentes.Columns.Add("Nombre", typeof(string)); agentes.Rows.Add("FAES", "2", "Otro nombre SAP");
        var operadores = new DataTable(); operadores.Columns.Add("EmpresaId", typeof(long)); operadores.Columns.Add("Codigo", typeof(string)); operadores.Columns.Add("Depto", typeof(string)); operadores.Rows.Add(20210705003L, "2-GERENCIA", "X");
        Invoke("Clasificar", agentes, operadores);
        Check((string)agentes.Rows[0]["Frente"] == "Gerencia", "Usuario_Empresa debe relacionarse por empresa y código SAP.");
        var comparison = typeof(GerenciaComercialController).GetMethod("Comparativo").GetCustomAttributes(typeof(System.Web.Mvc.HttpGetAttribute), true);
        Check(comparison.Length == 1 && typeof(GerenciaComercialController).GetMethod("Historico").GetCustomAttributes(typeof(System.Web.Mvc.HttpGetAttribute), true).Length == 1, "Los nuevos endpoints deben estar bajo el permiso del controlador.");
        string desdeAvance = DateTime.Today.AddYears(-2).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        string hastaAvance = DateTime.Today.AddYears(-2).AddDays(10).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        string desdeSegundo = DateTime.Today.AddYears(-1).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        string hastaSegundo = DateTime.Today.AddYears(-1).AddDays(10).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        string rangos = desdeAvance + "," + hastaAvance + "|" + desdeSegundo + "," + hastaSegundo;
        var periodos = (List<GerenciaComercialDA.PeriodoAvance>)Invoke("PeriodosAvance", rangos);
        Check(periodos.Count == 2 && periodos[0].Indice == 0 && periodos[1].Indice == 1, "Los períodos deben conservar el orden elegido.");
        int leap = DateTime.Today.Year - 1; while (!DateTime.IsLeapYear(leap)) leap--;
        var anioBisiesto = (List<GerenciaComercialDA.PeriodoAvance>)Invoke("PeriodosAvance", leap + "-01-01," + leap + "-12-31|" + rangos.Split('|')[1]);
        Check(anioBisiesto[0].Hasta.Month == 12 && anioBisiesto[0].Hasta.Day == 31, "Aceptar años bisiestos completos.");
        try { Invoke("PeriodosAvance", rangos + "|" + desdeAvance + "," + hastaAvance); throw new Exception("Se aceptó un período duplicado."); }
        catch (TargetInvocationException ex) { Check(ex.InnerException is ArgumentException, "Rechazar períodos duplicados."); }
        try { Invoke("PeriodosAvance", desdeAvance + "," + DateTime.Today.AddDays(1).ToString("yyyy-MM-dd") + "|" + desdeSegundo + "," + hastaSegundo); throw new Exception("Se aceptó una fecha futura."); }
        catch (TargetInvocationException ex) { Check(ex.InnerException is ArgumentException, "Rechazar fechas futuras."); }
        HanaHelper.Consultas.Clear(); HanaHelper.Parametros.Clear();
        DatosPrueba().AvancesAgentes("FAES", "GTQ", periodos);
        Check(HanaHelper.Consultas.Count == 2 && HanaHelper.Consultas[0].Contains("\"OINV\"") && HanaHelper.Consultas[0].Contains("\"ORIN\"") && HanaHelper.Consultas[0].Contains("\"OSLP\""), "Ventas de avance: facturas, notas y catálogo de agentes de FAES.");
        Check(HanaHelper.Consultas[0].Contains("\"SBOESCOCESA\".\"OINV\"") && HanaHelper.Consultas[0].Contains("COALESCE(G.\"Neto\",0)"), "Los agentes sin venta deben aparecer con valor cero.");
        Check(HanaHelper.Consultas[1].Contains("\"INV1\"") && HanaHelper.Consultas[1].Contains("\"RIN1\"") && HanaHelper.Consultas[1].Contains("\"Unidad\""), "Cantidades netas agrupadas por unidad de medida.");
        Check(ParametrosComerciales(0).Length == 5 && Convert.ToString(ParametrosComerciales(0)[0].Value) == "GTQ" && HanaHelper.Consultas[0].Contains("? AS \"Desde\""), "Moneda y fechas deben enviarse como parámetros ODBC.");
        Check(typeof(GerenciaComercialController).GetMethod("Avances").GetCustomAttributes(typeof(System.Web.Mvc.HttpGetAttribute), true).Length == 1, "Avances debe conservar el permiso del controlador.");
        Check(typeof(GerenciaComercialController).GetMethod("ExportarAvances").GetCustomAttributes(typeof(System.Web.Mvc.HttpGetAttribute), true).Length == 1, "El Excel de avances debe conservar el permiso del controlador.");
        Check(typeof(GerenciaComercialController).GetMethod("PdfAvances").GetCustomAttributes(typeof(System.Web.Mvc.HttpGetAttribute), true).Length == 1, "El PDF debe conservar el permiso del controlador.");
        var ventasPdf = new DataTable();
        ventasPdf.Columns.Add("Codigo", typeof(string)); ventasPdf.Columns.Add("Nombre", typeof(string)); ventasPdf.Columns.Add("Frente", typeof(string)); ventasPdf.Columns.Add("Periodo", typeof(int)); ventasPdf.Columns.Add("Neto", typeof(decimal));
        var unidadesPdf = new DataTable();
        unidadesPdf.Columns.Add("Periodo", typeof(int)); unidadesPdf.Columns.Add("Unidad", typeof(string)); unidadesPdf.Columns.Add("Cantidad", typeof(decimal));
        var periodosPdf = new List<GerenciaComercialDA.PeriodoAvance>();
        for (int p = 0; p < 5; p++)
        {
            var fecha = DateTime.Today.AddYears(-5 + p);
            periodosPdf.Add(new GerenciaComercialDA.PeriodoAvance { Indice = p, Desde = fecha, Hasta = fecha.AddDays(25) });
            unidadesPdf.Rows.Add(p, "UN", 25m + p);
            for (int a = 1; a <= 8; a++) ventasPdf.Rows.Add(a.ToString(), "Agente " + a, "Agente comercial", p, 100m + p * 15m - a * 5m);
        }
        var pdfType = typeof(GerenciaComercialController).Assembly.GetType("DiamDev.Give.UI.Controllers.GerenciaComercialAvancesPdf");
        var pdfMethod = pdfType.GetMethod("Crear", BindingFlags.NonPublic | BindingFlags.Static);
        var pdf = (byte[])pdfMethod.Invoke(null, new object[] { "FAES", "GTQ", periodosPdf, ventasPdf, unidadesPdf });
        var pdfText = System.Text.Encoding.GetEncoding("ISO-8859-1").GetString(pdf);
        Check(pdfText.StartsWith("%PDF-1.4") && pdfText.Contains("/Count 5") && pdfText.Contains("%%EOF") && pdf.Length > 10000, "PDF multipágina con gráfica, lectura y panorama completo.");
        string sample = Environment.GetEnvironmentVariable("GC_PDF_SAMPLE");
        if (!string.IsNullOrEmpty(sample)) System.IO.File.WriteAllBytes(sample, pdf);
        var periodosDoce = new List<GerenciaComercialDA.PeriodoAvance>();
        var ventasDoce = ventasPdf.Clone();
        for (int p = 0; p < 12; p++)
        {
            var fecha = DateTime.Today.AddMonths(-12 + p);
            periodosDoce.Add(new GerenciaComercialDA.PeriodoAvance { Indice = p, Desde = fecha, Hasta = fecha.AddDays(10) });
            for (int a = 1; a <= 13; a++) ventasDoce.Rows.Add(a.ToString(), "Agente " + a, "Agente comercial", p, 100m + p * 15m - a * 5m);
        }
        var pdfDoce = (byte[])pdfMethod.Invoke(null, new object[] { "BOLIK", "USD", periodosDoce, ventasDoce, unidadesPdf });
        Check(System.Text.Encoding.GetEncoding("ISO-8859-1").GetString(pdfDoce).Contains("/Count 7"), "El PDF de 12 períodos y 13 agentes reparte gráficas y panorama en siete páginas.");
        string sampleDoce = Environment.GetEnvironmentVariable("GC_PDF_SAMPLE_12");
        if (!string.IsNullOrEmpty(sampleDoce)) System.IO.File.WriteAllBytes(sampleDoce, pdfDoce);
        var pdfVacio = (byte[])pdfMethod.Invoke(null, new object[] { "GRACO", "GTQ", periodosPdf.Take(2).ToList(), ventasPdf.Clone(), unidadesPdf.Clone() });
        Check(System.Text.Encoding.GetEncoding("ISO-8859-1").GetString(pdfVacio).Contains("/Count 3"), "El PDF vacío conserva resumen, lectura y panorama sin fallar.");
        var analyticsFiltro = (GerenciaComercialDA.Filtro)Invoke("AnalyticsFiltro", "all", desdeAvance, hastaAvance, 2, 25, "CLIENTE");
        Check(analyticsFiltro.Empresa == "" && analyticsFiltro.Pagina == 2, "Analytics valida empresa y página antes de consultar.");
        HanaHelper.Consultas.Clear(); HanaHelper.Parametros.Clear();
        DatosPrueba().Analytics(analyticsFiltro, "producto-agente", "FAES|2", "", "P1", "", "current", true);
        var analyticsSql = HanaHelper.Consultas[0];
        Check(analyticsSql.Contains("\"OINV\"") && analyticsSql.Contains("\"ORIN\"") && analyticsSql.Contains("-L.\"LineTotal\"") && !analyticsSql.Contains("TotalFrgn") && !analyticsSql.Contains("DocCur"), "Analytics resta créditos y usa la moneda local para todos los documentos.");
        Check(analyticsSql.Contains("\"agentKey\"") && analyticsSql.Contains("\"SlpCode\"") && analyticsSql.Contains("GROUP BY \"company\",\"code\",\"agent\""), "El filtro de agente usa empresa y código; la agrupación, el nombre como el original.");
        Check(analyticsSql.Contains("ROW_NUMBER()") && analyticsSql.Contains("COUNT(*) OVER()") && analyticsSql.Contains("\"rowNumber\">?"), "Paginación y conteo en SAP.");
        Check(analyticsSql.Contains("SUM(\"current\") AS \"baseCurrent\" FROM BaseVentas") && analyticsSql.Contains("H.\"CardCode\"<>'CL0149' AND S.\"SlpName\" NOT IN ('OTROS','EMPLEADOS')"), "Participación sobre el total visible y exclusiones fijas del original.");
        Check(!analyticsSql.Contains("lowRank"), "Las demás consultas no calculan los de menor venta.");
        Check(ParametrosComerciales(0).Length == 12 && Convert.ToString(ParametrosComerciales(0)[4].Value) == "FAES|2" && Convert.ToInt32(ParametrosComerciales(0)[10].Value) == 25, "Filtros e índices de página parametrizados.");
        HanaHelper.Consultas.Clear();
        DatosPrueba().Analytics(analyticsFiltro, "general", orden:"current;DROP TABLE X");
        Check(!HanaHelper.Consultas[0].Contains("DROP TABLE"), "Orden restringido a columnas conocidas.");
        Check(((int[])Invoke("AnalyticsCodigosFamilia", "106,105,106")).SequenceEqual(new[] {105,106}), "Familias: códigos únicos y ordenados.");
        Check(Invoke("AnalyticsCodigosFamilia", new object[] {null}) == null, "Sin filtro explícito conserva el contrato predeterminado.");
        foreach (string invalido in new[] {"105,","-1","1.2","105 OR 1=1","１０５","1234567890",string.Join(",",Enumerable.Repeat("105",101))}) {
            try { Invoke("AnalyticsCodigosFamilia", invalido); throw new Exception("Aceptó código inválido: " + invalido); }
            catch (TargetInvocationException ex) { Check(ex.InnerException is ArgumentException, "Rechazar familia inválida: " + invalido); }
        }
        HanaHelper.Consultas.Clear(); HanaHelper.Parametros.Clear();
        var bolikFiltro = (GerenciaComercialDA.Filtro)Invoke("AnalyticsFiltro", "BOLIK", desdeAvance, hastaAvance, 1, 25, "");
        var analytics = DatosPrueba();
        analytics.Analytics(bolikFiltro, "producto-agente", "BOLIK|2", familias:new[] {105,106});
        string familiaSql = HanaHelper.Consultas[0];
        var familiaParametros = ParametrosComerciales(0);
        Check(familiaSql.Split(new[] {"I.\"ItmsGrpCod\" IN (?,?)"}, StringSplitOptions.None).Length == 3, "Familias parametrizadas en facturas y notas de crédito.");
        Check(familiaParametros.Length == 16 && familiaParametros.Skip(4).Take(4).Select(p=>Convert.ToInt32(p.Value)).SequenceEqual(new[] {105,106,105,106}) && Convert.ToString(familiaParametros[8].Value) == "BOLIK|2", "Orden posicional ODBC: familias de cada movimiento antes del agente.");
        Check(familiaSql.Contains("P.\"BeforeFrom\"") && !familiaSql.Contains("105") && familiaSql.Contains("\"SBOBOLIK\".\"OINV\"") && !familiaSql.Contains("SBOESCOCESA"), "Mismo filtro en ambos períodos, limitado al schema de BOLIK.");
        try { analytics.Analytics(analyticsFiltro, "agentes", familias:new[] {105}); throw new Exception("Familias fuera de BOLIK."); }
        catch(ArgumentException) { Check(true,"Familias restringidas a BOLIK en la capa de datos."); }
        try { analytics.Analytics(bolikFiltro, "agentes", familias:new int[0]); throw new Exception("Aceptó selección vacía."); }
        catch(ArgumentException) { Check(true,"Selección vacía no produce consulta sin filtro."); }
        HanaHelper.Consultas.Clear(); analytics.AnalyticsFamiliasPtBolik();
        Check(HanaHelper.Consultas[0].Contains("\"SBOBOLIK\".\"OITB\"") && HanaHelper.Consultas[0].Contains("UPPER(G.\"ItmsGrpNam\") LIKE 'PT%'") && HanaHelper.Consultas[0].Contains("EXISTS (SELECT 1 FROM \"SBOBOLIK\".\"OITM\""), "Catálogo PT por nombre de familia y existencia de artículos, no por código de producto.");
        var catalogo = new DataTable(); catalogo.Columns.Add("code",typeof(int)); catalogo.Columns.Add("name",typeof(string));
        catalogo.Rows.Add(105,"PT Empaques"); catalogo.Rows.Add(106,"PT Bolsas");
        var controller = new GerenciaComercialController();
        controller.ControllerContext = new System.Web.Mvc.ControllerContext(new ContextoPrueba("admin"),new System.Web.Routing.RouteData(),controller);
        var seleccionar = typeof(GerenciaComercialController).GetMethod("AnalyticsSeleccionarFamilias",BindingFlags.NonPublic|BindingFlags.Instance);
        HanaHelper.Resultados.Enqueue(catalogo);
        var todas = seleccionar.Invoke(controller,new object[] {"BOLIK","BOLIK|2",null,true});
        Check(((int[])todas.GetType().GetProperty("Codigos").GetValue(todas,null)).SequenceEqual(new[] {105,106}),"Perfil BOLIK usa todas las PT por defecto.");
        HanaHelper.Resultados.Enqueue(catalogo);
        var una = seleccionar.Invoke(controller,new object[] {"BOLIK","BOLIK|2","105",true});
        Check((string)una.GetType().GetProperty("Descripcion").GetValue(una,null)=="PT Empaques (105)","Metadatos describen solo las familias elegidas.");
        foreach(string empresaFamilia in new[] {"FAES","GRACO",""}) {
            try { seleccionar.Invoke(controller,new object[] {empresaFamilia,"","105",true}); throw new Exception("Aceptó empresa inválida."); }
            catch(TargetInvocationException ex) { Check(ex.InnerException is ArgumentException,"Rechaza familias fuera de BOLIK."); }
        }
        HanaHelper.Resultados.Enqueue(catalogo);
        try { seleccionar.Invoke(controller,new object[] {"BOLIK","BOLIK|2","999",true}); throw new Exception("Aceptó familia ajena al catálogo PT."); }
        catch(TargetInvocationException ex) { Check(ex.InnerException is ArgumentException,"Valida pertenencia al catálogo PT antes de consultar ventas."); }
        HanaHelper.Resultados.Enqueue(catalogo.Clone());
        try { seleccionar.Invoke(controller,new object[] {"BOLIK","BOLIK|2",null,true}); throw new Exception("Catálogo vacío sin bloqueo."); }
        catch(TargetInvocationException ex) { Check(ex.InnerException is ArgumentException,"Catálogo vacío no habilita datos sin filtrar."); }
        HanaHelper.Consultas.Clear(); HanaHelper.Parametros.Clear(); HanaHelper.Resultados.Enqueue(catalogo);
        for(int i=0;i<5;i++)HanaHelper.Resultados.Enqueue(new DataTable());
        controller.AnalyticsPerfil("BOLIK",desdeAvance,hastaAvance,"BOLIK|2",familias:"105,106");
        Check(HanaHelper.Consultas.Count==6 && HanaHelper.Consultas.Skip(1).All(sql=>sql.Contains("I.\"ItmsGrpCod\" IN (?,?)")),"Perfil filtra ventas, tendencia, clientes, productos y conteos.");
        Check(HanaHelper.Consultas[3].Contains("'UNIDADES MIXTAS'") && HanaHelper.Consultas[3].Contains("GROUP BY \"company\",\"clientCode\"), G AS"),"El perfil trae los clientes con la misma consolidación que la vista Clientes.");
        Check(HanaHelper.Parametros.Skip(1).Select(ps=>ps.Where(p=>!p.ParameterName.StartsWith("gc")).ToArray()).All(ps=>ps.Skip(4).Take(4).Select(p=>Convert.ToInt32(p.Value)).SequenceEqual(new[] {105,106,105,106})),"Los cinco bloques del perfil comparten selección y períodos.");
        Check(HanaHelper.Consultas.Count(sql=>sql.Contains("\"lowRank\""))==2,"Solo clientes y productos del perfil agregan los de menor venta, en la misma consulta.");
        Check(HanaHelper.Consultas.Count(sql=>sql.Contains("BONIFICACI_N%"))==1 && HanaHelper.Consultas[4].Contains("GROUP BY \"company\",\"code\",\"agent\"") && HanaHelper.Consultas[4].Contains("UPPER(COALESCE(\"name\",'')) NOT LIKE 'BONIFICACI_N%'"),"Solo la menor venta de productos omite bonificaciones.");
        var ranking=new DataTable();ranking.Columns.Add("code");ranking.Columns.Add("rowNumber",typeof(int));ranking.Columns.Add("lowRank",typeof(int));ranking.Columns.Add("total",typeof(int));
        for(int i=1;i<=12;i++)ranking.Rows.Add("R"+i,i<=10?i:i+20,33-(i<=10?i:i+20),32);
        HanaHelper.Resultados.Enqueue(catalogo);HanaHelper.Resultados.Enqueue(new DataTable());HanaHelper.Resultados.Enqueue(new DataTable());HanaHelper.Resultados.Enqueue(ranking);HanaHelper.Resultados.Enqueue(ranking);HanaHelper.Resultados.Enqueue(new DataTable());
        var perfilRanking=((System.Web.Mvc.JsonResult)controller.AnalyticsPerfil("BOLIK",desdeAvance,hastaAvance,"BOLIK|2",familias:"105")).Data;
        Func<string,string> codigosDe=campo=>string.Join(",",((IEnumerable<Dictionary<string,object>>)perfilRanking.GetType().GetProperty(campo).GetValue(perfilRanking,null)).Select(r=>Convert.ToString(r["code"])));
        foreach(string tramo in new[] {"clientes","productos"})
            Check(codigosDe(tramo)=="R1,R2,R3,R4,R5,R6,R7,R8,R9,R10"&&codigosDe(tramo+"Menor")=="R12,R11","Mayor y menor venta separados, sin repetir y empezando por el menor: "+tramo);
        var datosExcel = new DataTable();
        datosExcel.Columns.Add("company",typeof(string));datosExcel.Columns.Add("current",typeof(decimal));datosExcel.Columns.Add("total",typeof(int));
        datosExcel.Rows.Add("BOLIK",1000m,1);
        HanaHelper.Consultas.Clear(); HanaHelper.Parametros.Clear(); HanaHelper.Resultados.Enqueue(catalogo);
        for(int i=0;i<3;i++)HanaHelper.Resultados.Enqueue(datosExcel);
        var archivo = controller.AnalyticsExcel("perfil-agente","BOLIK",desdeAvance,hastaAvance,"BOLIK|2",familias:"105") as System.Web.Mvc.FileContentResult;
        Check(archivo!=null,"Exportación de perfil genera un archivo Excel real.");
        using(var libro=new OfficeOpenXml.ExcelPackage(new System.IO.MemoryStream(archivo.FileContents))) {
            Check(libro.Workbook.Worksheets.Count==3,"Perfil exporta ventas, clientes y productos.");
            foreach(var hoja in libro.Workbook.Worksheets) {
                Check(Convert.ToString(hoja.Cells[4,1].Value).Contains("PT Empaques (105)") && !Convert.ToString(hoja.Cells[4,1].Value).Contains("PT Bolsas"),"Cada hoja identifica agente y familias seleccionadas.");
                int venta=ColumnaExcel(hoja,"Venta año actual");
                Check(hoja.Cells[6,venta].Value is double && Convert.ToDouble(hoja.Cells[6,venta].Value)==1000d,"Excel conserva importes numéricos.");
                Check(Convert.ToString(hoja.Cells[8,1].Value)=="TOTAL" && Convert.ToDouble(hoja.Cells[8,venta].Value)==1000d,"Cada hoja cierra con su fila de totales.");
            }
        }
        Check(HanaHelper.Consultas.Skip(1).All(sql=>sql.Contains("I.\"ItmsGrpCod\" IN (?)")) && HanaHelper.Parametros.Skip(1).Select(ps=>ps.Where(p=>!p.ParameterName.StartsWith("gc")).ToArray()).All(ps=>Convert.ToInt32(ps[4].Value)==105&&Convert.ToInt32(ps[5].Value)==105),"Todas las hojas usan las familias seleccionadas en SAP.");
        foreach (string endpoint in new[] { "AnalyticsPanel", "AnalyticsDetalle", "AnalyticsPerfil", "AnalyticsExcel", "AnalyticsFamilias", "Operaciones" })
            Check(typeof(GerenciaComercialController).GetMethod(endpoint).GetCustomAttributes(typeof(System.Web.Mvc.HttpGetAttribute), true).Length == 1, "Endpoint Analytics bajo el permiso comercial: " + endpoint);
        var uno = new[] { new GerenciaComercialDA.VinculoUsuario {EmpresaId=20210705001L,Codigo="2-Ana"} };
        var unoDal = new GerenciaComercialDA(uno);
        var variosDal = new GerenciaComercialDA(new[] {
            uno[0], new GerenciaComercialDA.VinculoUsuario {EmpresaId=20210705001L,Codigo="02-Ana repetida"},
            new GerenciaComercialDA.VinculoUsuario {EmpresaId=20210705003L,Codigo="2-Ana"},
            new GerenciaComercialDA.VinculoUsuario {EmpresaId=20210705003L,Codigo="7-Supervisor"}
        });
        Check(variosDal.AgentesAutorizados.Count==3,"Deduplicar por empresa y código SAP; conservar varias asignaciones.");
        Check(variosDal.AgentesAutorizados.Count(a=>a.CodigoSap==2)==2,"Un mismo código en dos empresas conserva ambas identidades.");
        Check(unoDal.HuellaAlcance!=variosDal.HuellaAlcance,"La caché debe distinguir conjuntos de agentes.");
        var invalidoDal=new GerenciaComercialDA(new[] {
            new GerenciaComercialDA.VinculoUsuario {EmpresaId=99,Codigo="2-Ana"},
            new GerenciaComercialDA.VinculoUsuario {EmpresaId=20210705001L,Codigo="Ana"},
            new GerenciaComercialDA.VinculoUsuario {EmpresaId=20210705001L,Codigo="2 OR 1=1-Ana"}
        });
        Check(invalidoDal.AgentesAutorizados.Count==0 && invalidoDal.AsignacionesInvalidas==3,"Vínculos incompletos o inválidos nunca habilitan acceso general.");
        HanaHelper.Consultas.Clear(); HanaHelper.Parametros.Clear();
        try { new GerenciaComercialDA().Analytics(bolikFiltro,"general"); throw new Exception("DA sin alcance obtuvo datos."); }
        catch(UnauthorizedAccessException) { Check(HanaHelper.Consultas.Count==0,"Un alcance vacío no consulta SAP."); }
        try { unoDal.Analytics(analyticsFiltro,"agentes","FAES|2"); throw new Exception("Aceptó agente de otra empresa."); }
        catch(UnauthorizedAccessException) { Check(HanaHelper.Consultas.Count==0,"Mismo código de otra empresa no concede acceso."); }
        try { unoDal.Analytics(bolikFiltro,"agentes","BOLIK|7"); throw new Exception("Aceptó agente no asignado."); }
        catch(UnauthorizedAccessException) { Check(HanaHelper.Consultas.Count==0,"Modificar el agente de la petición no amplía el alcance."); }
        unoDal.Analytics(bolikFiltro,"general");
        Check(HanaHelper.Consultas[0].Contains("GC.\"Agente\"=H.\"SlpCode\"") && HanaHelper.Consultas[0].Split(new[] {"GC.\"Agente\"=H.\"SlpCode\""},StringSplitOptions.None).Length==3,"Facturas y créditos se restringen antes de agregar ambos períodos.");
        Check(!HanaHelper.Consultas[0].Contains("SBOESCOCESA") && HanaHelper.Parametros[0][0].Value.Equals("BOLIK") && HanaHelper.Parametros[0][1].Value.Equals(2),"La consulta y los parámetros usan únicamente la empresa y el agente permitidos.");
        Check(System.Text.RegularExpressions.Regex.Matches(HanaHelper.Consultas[0],@"\?").Count==HanaHelper.Parametros[0].Length,"Todos los parámetros ODBC conservan su posición.");
        HanaHelper.Consultas.Clear();
        unoDal.Catalogos(bolikFiltro);unoDal.Cobros(bolikFiltro);unoDal.TopProductos(bolikFiltro);unoDal.TopDimension(bolikFiltro,"clientes");
        Check(HanaHelper.Consultas.All(sql=>sql.Contains("GC_Alcance")) && HanaHelper.Consultas[0].Contains("GC.\"Agente\"=C.\"SlpCode\"") && HanaHelper.Consultas[0].Contains("GC.\"Agente\"=O.\"SlpCode\""),"Catálogos, cartera y pedidos respetan el alcance.");
        Check(HanaHelper.Consultas[1].Contains("C.\"CardCode\"=R.\"CardCode\"") && HanaHelper.Consultas[1].Contains("GC.\"Agente\"=C.\"SlpCode\""),"Cobros vinculados a la cartera asignada, sin totales globales.");
        HanaHelper.Consultas.Clear();
        unoDal.DetalleSap("ventas","BOLIK","123");
        Check(HanaHelper.Consultas.All(sql=>sql.Contains("GC.\"Agente\"=H.\"SlpCode\"")),"Encabezado y líneas del detalle verifican el agente autorizado.");
        var sqlScope=typeof(GerenciaComercialDA).GetMethod("ParteSql",BindingFlags.Instance|BindingFlags.NonPublic);
        string pedidosScope=(string)sqlScope.Invoke(unoDal,new object[]{"pedidosSql"});
        Check(pedidosScope.Contains("X.Empresa_Id=@gcEmpresa0") && pedidosScope.Contains("X.Vendedor COLLATE Latin1_General_BIN2=@gcNombre0") && pedidosScope.Contains("@gcOperador0"),"POS cruza empresa y vendedor con parámetros de alcance.");
        var nombres=new DataTable();nombres.Columns.Add("Empresa");nombres.Columns.Add("Codigo");nombres.Columns.Add("Nombre");nombres.Rows.Add("BOLIK","2","Ana SAP");
        HanaHelper.Resultados.Enqueue(nombres);HanaHelper.Consultas.Clear();
        var paramScope=typeof(GerenciaComercialDA).GetMethod("ParametrosAlcanceSql",BindingFlags.Instance|BindingFlags.NonPublic);
        using(var cmd=new System.Data.SqlClient.SqlCommand()){
            paramScope.Invoke(unoDal,new object[]{cmd});
            Check((long)cmd.Parameters["@gcEmpresa0"].Value==20210705001L && (string)cmd.Parameters["@gcNombre0"].Value=="Ana SAP" && (string)cmd.Parameters["@gcOperador0"].Value=="2-Ana","POS usa el nombre SAP inequívoco y el código completo asignado.");
        }
        Check(HanaHelper.Consultas[0].Contains("NOT EXISTS") && HanaHelper.Consultas[0].Contains("OT.\"SlpCode\"<>S.\"SlpCode\""),"Nombres SAP duplicados no vinculan datos POS ambiguos.");
        var nombresAsignados=new DataTable();nombresAsignados.Columns.Add("Codigo",typeof(int));nombresAsignados.Columns.Add("Nombre");
        nombresAsignados.Rows.Add(12,"GERENCIA");nombresAsignados.Rows.Add(21,"Duplicado");nombresAsignados.Rows.Add(22,"Duplicado");
        HanaHelper.Consultas.Clear();HanaHelper.Resultados.Enqueue(nombresAsignados);
        var resueltos=GerenciaComercialDA.ResolverAsignaciones(new[]{
            new GerenciaComercialDA.VinculoUsuario{EmpresaId=20210705001L,Codigo="GERENCIA"},
            new GerenciaComercialDA.VinculoUsuario{EmpresaId=20210705001L,Codigo="Duplicado"}
        });
        var resueltoDal=new GerenciaComercialDA(resueltos);
        Check(resueltoDal.AgentesAutorizados.Count==1 && resueltoDal.AgentesAutorizados[0].CodigoSap==12 && resueltoDal.AsignacionesInvalidas==1,"Nombres sin prefijo se resuelven solo si SAP tiene una coincidencia única.");
        Check(!HanaHelper.Consultas[0].Contains("GERENCIA") && HanaHelper.Parametros.Last().Length==2,"Los nombres asignados se envían parametrizados, sin ampliar la búsqueda.");
        HanaHelper.Consultas.Clear();GerenciaComercialDA.ResolverAsignaciones(uno);
        Check(HanaHelper.Consultas.Count==0,"Los vínculos con código SAP no requieren resolver nombres.");
        UsuarioEmpresaBL.Asignaciones[2]=uno.ToList();
        CustomHelper.UsuarioId=2;
        Func<GerenciaComercialController> crear=()=> {
            var c=new GerenciaComercialController();
            c.ControllerContext=new System.Web.Mvc.ControllerContext(new ContextoPrueba("usuario2"),new System.Web.Routing.RouteData(),c);
            return c;
        };
        var rechazos=new Func<GerenciaComercialController,System.Web.Mvc.ActionResult>[]{
            c=>c.AnalyticsPanel("FAES",desdeAvance,hastaAvance),
            c=>c.AnalyticsDetalle("agentes","BOLIK",desdeAvance,hastaAvance,agente:"BOLIK|999"),
            c=>c.AnalyticsPerfil("BOLIK",desdeAvance,hastaAvance,"BOLIK|999"),
            c=>c.AnalyticsExcel("perfil-agente","BOLIK",desdeAvance,hastaAvance,"BOLIK|999"),
            c=>c.Resumen("FAES",desdeAvance,hastaAvance,"GTQ"),
            c=>c.Listar("ventas","FAES",desdeAvance,hastaAvance,"","GTQ","","",""),
            c=>c.Detalle("ventas","FAES","123",""),
            c=>c.Exportar("ventas","FAES",desdeAvance,hastaAvance,"","GTQ","","",""),
            c=>c.Comparativo("agentes","FAES",desdeAvance,hastaAvance,"GTQ",""),
            c=>c.Avances("FAES","GTQ",rangos),
            c=>c.ExportarAvances("FAES","GTQ",rangos),
            c=>c.PdfAvances("FAES","GTQ",rangos),
            c=>c.Historico("agentes","FAES","2",today,"GTQ"),
            c=>c.ExportarComparativo("clientes","FAES",desdeAvance,hastaAvance,"GTQ","")
        };
        int rechazoIndice=0;
        foreach(var rechazar in rechazos){
            HanaHelper.Consultas.Clear();var c=crear();var resultado=rechazar(c);
            Check(c.Response.StatusCode==403 && resultado is System.Web.Mvc.JsonResult && HanaHelper.Consultas.Count==0,"Endpoint "+(rechazoIndice++)+" rechaza acceso ajeno antes de consultar fuentes. Estado="+c.Response.StatusCode+", consultas="+HanaHelper.Consultas.Count);
        }
        CustomHelper.UsuarioId=3;var vacio=crear();
        var alcanceVacio=(System.Web.Mvc.JsonResult)vacio.Alcance();
        Check(!(bool)alcanceVacio.Data.GetType().GetProperty("puedeConsultar").GetValue(alcanceVacio.Data,null),"Usuario sin registros recibe estado vacío explícito.");
        HanaHelper.Consultas.Clear();vacio.AnalyticsPanel("all",desdeAvance,hastaAvance);
        Check(vacio.Response.StatusCode==403 && HanaHelper.Consultas.Count==0,"Usuario sin vínculos no obtiene consolidado general.");
        UsuarioEmpresaBL.Asignaciones[3]=new List<GerenciaComercialDA.VinculoUsuario>{new GerenciaComercialDA.VinculoUsuario{EmpresaId=20210705003L,Codigo="2-Ana"}};
        CustomHelper.UsuarioId=3;var otro=crear();HanaHelper.Consultas.Clear();otro.AnalyticsFamilias("BOLIK");
        Check(otro.Response.StatusCode==403 && HanaHelper.Consultas.Count==0,"También el catálogo de familias verifica la empresa del usuario.");
        CustomHelper.UsuarioId=1;
        // Fixtures SQL reales del DAL: el motor de pruebas ejecuta las consultas, no una copia de sus agregaciones.
        string sqlFixturePath=Environment.GetEnvironmentVariable("GC_ANALYTICS_SQL_FIXTURES");
        if(!string.IsNullOrEmpty(sqlFixturePath)){
            int anio=DateTime.Today.Year;
            var escenarioDal=new GerenciaComercialDA(new[]{
                new GerenciaComercialDA.VinculoUsuario{EmpresaId=20210705001L,Codigo="2-Ana"},
                new GerenciaComercialDA.VinculoUsuario{EmpresaId=20210705001L,Codigo="7-Ana"},
                new GerenciaComercialDA.VinculoUsuario{EmpresaId=20210705003L,Codigo="2-Ana"}
            });
            var busquedasEscenario=new Dictionary<string,string>{
                {"search-unidad","DOC"},{"search-mixtas","UNIDADES MIXTAS"},{"search-agente","Ana"},
                {"search-empresa","FAES"},{"search-tipo","LOCAL"},{"search-indicador","SUBE"},
                {"search-decimal","200.00"},{"search-importe","200"},{"search-nombre","Cliente Beta"},{"search-interno","BOLIK|2"},
                {"search-combinada","160"},{"search-pagina","Producto"},{"count-producto","Producto"},{"count-vacio","No existe"}
            };
            var consultas=new List<object>();
            Action<string,string,string,string,string,string,string,int,int,IList<int>> capturar=(nombre,vista,empresa,clienteTerm,agenteTerm,codigoTerm,productoTerm,pagina,tamano,familiasTerm)=>{
                HanaHelper.Consultas.Clear();HanaHelper.Parametros.Clear();
                var filtroEscenario=new GerenciaComercialDA.Filtro{Empresa=empresa,Desde=new DateTime(anio,1,1),Hasta=new DateTime(anio,1,31),Pagina=pagina,Tamano=tamano,Buscar=busquedasEscenario.ContainsKey(nombre)?busquedasEscenario[nombre]:""};
                escenarioDal.Analytics(filtroEscenario,vista,agenteTerm,clienteTerm,codigoTerm,productoTerm,"current",true,familiasTerm,nombre.StartsWith("count-"),nombre.StartsWith("menores-")?2:0);
                consultas.Add(new{nombre,sql=HanaHelper.Consultas[0],parametros=HanaHelper.Parametros[0].Select(p=>p.Value is DateTime?(object)((DateTime)p.Value).ToString("yyyy-MM-dd",CultureInfo.InvariantCulture):p.Value).ToArray()});
            };
            capturar("clientes","clientes","","","","","",1,100,null);
            capturar("clientes-agente","clientes","BOLIK","","BOLIK|2","","",1,100,null);
            capturar("menores-clientes","clientes","BOLIK","","","","",1,2,null);
            capturar("menores-productos","producto-agente","BOLIK","","BOLIK|2","","",1,2,null);
            capturar("menores-familia","clientes","BOLIK","","BOLIK|2","","",1,2,new[]{106});
            capturar("clientes-producto","clientes","BOLIK","","BOLIK|2","","  p1 ",1,100,null);
            capturar("clientes-producto-nombre","clientes","BOLIK","","BOLIK|2","","producto uno",1,100,null);
            capturar("clientes-familia","clientes","BOLIK","","BOLIK|2","","",1,100,new[]{106});
            capturar("clientes-producto-familia","clientes","BOLIK","","BOLIK|2","","producto uno",1,100,new[]{106});
            capturar("productos-codigo","productos","BOLIK","C1","","","",1,100,null);
            capturar("productos-nombre","productos","BOLIK","  cliente alfa  ","","","",1,100,null);
            capturar("productos-sin-cliente","productos","BOLIK","","","","",1,100,null);
            capturar("producto-agente","producto-agente","BOLIK","C1","","","",1,100,null);
            capturar("combinados","producto-agente","BOLIK","cliente alfa","BOLIK|2","P1","producto uno",1,100,null);
            capturar("familias","producto-agente","BOLIK","C1","","","",1,100,new[]{105});
            capturar("literal","productos","BOLIK","%_\\","","","",1,100,null);
            capturar("apostrofe","productos","BOLIK","O'HARA","","","",1,100,null);
            capturar("sin-resultados","productos","BOLIK","NO EXISTE","","","",1,100,null);
            capturar("pagina-1","productos","BOLIK","C1","","","",1,1,null);
            capturar("pagina-2","productos","BOLIK","C1","","","",2,1,null);
            capturar("productos-todas","productos","","C1","","","",1,100,null);
            capturar("productos-blanco","productos","BOLIK","   ","","","",1,100,null);
            capturar("search-unidad","clientes","","","","","",1,100,null);
            capturar("search-mixtas","clientes","BOLIK","","","","",1,100,null);
            capturar("search-agente","producto-agente","BOLIK","","","","",1,100,null);
            capturar("search-empresa","clientes","","","","","",1,100,null);
            capturar("search-tipo","general","","","","","",1,100,null);
            capturar("search-indicador","agentes","","","","","",1,100,null);
            capturar("search-importe","clientes","BOLIK","","","","",1,100,null);
            capturar("search-decimal","clientes","BOLIK","","","","",1,100,null);
            capturar("search-nombre","clientes","BOLIK","","","","",1,100,null);
            capturar("search-interno","clientes","BOLIK","","","","",1,100,null);
            capturar("search-combinada","productos","BOLIK","C1","","","",1,100,null);
            capturar("search-pagina","productos","BOLIK","","","","",2,1,null);
            capturar("count-producto","productos","BOLIK","","","","",9,1,null);
            capturar("count-vacio","productos","BOLIK","","","","",9,1,null);
            // El alcance se antepone a cada consulta operativa: debe quedar SQL bien formado, empiece o no con WITH.
            var sintaxis=new List<object>();
            var filtroSintaxis=new GerenciaComercialDA.Filtro{Empresa="BOLIK",Moneda="GTQ",Desde=new DateTime(anio,1,1),Hasta=new DateTime(anio,1,31),Pagina=1,Tamano=10};
            Action<string,Action> revisarSintaxis=(nombre,consultar)=>{
                HanaHelper.Consultas.Clear();HanaHelper.Parametros.Clear();consultar();
                Check(HanaHelper.Consultas.Count>0,"Consulta con alcance emitida: "+nombre);
                for(int i=0;i<HanaHelper.Consultas.Count;i++){
                    string sql=HanaHelper.Consultas[i];
                    Check(sql.StartsWith("WITH GC_Alcance AS (",StringComparison.Ordinal) && System.Text.RegularExpressions.Regex.Matches(sql,@"\?").Count==HanaHelper.Parametros[i].Length,"Alcance y parámetros ODBC en posición: "+nombre);
                    sintaxis.Add(new{nombre=nombre+" "+(i+1),sql});
                }
            };
            foreach(string tipo in new[]{"ventas","notas","pedidos","clientes","productos","agentes"}) revisarSintaxis("detalle "+tipo,()=>escenarioDal.DetalleSap(tipo,"BOLIK","2"));
            foreach(string tipo in new[]{"ventas","pedidos","clientes","productos","agentes"}) revisarSintaxis("listado "+tipo,()=>escenarioDal.ListarSap(tipo,filtroSintaxis));
            foreach(string dimension in new[]{"agentes","clientes","productos"}){
                revisarSintaxis("comparativo "+dimension,()=>escenarioDal.Comparar(dimension,filtroSintaxis,"actual"));
                revisarSintaxis("histórico "+dimension,()=>escenarioDal.Historico(dimension,filtroSintaxis,"2"));
            }
            revisarSintaxis("familias PT",()=>escenarioDal.AnalyticsFamiliasPtBolik());
            revisarSintaxis("nombres POS",()=>{HanaHelper.Resultados.Enqueue(nombres);using(var cmd=new System.Data.SqlClient.SqlCommand())paramScope.Invoke(escenarioDal,new object[]{cmd});});
            revisarSintaxis("resumen",()=>{escenarioDal.VentasDiarias(filtroSintaxis);escenarioDal.Cobros(filtroSintaxis);escenarioDal.Catalogos(filtroSintaxis);escenarioDal.TopProductos(filtroSintaxis);escenarioDal.TopDimension(filtroSintaxis,"agentes");escenarioDal.TopDimension(filtroSintaxis,"clientes");});
            revisarSintaxis("avances",()=>escenarioDal.AvancesAgentes("BOLIK","GTQ",new[]{new GerenciaComercialDA.PeriodoAvance{Indice=0,Desde=new DateTime(anio-1,1,1),Hasta=new DateTime(anio-1,1,31)},new GerenciaComercialDA.PeriodoAvance{Indice=1,Desde=new DateTime(anio,1,1),Hasta=new DateTime(anio,1,31)}}));
            // Paridad con K66-Analytics-Agentes-03: todas las vistas, con VerTodo y con agentes asignados.
            var limitadoDal=new GerenciaComercialDA(new[]{
                new GerenciaComercialDA.VinculoUsuario{EmpresaId=20210705001L,Codigo="2-Comercial"},new GerenciaComercialDA.VinculoUsuario{EmpresaId=20210705001L,Codigo="7-Auxiliar"},
                new GerenciaComercialDA.VinculoUsuario{EmpresaId=20210705003L,Codigo="2-Comercial"},new GerenciaComercialDA.VinculoUsuario{EmpresaId=20210705004L,Codigo="2-Comercial"}
            });
            var paridad=new List<object>();
            Action<string,string,string,string,int[]> comparar=(vista,empresa,cliente,agente,familias)=>{
                foreach(bool total in new[]{true,false}){
                    HanaHelper.Consultas.Clear();HanaHelper.Parametros.Clear();
                    var dal=total?new GerenciaComercialDA(new GerenciaComercialDA.VinculoUsuario[0],true):limitadoDal;
                    dal.Analytics(new GerenciaComercialDA.Filtro{Empresa=empresa,Desde=new DateTime(anio,1,1),Hasta=new DateTime(anio,1,31),Pagina=1,Tamano=1000},vista,agente,cliente,familias:familias);
                    Check(HanaHelper.Consultas[0].Contains("GC_Alcance")!=total,"Solo VerTodo omite el alcance por agente: "+vista);
                    Check(System.Text.RegularExpressions.Regex.Matches(HanaHelper.Consultas[0],@"\?").Count==HanaHelper.Parametros[0].Length,"Parámetros ODBC en posición: "+vista);
                    paridad.Add(new{total,vista,empresa,cliente,agente,familias=familias??new int[0],sql=HanaHelper.Consultas[0],parametros=HanaHelper.Parametros[0].Select(p=>p.Value is DateTime?(object)((DateTime)p.Value).ToString("yyyy-MM-dd",CultureInfo.InvariantCulture):p.Value).ToArray()});
                }
            };
            foreach(string vista in new[]{"general","agentes","clientes","productos","producto-agente","tendencia","conteos"})
                foreach(string empresa in new[]{"","BOLIK","FAES","GRACO"}) comparar(vista,empresa,"","",null);
            foreach(string vista in new[]{"productos","producto-agente"}){comparar(vista,""," cl001 ","",null);comparar(vista,"BOLIK","EX0","",null);}
            foreach(string vista in new[]{"agentes","clientes","producto-agente","tendencia"})comparar(vista,"BOLIK","","",new[]{105});
            foreach(string vista in new[]{"agentes","producto-agente","tendencia"})comparar(vista,"","","BOLIK|2",null);
            var serializador=new System.Web.Script.Serialization.JavaScriptSerializer{MaxJsonLength=8*1024*1024};
            System.IO.File.WriteAllText(sqlFixturePath,serializador.Serialize(new{anio,consultas,sintaxis,paridad,alcance=limitadoDal.AgentesAutorizados.Select(a=>new{company=a.Empresa,code=a.CodigoSap})}),System.Text.Encoding.UTF8);
        }
        HanaHelper.Consultas.Clear();HanaHelper.Parametros.Clear();
        var clienteTermino="  O'Hara%_\\  ";
        DatosPrueba().Analytics(bolikFiltro,"productos",cliente:clienteTermino);
        Check(HanaHelper.Consultas[0].Contains("FROM M CROSS JOIN P WHERE UPPER(COALESCE(M.\"clientCode\",'')) LIKE ?") && HanaHelper.Consultas[0].Contains("FROM V GROUP BY \"company\",\"code\""),"Productos filtra código/nombre de cliente antes de agrupar.");
        Check(!HanaHelper.Consultas[0].Contains("O'Hara") && ParametrosComerciales(0).Count(p=>Convert.ToString(p.Value)=="%O'HARA\\%\\_\\\\%")==2,"Cliente normalizado y caracteres especiales parametrizados como texto literal.");
        Check(HanaHelper.Consultas[0].Contains("100*\"current\"/\"baseCurrent\""),"La participación usa el total de productos del cliente, como el original.");
        Check(System.Text.RegularExpressions.Regex.Matches(HanaHelper.Consultas[0],@"\?").Count==HanaHelper.Parametros[0].Length,"Cliente conserva las posiciones ODBC y no duplica parámetros.");
        HanaHelper.Consultas.Clear();DatosPrueba().Analytics(bolikFiltro,"clientes");
        Check(HanaHelper.Consultas[0].Contains("GROUP BY \"company\",\"clientCode\"), G AS") && HanaHelper.Consultas[0].Contains("MIN(\"agent\")=MAX(\"agent\")"),"Una fila por cliente y empresa; varios agentes se detectan por su nombre.");
        Check(HanaHelper.Consultas[0].Contains("'UNIDADES MIXTAS'") && HanaHelper.Consultas[0].Contains("THEN SUM(\"qtyCurrent\") ELSE NULL END"),"Las unidades mixtas no producen cantidades combinadas.");
        HanaHelper.Consultas.Clear();HanaHelper.Parametros.Clear();
        DatosPrueba().Analytics(bolikFiltro,"clientes","BOLIK|2",producto:clienteTermino,familias:new[] {105});
        var clienteParametros=ParametrosComerciales(0);
        Check(HanaHelper.Consultas[0].Contains("FROM M CROSS JOIN P WHERE UPPER(COALESCE(M.\"code\",'')) LIKE ? ESCAPE '\\' OR UPPER(COALESCE(M.\"name\",'')) LIKE ?") && HanaHelper.Consultas[0].Contains("GROUP BY \"company\",\"clientCode\"), G AS"),"Clientes filtra código/nombre de producto antes de agrupar.");
        Check(clienteParametros.Length==16 && Convert.ToInt32(clienteParametros[5].Value)==105 && clienteParametros.Skip(6).Take(2).All(p=>Convert.ToString(p.Value)=="%O'HARA\\%\\_\\\\%") && Convert.ToString(clienteParametros[8].Value)=="BOLIK|2" && Convert.ToString(clienteParametros[13].Value)=="%","Orden posicional ODBC: familias, producto y agente; el producto no se busca en el nombre del cliente.");
        Check(!HanaHelper.Consultas[0].Contains("O'Hara") && System.Text.RegularExpressions.Regex.Matches(HanaHelper.Consultas[0],@"\?").Count==HanaHelper.Parametros[0].Length,"Producto comprado viaja como parámetro.");
        var mixtoExcel=new DataTable();
        mixtoExcel.Columns.Add("company");mixtoExcel.Columns.Add("code");mixtoExcel.Columns.Add("unit");mixtoExcel.Columns.Add("qtyCurrent",typeof(decimal));mixtoExcel.Columns.Add("current",typeof(decimal));mixtoExcel.Columns.Add("total",typeof(int));
        mixtoExcel.Rows.Add("BOLIK","C1","UNIDADES MIXTAS",DBNull.Value,160m,1);
        HanaHelper.Resultados.Enqueue(mixtoExcel);
        var excelCliente=controller.AnalyticsExcel("clientes","BOLIK",desdeAvance,hastaAvance,cliente:"alfa") as System.Web.Mvc.FileContentResult;
        Check(excelCliente!=null,"Clientes consolidados genera un Excel.");
        using(var libroCliente=new OfficeOpenXml.ExcelPackage(new System.IO.MemoryStream(excelCliente.FileContents))){
            var hoja=libroCliente.Workbook.Worksheets["Clientes"];
            Check(Convert.ToString(hoja.Cells[4,1].Value)=="Cliente: alfa","Excel identifica el filtro de cliente.");
            Check(hoja.Cells[6,ColumnaExcel(hoja,"Cantidad actual")].Value==null && Convert.ToDouble(hoja.Cells[6,ColumnaExcel(hoja,"Venta año actual")].Value)==160d,"Excel conserva cantidad no aplicable vacía y venta numérica consolidada.");
        }
        HanaHelper.Resultados.Enqueue(catalogo);HanaHelper.Resultados.Enqueue(mixtoExcel);
        var excelAgente=controller.AnalyticsExcel("clientes","BOLIK",desdeAvance,hastaAvance,"BOLIK|2",producto:"P1",familias:"105") as System.Web.Mvc.FileContentResult;
        using(var libroAgente=new OfficeOpenXml.ExcelPackage(new System.IO.MemoryStream(excelAgente.FileContents)))
            Check(Convert.ToString(libroAgente.Workbook.Worksheets["Clientes"].Cells[4,1].Value)=="Agente: BOLIK|2 · Familias: PT Empaques (105) · Producto: P1","Excel de clientes del agente identifica familias y producto.");
        HanaHelper.Consultas.Clear();HanaHelper.Parametros.Clear();HanaHelper.Resultados.Enqueue(catalogo);HanaHelper.Resultados.Enqueue(mixtoExcel);
        var clientesFamilia=(System.Web.Mvc.JsonResult)crear().AnalyticsDetalle("clientes","BOLIK",desdeAvance,hastaAvance,"BOLIK|2",producto:"P1",familias:"105");
        Check(Convert.ToInt32(clientesFamilia.Data.GetType().GetProperty("total").GetValue(clientesFamilia.Data,null))==1&&HanaHelper.Consultas.Count==2&&HanaHelper.Consultas[1].Contains("I.\"ItmsGrpCod\" IN (?)"),"El detalle de clientes acepta familias PT.");
        foreach(string vistaSinFamilias in new[] {"productos","agentes","general"}) {
            HanaHelper.Consultas.Clear();
            var detalleRechazado=crear();detalleRechazado.AnalyticsDetalle(vistaSinFamilias,"BOLIK",desdeAvance,hastaAvance,familias:"105");
            var excelRechazado=crear();excelRechazado.AnalyticsExcel(vistaSinFamilias,"BOLIK",desdeAvance,hastaAvance,familias:"105");
            Check(detalleRechazado.Response.StatusCode==400&&excelRechazado.Response.StatusCode==400&&HanaHelper.Consultas.Count==0,"Familias fuera del perfil se rechazan sin consultar: "+vistaSinFamilias);
        }
        HanaHelper.Consultas.Clear();HanaHelper.Parametros.Clear();
        var buscarEspecial=(GerenciaComercialDA.Filtro)Invoke("AnalyticsFiltro","BOLIK",desdeAvance,hastaAvance,1,25,"50%_\\");
        DatosPrueba().Analytics(buscarEspecial,"clientes");
        Check(ParametrosComerciales(0).Any(p=>p.ParameterName=="search"&&Convert.ToString(p.Value)=="%50\\%\\_\\\\%"),"La búsqueda general trata los comodines como texto literal.");
        var busquedaSql=typeof(GerenciaComercialDA).GetMethod("AnalyticsBusqueda",BindingFlags.Static|BindingFlags.NonPublic);
        string camposCliente=(string)busquedaSql.Invoke(null,new object[]{"clientes"});
        Check(camposCliente.Contains("G.\"unit\"")&&camposCliente.Contains("G.\"agent\"")&&camposCliente.Contains("G.\"current\"")&&!camposCliente.Contains("agentKey")&&!camposCliente.Contains("rowNumber"),"Buscar usa campos de negocio y excluye claves internas.");
        var paginaVacia=new DataTable();
        var conteoPagina=new DataTable();conteoPagina.Columns.Add("total",typeof(int));conteoPagina.Rows.Add(2);
        var paginaFinal=new DataTable();paginaFinal.Columns.Add("code");paginaFinal.Columns.Add("total",typeof(int));paginaFinal.Rows.Add("P1",2);
        HanaHelper.Consultas.Clear();HanaHelper.Parametros.Clear();
        HanaHelper.Resultados.Enqueue(catalogo);
        HanaHelper.Resultados.Enqueue(paginaVacia);
        HanaHelper.Resultados.Enqueue(conteoPagina);
        HanaHelper.Resultados.Enqueue(paginaFinal);
        var recuperado=(System.Web.Mvc.JsonResult)crear().AnalyticsDetalle("producto-agente","BOLIK",desdeAvance,hastaAvance,"BOLIK|2",cliente:"C1",codigo:"P1",buscar:"UN",pagina:9,tamano:1,familias:"105");
        Check(Convert.ToInt32(recuperado.Data.GetType().GetProperty("pagina").GetValue(recuperado.Data,null))==2&&Convert.ToInt32(recuperado.Data.GetType().GetProperty("total").GetValue(recuperado.Data,null))==2,"Una página fuera de rango recupera la última página válida.");
        Check(HanaHelper.Consultas.Count==4&&HanaHelper.Consultas[2].EndsWith("SELECT COUNT(*) AS \"total\" FROM R"),"Solo páginas vacías posteriores a la primera requieren conteo de recuperación.");
        Check(HanaHelper.Parametros.Skip(1).All(ps=>ps.Any(p=>p.ParameterName=="clientCode"&&Convert.ToString(p.Value)=="%C1%")&&ps.Any(p=>p.ParameterName=="familia"&&Convert.ToInt32(p.Value)==105)&&ps.Any(p=>p.ParameterName=="search"&&Convert.ToString(p.Value)=="%UN%")),"Conteo y recuperación mantienen cliente, familia, búsqueda y alcance.");
        var sinFilas=new DataTable();sinFilas.Columns.Add("total",typeof(int));sinFilas.Rows.Add(0);
        HanaHelper.Consultas.Clear();HanaHelper.Resultados.Enqueue(paginaVacia);HanaHelper.Resultados.Enqueue(sinFilas);
        var sinPagina=(System.Web.Mvc.JsonResult)crear().AnalyticsDetalle("productos","BOLIK",desdeAvance,hastaAvance,pagina:20);
        Check(Convert.ToInt32(sinPagina.Data.GetType().GetProperty("pagina").GetValue(sinPagina.Data,null))==1&&Convert.ToInt32(sinPagina.Data.GetType().GetProperty("total").GetValue(sinPagina.Data,null))==0&&HanaHelper.Consultas.Count==2,"Un conjunto eliminado vuelve a página uno sin repetir consultas.");
        HanaHelper.Consultas.Clear();
        HanaHelper.Resultados.Enqueue(paginaVacia);HanaHelper.Resultados.Enqueue(conteoPagina);HanaHelper.Resultados.Enqueue(paginaVacia);HanaHelper.Resultados.Enqueue(paginaFinal);
        var cambiado=(System.Web.Mvc.JsonResult)crear().AnalyticsDetalle("productos","BOLIK",desdeAvance,hastaAvance,pagina:20,tamano:1);
        Check(Convert.ToInt32(cambiado.Data.GetType().GetProperty("pagina").GetValue(cambiado.Data,null))==1&&HanaHelper.Consultas.Count==4,"Una segunda reducción concurrente recupera la primera página con un reintento acotado.");
        HanaHelper.Resultados.Enqueue(mixtoExcel);
        var contextoExcel=controller.AnalyticsExcel("clientes","BOLIK",desdeAvance,hastaAvance,buscar:"UNIDADES MIXTAS",codigo:"C1") as System.Web.Mvc.FileContentResult;
        using(var libroBusqueda=new OfficeOpenXml.ExcelPackage(new System.IO.MemoryStream(contextoExcel.FileContents))){
            string contexto=Convert.ToString(libroBusqueda.Workbook.Worksheets["Clientes"].Cells[4,1].Value);
            Check(contexto.Contains("Búsqueda: UNIDADES MIXTAS")&&contexto.Contains("Código de cliente: C1"),"Excel identifica los filtros de búsqueda y código de la vista.");
        }
        Check(camposCliente.Contains("G.\"code\"),'')) LIKE B.\"Termino\"")&&camposCliente.Contains("G.\"current\"),'')) LIKE B.\"Numero\""),"Los códigos conservan texto literal y los importes usan su patrón numérico.");
        // Permiso VerTodo: amplía Analytics sin asignaciones y no abre Consultas operativas.
        CustomHelper.UsuarioId=99; RolBL.VerTodo=true;
        var vendedores=new DataTable();vendedores.Columns.Add("company");vendedores.Columns.Add("agentCode",typeof(int));vendedores.Columns.Add("agent");
        vendedores.Rows.Add("GRACO",-1,"Sin vendedor");vendedores.Rows.Add("FAES",5,"Ana");
        HanaHelper.Consultas.Clear();HanaHelper.Resultados.Clear();HanaHelper.Resultados.Enqueue(vendedores);
        var alcanceTotal=((System.Web.Mvc.JsonResult)crear().Alcance()).Data;
        Check((bool)alcanceTotal.GetType().GetProperty("alcanceTotal").GetValue(alcanceTotal,null) && ((string[])alcanceTotal.GetType().GetProperty("empresas").GetValue(alcanceTotal,null)).Length==2,"VerTodo publica todos los vendedores de SAP.");
        Check(RolBL.UltimoPermiso=="Control.GerenciaComercial.VerTodo" && HanaHelper.Consultas[0].Contains("NOT IN ('OTROS','EMPLEADOS')"),"El alcance total depende del permiso y conserva las exclusiones.");
        HanaHelper.Consultas.Clear();var totalPanel=crear();
        for(int i=0;i<5;i++)HanaHelper.Resultados.Enqueue(new DataTable());
        totalPanel.AnalyticsPanel("all",desdeAvance,hastaAvance);
        Check(totalPanel.Response.StatusCode!=403 && HanaHelper.Consultas.Count==5 && HanaHelper.Consultas.All(q=>!q.Contains("GC_Alcance")&&q.Contains("SBOBOLIK")&&q.Contains("SBOESCOCESA")&&q.Contains("SBO_GRACO")),"VerTodo consulta las tres empresas completas.");
        HanaHelper.Consultas.Clear();var negativo=crear();HanaHelper.Resultados.Enqueue(new DataTable());
        negativo.AnalyticsDetalle("agentes","GRACO",desdeAvance,hastaAvance,agente:"GRACO|-1");
        Check(HanaHelper.Consultas.Count==1,"VerTodo admite el vendedor SAP -1.");
        foreach(string agenteInvalido in new[]{"GRACO|x","OTRA|2","FAES|2","2"}){
            HanaHelper.Consultas.Clear();var c=crear();c.AnalyticsDetalle("agentes","GRACO",desdeAvance,hastaAvance,agente:agenteInvalido);
            Check(c.Response.StatusCode==400 && HanaHelper.Consultas.Count==0,"VerTodo rechaza un agente inválido: "+agenteInvalido);
        }
        foreach(var operativa in new Func<GerenciaComercialController,System.Web.Mvc.ActionResult>[]{c=>c.Resumen("FAES",desdeAvance,hastaAvance,"GTQ"),c=>c.Listar("ventas","FAES",desdeAvance,hastaAvance,"","GTQ","","",""),c=>c.Comparativo("agentes","FAES",desdeAvance,hastaAvance,"GTQ","")}){
            HanaHelper.Consultas.Clear();var c=crear();operativa(c);
            Check(c.Response.StatusCode==403 && HanaHelper.Consultas.Count==0,"VerTodo no amplía Consultas operativas.");
        }
        RolBL.VerTodo=false;HanaHelper.Consultas.Clear();var sinPermiso=crear();sinPermiso.AnalyticsPanel("all",desdeAvance,hastaAvance);
        Check(sinPermiso.Response.StatusCode==403 && HanaHelper.Consultas.Count==0,"Sin VerTodo ni asignaciones no hay acceso.");
        CustomHelper.UsuarioId=1;
        Console.WriteLine("OK: " + _passed + " verificaciones de filtros, privacidad, detalle, avances y Analytics.");
        return 0;
    }
}
