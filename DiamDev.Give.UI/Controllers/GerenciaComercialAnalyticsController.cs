using System;
using System.Collections.Generic;
using System.Data;
using System.Linq;
using System.Globalization;
using System.Web.Mvc;
using DiamDev.Give.DAL;
using OfficeOpenXml;
using OfficeOpenXml.Style;

namespace DiamDev.Give.UI.Controllers
{
    public sealed partial class GerenciaComercialController
    {
        [HttpGet]
        public ActionResult Operaciones() { Response.Cache.SetNoStore(); return View(); }

        private static GerenciaComercialDA.Filtro AnalyticsFiltro(string empresa, string desde, string hasta, string moneda, int pagina = 1, int tamano = 25, string buscar = "")
        {
            var f = FiltroValido(empresa == "all" ? "" : empresa, desde, hasta, buscar, moneda, pagina, tamano);
            if (f.Moneda != "GTQ" && f.Moneda != "USD") throw new ArgumentException("Seleccione GTQ o USD.");
            ValidarComparacion(f);
            return f;
        }
        private static void AnalyticsTexto(params string[] valores)
        {
            if (valores.Any(v => v != null && v.Length > 100)) throw new ArgumentException("Filtro demasiado largo.");
        }
        private sealed class AnalyticsFamiliasSeleccionadas
        {
            public int[] Codigos { get; set; }
            public string Descripcion { get; set; }
        }
        private static int[] AnalyticsCodigosFamilia(string familias)
        {
            if (string.IsNullOrWhiteSpace(familias)) return null;
            if (familias.Length > 1100) throw new ArgumentException("Selección de familias demasiado larga.");
            var partes = familias.Split(',');
            if (partes.Length > 100) throw new ArgumentException("Seleccione hasta 100 familias.");
            var codigos = new List<int>();
            foreach (string parte in partes) {
                int codigo;
                if (parte.Length == 0 || parte.Length > 9 || parte.Any(c => c < '0' || c > '9') || !int.TryParse(parte, NumberStyles.None, CultureInfo.InvariantCulture, out codigo))
                    throw new ArgumentException("Código de familia inválido.");
                codigos.Add(codigo);
            }
            return codigos.Distinct().OrderBy(c => c).ToArray();
        }
        private AnalyticsFamiliasSeleccionadas AnalyticsSeleccionarFamilias(string empresa, string agente, string familias, bool perfil)
        {
            var codigos = AnalyticsCodigosFamilia(familias);
            if (codigos == null && !(perfil && empresa == "BOLIK")) return null;
            if (empresa != "BOLIK" || (!string.IsNullOrEmpty(agente) && !agente.StartsWith("BOLIK|", StringComparison.Ordinal)))
                throw new ArgumentException("Las familias PT corresponden al perfil de BOLIK.");
            var catalogo = _datos.AnalyticsFamiliasPtBolik().Rows.Cast<DataRow>().ToList();
            if (catalogo.Count == 0) throw new ArgumentException("No se encontraron familias PT con artículos en BOLIK.");
            var permitidos = new HashSet<int>(catalogo.Select(r => Convert.ToInt32(r["code"])));
            if (codigos == null) codigos = permitidos.OrderBy(c => c).ToArray();
            if (codigos.Length > 100 || codigos.Any(c => !permitidos.Contains(c))) throw new ArgumentException("Seleccione familias PT vigentes de BOLIK.");
            return new AnalyticsFamiliasSeleccionadas {
                Codigos = codigos,
                Descripcion = string.Join("; ", catalogo.Where(r => codigos.Contains(Convert.ToInt32(r["code"]))).Select(r => Convert.ToString(r["name"]) + " (" + Convert.ToString(r["code"]) + ")"))
            };
        }
        [HttpGet]
        public ActionResult AnalyticsFamilias(string empresa)
        {
            Response.Cache.SetNoStore();
            try {
                if ((empresa ?? "").Trim().ToUpperInvariant() != "BOLIK") throw new ArgumentException("Seleccione BOLIK para consultar sus familias PT.");
                return JsonGrande(new { rows = Filas(_datos.AnalyticsFamiliasPtBolik()) });
            } catch (Exception ex) { return Error(ex); }
        }
        [HttpGet]
        public ActionResult AnalyticsPanel(string empresa, string desde, string hasta, string moneda, bool origen = false)
        {
            Response.Cache.SetNoStore();
            try {
                var f = AnalyticsFiltro(empresa, desde, hasta, "GTQ", 1, MaximoExportacion);
                var agentes = _datos.Analytics(f,"agentes",origen:true,soloLocal:true);
                if (agentes.Rows.Count > 0 && Convert.ToInt32(agentes.Rows[0]["total"]) > MaximoExportacion) throw new ArgumentException("Más de 10,000 agentes con movimientos. Seleccione una empresa.");
                return JsonGrande(new { general=Filas(_datos.Analytics(f,"general",origen:true,soloLocal:true)), tendencia=Filas(_datos.Analytics(f,"tendencia",origen:true,soloLocal:true)), agentes=Filas(agentes), productos=Filas(_datos.Analytics(new GerenciaComercialDA.Filtro { Empresa=f.Empresa,Desde=f.Desde,Hasta=f.Hasta,Moneda=f.Moneda,Pagina=1,Tamano=5 },"productos",origen:true,soloLocal:true)), conteos=Filas(_datos.Analytics(f,"conteos",origen:true,soloLocal:true)), actualizado=DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") });
            } catch(Exception ex) { return Error(ex); }
        }
        [HttpGet]
        public ActionResult AnalyticsDetalle(string vista, string empresa, string desde, string hasta, string moneda, string agente="", string cliente="", string codigo="", string producto="", string buscar="", string orden="current", bool descendente=true, int pagina=1, int tamano=25, bool origen=false, string familias=null)
        {
            Response.Cache.SetNoStore();
            try {
                AnalyticsTexto(agente,cliente,codigo,producto,orden);
                if (!new[] {"general","agentes","clientes","productos","producto-agente"}.Contains(vista)) throw new ArgumentException("Vista inválida.");
                var f=AnalyticsFiltro(empresa,desde,hasta,moneda,pagina,Math.Min(100,tamano),buscar);
                _datos.ValidarAgente(f.Empresa,agente,true);
                if (!string.IsNullOrWhiteSpace(familias) && vista != "producto-agente") throw new ArgumentException("El filtro de familias se aplica al detalle de productos del perfil.");
                var seleccion=AnalyticsSeleccionarFamilias(f.Empresa,agente,familias,false);
                var tabla=_datos.Analytics(f,vista,agente,cliente,codigo,producto,orden,descendente,origen,seleccion == null ? null : seleccion.Codigos);
                int total=tabla.Rows.Count==0?0:Convert.ToInt32(tabla.Rows[0]["total"]);
                if (tabla.Rows.Count==0 && f.Pagina>1) {
                    var conteo=_datos.Analytics(f,vista,agente,cliente,codigo,producto,orden,descendente,origen,seleccion == null ? null : seleccion.Codigos,true);
                    total=Convert.ToInt32(conteo.Rows[0]["total"]);
                    f.Pagina=Math.Max(1,Math.Min(f.Pagina,(int)Math.Ceiling(total/(double)f.Tamano)));
                    if (total>0) {
                        tabla=_datos.Analytics(f,vista,agente,cliente,codigo,producto,orden,descendente,origen,seleccion == null ? null : seleccion.Codigos);
                        // Si el conjunto volvió a cambiar entre lecturas, recuperar una vez la primera página.
                        if (tabla.Rows.Count==0 && f.Pagina>1) {
                            f.Pagina=1;
                            tabla=_datos.Analytics(f,vista,agente,cliente,codigo,producto,orden,descendente,origen,seleccion == null ? null : seleccion.Codigos);
                        }
                        total=tabla.Rows.Count==0?0:Convert.ToInt32(tabla.Rows[0]["total"]);
                    }
                    if (total==0) f.Pagina=1;
                }
                return JsonGrande(new {rows=Filas(tabla),total,pagina=f.Pagina});
            } catch(Exception ex) { return Error(ex); }
        }
        [HttpGet]
        public ActionResult AnalyticsPerfil(string empresa, string desde, string hasta, string moneda, string agente, bool origen=false, string familias=null)
        {
            Response.Cache.SetNoStore();
            try {
                AnalyticsTexto(agente);
                if (string.IsNullOrWhiteSpace(agente)) throw new ArgumentException("Seleccione un agente.");
                var f=AnalyticsFiltro(empresa,desde,hasta,moneda,1,10);
                _datos.ValidarAgente(f.Empresa,agente,true);
                var seleccion=AnalyticsSeleccionarFamilias(f.Empresa,agente,familias,true);
                return JsonGrande(new { ventas=Filas(_datos.Analytics(f,"agentes",agente,origen:origen,familias:seleccion == null ? null : seleccion.Codigos)), tendencia=Filas(_datos.Analytics(f,"tendencia",agente,origen:origen,familias:seleccion == null ? null : seleccion.Codigos)), clientes=Filas(_datos.Analytics(f,"clientes-ranking",agente,origen:origen,familias:seleccion == null ? null : seleccion.Codigos)), productos=Filas(_datos.Analytics(f,"producto-agente",agente,origen:origen,familias:seleccion == null ? null : seleccion.Codigos)), conteos=Filas(_datos.Analytics(f,"conteos",agente,origen:origen,familias:seleccion == null ? null : seleccion.Codigos)) });
            } catch(Exception ex) { return Error(ex); }
        }
        [HttpGet]
        public ActionResult AnalyticsExcel(string vista, string empresa, string desde, string hasta, string moneda, string agente="", string cliente="", string codigo="", string producto="", string buscar="", string orden="current", bool descendente=true, bool origen=false, string familias=null)
        {
            Response.Cache.SetNoStore();
            try {
                AnalyticsTexto(agente,cliente,codigo,producto,orden);
                var vistas = vista=="dashboard" ? new[] {"general","agentes","clientes","productos","producto-agente"} : vista=="perfil-agente" ? new[] {"agentes","clientes","producto-agente"} : new[] {vista};
                if (vistas.Any(v=>!new[] {"general","agentes","clientes","productos","producto-agente"}.Contains(v))) throw new ArgumentException("Vista inválida.");
                var soloLocal = vista == "dashboard";
                if (soloLocal) origen = true;
                var f=AnalyticsFiltro(empresa,desde,hasta,soloLocal ? "GTQ" : moneda,1,MaximoExportacion,buscar);
                _datos.ValidarAgente(f.Empresa,agente,true);
                if (!string.IsNullOrWhiteSpace(familias) && vista != "perfil-agente" && vista != "producto-agente") throw new ArgumentException("El filtro de familias se aplica al perfil o a su detalle de productos.");
                var seleccion=AnalyticsSeleccionarFamilias(f.Empresa,agente,familias,vista == "perfil-agente");
                using(var paquete=new ExcelPackage()) {
                    foreach(string dimension in vistas) {
                        var tabla=_datos.Analytics(f,dimension,agente,cliente,codigo,producto,orden,descendente,origen,seleccion == null ? null : seleccion.Codigos,soloLocal:soloLocal);
                        if(tabla.Rows.Count>0 && Convert.ToInt32(tabla.Rows[0]["total"])>MaximoExportacion) throw new ArgumentException("La exportación supera 10,000 filas por vista. Reduzca el rango o filtre.");
                        var hoja=paquete.Workbook.Worksheets.Add(dimension);
                        var columnas=tabla.Columns.Cast<DataColumn>().Where(c=>!new[] {"rowNumber","total"}.Contains(c.ColumnName)).ToList();
                        hoja.Cells[1,1].Value="K66 Analytics · "+dimension+" · "+f.Moneda+(soloLocal ? " · LOCAL sin IVA" : "");
                        hoja.Cells[2,1].Value=(empresa??"Todas")+" · "+f.Desde.ToString("yyyy-MM-dd")+" al "+f.Hasta.ToString("yyyy-MM-dd");
                        hoja.Cells[3,1].Value=(soloLocal ? "Ventas LOCAL sin IVA; importes locales SAP en GTQ. " : "Neto de líneas; moneda documental. ")+(soloLocal && dimension=="productos" ? "Un registro por empresa y producto. Unidades mixtas sin cantidad agregada. " : "Cantidades separadas por unidad. ")+"Agentes vinculados al usuario. Cobertura: "+(origen?"Exclusiones Analytics":"Completa");
                        string contexto = vista == "perfil-agente" || seleccion != null ? "Agente: " + agente + " · Familias: " + (seleccion == null ? "Todas" : seleccion.Descripcion) : "";
                        if (!string.IsNullOrWhiteSpace(cliente)) contexto += (contexto.Length > 0 ? " · " : "") + "Cliente: " + cliente.Trim();
                        if (!string.IsNullOrWhiteSpace(agente) && vista != "perfil-agente" && seleccion == null) contexto += (contexto.Length > 0 ? " · " : "") + "Agente: " + agente;
                        if (!string.IsNullOrWhiteSpace(buscar)) contexto += (contexto.Length > 0 ? " · " : "") + "Búsqueda: " + buscar.Trim();
                        if (!string.IsNullOrWhiteSpace(codigo)) contexto += (contexto.Length > 0 ? " · " : "") + (dimension=="clientes" ? "Código de cliente: " : "Código de producto: ") + codigo.Trim();
                        if (!string.IsNullOrWhiteSpace(producto)) contexto += (contexto.Length > 0 ? " · " : "") + "Producto: " + producto.Trim();
                        if (contexto.Length > 0) hoja.Cells[4,1].Value=CeldaSegura(contexto);
                        var etiquetas = new Dictionary<string,string> { {"company","Empresa"},{"agent","Agente"},{"agentCode","Código agente SAP"},{"agentKey","Empresa y agente"},{"code","Código"},{"name","Nombre"},{"unit","Unidad"},{"current","Venta actual"},{"previous","Venta anterior"},{"qtyCurrent","Cantidad actual"},{"qtyPrevious","Cantidad anterior"},{"diff","Diferencia"},{"growth","Variación %"},{"participation","Participación empresa %"},{"rank","Ranking"},{"indicator","Indicador"},{"type","Tipo"} };
                        for(int c=0;c<columnas.Count;c++) { string key=columnas[c].ColumnName; hoja.Cells[5,c+1].Value=etiquetas.ContainsKey(key)?etiquetas[key]:key; }
                        for(int r=0;r<tabla.Rows.Count;r++) for(int c=0;c<columnas.Count;c++) {
                            var valor=tabla.Rows[r][columnas[c]];
                            var celda=hoja.Cells[r+6,c+1];
                            celda.Value=valor==DBNull.Value ? null : valor is string ? CeldaSegura(valor) : valor;
                            if(valor!=DBNull.Value && new[] {"growth","participation"}.Contains(columnas[c].ColumnName)) { celda.Value=Convert.ToDecimal(valor)/100m; celda.Style.Numberformat.Format="0.00%"; }
                            else if(valor is decimal || valor is double) celda.Style.Numberformat.Format="#,##0.00;[Red](#,##0.00)";
                        }
                        hoja.Cells[5,1,5,Math.Max(1,columnas.Count)].Style.Font.Bold=true;
                        hoja.Cells[5,1,5,Math.Max(1,columnas.Count)].Style.Font.Color.SetColor(System.Drawing.Color.White);
                        hoja.Cells[5,1,5,Math.Max(1,columnas.Count)].Style.Fill.PatternType=ExcelFillStyle.Solid;
                        hoja.Cells[5,1,5,Math.Max(1,columnas.Count)].Style.Fill.BackgroundColor.SetColor(System.Drawing.Color.FromArgb(21,55,83));
                        hoja.View.FreezePanes(6,1);
                        if(columnas.Count>0) hoja.Cells[5,1,Math.Max(6,tabla.Rows.Count+5),columnas.Count].AutoFilter=true;
                        hoja.Cells[hoja.Dimension.Address].AutoFitColumns(10,45);
                    }
                    return File(paquete.GetAsByteArray(),"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","K66-Analytics-"+DateTime.Today.ToString("yyyyMMdd")+".xlsx");
                }
            } catch(Exception ex) { return Error(ex); }
        }
    }
}
