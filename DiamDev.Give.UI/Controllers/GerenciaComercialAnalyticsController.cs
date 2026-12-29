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

        /// <summary>Mismo máximo de filas por hoja que el Excel de K66-Analytics-Agentes-03.</summary>
        private const int MaximoAnalytics = 40000;

        // Analytics no filtra por moneda: todo se expresa en quetzales con LineTotal, la moneda local de SAP.
        private static GerenciaComercialDA.Filtro AnalyticsFiltro(string empresa, string desde, string hasta, int pagina = 1, int tamano = 25, string buscar = "")
        {
            if (tamano > MaximoAnalytics) throw new ArgumentException("Tamaño de página inválido.");
            var f = FiltroValido(empresa == "all" ? "" : empresa, desde, hasta, buscar, "GTQ", pagina, Math.Min(tamano, MaximoExportacion));
            f.Tamano = tamano;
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
        public ActionResult AnalyticsPanel(string empresa, string desde, string hasta)
        {
            Response.Cache.SetNoStore();
            try {
                var f = AnalyticsFiltro(empresa, desde, hasta, 1, MaximoAnalytics);
                var agentes = _datos.Analytics(f,"agentes");
                if (agentes.Rows.Count > 0 && Convert.ToInt32(agentes.Rows[0]["total"]) > MaximoAnalytics) throw new ArgumentException("Demasiados agentes con movimientos. Seleccione una empresa.");
                return JsonGrande(new { general=Filas(_datos.Analytics(f,"general")), tendencia=Filas(_datos.Analytics(f,"tendencia")), agentes=Filas(agentes), productos=Filas(_datos.Analytics(new GerenciaComercialDA.Filtro { Empresa=f.Empresa,Desde=f.Desde,Hasta=f.Hasta,Pagina=1,Tamano=5 },"productos")), conteos=Filas(_datos.Analytics(f,"conteos")), actualizado=DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") });
            } catch(Exception ex) { return Error(ex); }
        }
        [HttpGet]
        public ActionResult AnalyticsDetalle(string vista, string empresa, string desde, string hasta, string agente="", string cliente="", string codigo="", string producto="", string buscar="", string orden="current", bool descendente=true, int pagina=1, int tamano=25, string familias=null)
        {
            Response.Cache.SetNoStore();
            try {
                AnalyticsTexto(agente,cliente,codigo,producto,orden);
                if (!new[] {"general","agentes","clientes","productos","producto-agente"}.Contains(vista)) throw new ArgumentException("Vista inválida.");
                var f=AnalyticsFiltro(empresa,desde,hasta,pagina,Math.Min(100,tamano),buscar);
                _datos.ValidarAgenteAnalytics(f.Empresa,agente);
                if (!string.IsNullOrWhiteSpace(familias) && vista != "clientes" && vista != "producto-agente") throw new ArgumentException("El filtro de familias se aplica a los detalles de clientes y productos del perfil.");
                var seleccion=AnalyticsSeleccionarFamilias(f.Empresa,agente,familias,false);
                var tabla=_datos.Analytics(f,vista,agente,cliente,codigo,producto,orden,descendente,seleccion == null ? null : seleccion.Codigos);
                int total=tabla.Rows.Count==0?0:Convert.ToInt32(tabla.Rows[0]["total"]);
                if (tabla.Rows.Count==0 && f.Pagina>1) {
                    var conteo=_datos.Analytics(f,vista,agente,cliente,codigo,producto,orden,descendente,seleccion == null ? null : seleccion.Codigos,true);
                    total=Convert.ToInt32(conteo.Rows[0]["total"]);
                    f.Pagina=Math.Max(1,Math.Min(f.Pagina,(int)Math.Ceiling(total/(double)f.Tamano)));
                    if (total>0) {
                        tabla=_datos.Analytics(f,vista,agente,cliente,codigo,producto,orden,descendente,seleccion == null ? null : seleccion.Codigos);
                        // Si el conjunto volvió a cambiar entre lecturas, recuperar una vez la primera página.
                        if (tabla.Rows.Count==0 && f.Pagina>1) {
                            f.Pagina=1;
                            tabla=_datos.Analytics(f,vista,agente,cliente,codigo,producto,orden,descendente,seleccion == null ? null : seleccion.Codigos);
                        }
                        total=tabla.Rows.Count==0?0:Convert.ToInt32(tabla.Rows[0]["total"]);
                    }
                    if (total==0) f.Pagina=1;
                }
                return JsonGrande(new {rows=Filas(tabla),total,pagina=f.Pagina});
            } catch(Exception ex) { return Error(ex); }
        }
        // Separa la primera página, con los de mayor venta, de los de menor venta; una fila no aparece en ambas.
        private static List<Dictionary<string,object>> AnalyticsTramo(DataTable tabla, int tamano, bool menores)
        {
            var filas=Filas(tabla);
            return menores ? filas.Where(r=>Convert.ToInt32(r["rowNumber"])>tamano).OrderBy(r=>Convert.ToInt32(r["lowRank"])).ToList() : filas.Where(r=>Convert.ToInt32(r["rowNumber"])<=tamano).ToList();
        }
        [HttpGet]
        public ActionResult AnalyticsPerfil(string empresa, string desde, string hasta, string agente, string familias=null)
        {
            Response.Cache.SetNoStore();
            try {
                AnalyticsTexto(agente);
                if (string.IsNullOrWhiteSpace(agente)) throw new ArgumentException("Seleccione un agente.");
                var f=AnalyticsFiltro(empresa,desde,hasta,1,10);
                _datos.ValidarAgenteAnalytics(f.Empresa,agente);
                var seleccion=AnalyticsSeleccionarFamilias(f.Empresa,agente,familias,true);
                var codigos=seleccion == null ? null : seleccion.Codigos;
                var ventas=_datos.Analytics(f,"agentes",agente,familias:codigos);
                var tendencia=_datos.Analytics(f,"tendencia",agente,familias:codigos);
                var clientes=_datos.Analytics(f,"clientes",agente,familias:codigos,menores:f.Tamano);
                var productos=_datos.Analytics(f,"producto-agente",agente,familias:codigos,menores:f.Tamano);
                return JsonGrande(new {
                    ventas=Filas(ventas), tendencia=Filas(tendencia),
                    clientes=AnalyticsTramo(clientes,f.Tamano,false), clientesMenor=AnalyticsTramo(clientes,f.Tamano,true),
                    productos=AnalyticsTramo(productos,f.Tamano,false), productosMenor=AnalyticsTramo(productos,f.Tamano,true),
                    conteos=Filas(_datos.Analytics(f,"conteos",agente,familias:codigos))
                });
            } catch(Exception ex) { return Error(ex); }
        }
        private sealed class AnalyticsColumna
        {
            public readonly string Clave, Titulo, Formato;
            public readonly double Ancho;
            public bool Porcentaje { get { return Clave=="growth" || Clave=="participation"; } }
            public bool Sumar { get { return new[] {"previous","current","diff","qtyPrevious","qtyCurrent"}.Contains(Clave); } }
            public AnalyticsColumna(string clave, string titulo)
            {
                Clave=clave; Titulo=titulo;
                Formato=new[] {"previous","current","diff"}.Contains(clave) ? "\"Q \"#,##0.00;[Red](\"Q \"#,##0.00)" : clave=="qtyPrevious" || clave=="qtyCurrent" ? "#,##0.00;[Red](#,##0.00)" : Porcentaje ? "0.00%;[Red](0.00%)" : null;
                Ancho=clave=="name" ? 53 : clave=="agent" ? 28 : clave=="rank" ? 12 : new[] {"company","type","code","indicator","growth"}.Contains(clave) ? 19 : 23;
            }
        }
        private static readonly Dictionary<string,string> AnalyticsHojas = new Dictionary<string,string> { {"general","Venta General"},{"agentes","Agentes"},{"clientes","Clientes"},{"productos","Productos"},{"producto-agente","Producto-Agente"} };
        private static readonly Dictionary<string,AnalyticsColumna[]> AnalyticsColumnas = new Dictionary<string,AnalyticsColumna[]> {
            {"general",AnalyticsCampos("company:Empresa|type:Tipo|previous:Venta año anterior|current:Venta año actual|diff:Diferencia|growth:% Diferencia|participation:% Participación|rank:Ranking")},
            {"agentes",AnalyticsCampos("agent:Agente|company:Empresa|previous:Venta año anterior|current:Venta año actual|diff:Diferencia|growth:% Crecimiento|indicator:Indicador")},
            {"clientes",AnalyticsCampos("company:Empresa|code:Cliente código|name:Cliente nombre|agent:Agente|unit:Unidad|qtyPrevious:Cantidad anterior|previous:Venta año anterior|qtyCurrent:Cantidad actual|current:Venta año actual|diff:Diferencia|growth:% Diferencia|participation:% Participación")},
            {"productos",AnalyticsCampos("code:Código|name:Nombre|company:Empresa|qtyPrevious:Cantidad anterior|previous:Venta año anterior|qtyCurrent:Cantidad actual|current:Venta año actual|diff:Diferencia|growth:% Diferencia|participation:% Participación")},
            {"producto-agente",AnalyticsCampos("code:Código|name:Nombre|agent:Agente|company:Empresa|qtyPrevious:Cantidad anterior|previous:Venta año anterior|qtyCurrent:Cantidad actual|current:Venta año actual|diff:Diferencia|growth:% Diferencia|participation:% Participación")}
        };
        private static AnalyticsColumna[] AnalyticsCampos(string definicion)
        {
            return definicion.Split('|').Select(c=>c.Split(':')).Select(c=>new AnalyticsColumna(c[0],c[1])).ToArray();
        }
        private static string AnalyticsEmpresa(string empresa) { return empresa=="FAES" ? "FAES / ESCOCESA" : empresa; }
        private static void AnalyticsBarra(ExcelRange rango)
        {
            rango.Style.Font.Bold=true;
            rango.Style.Font.Color.SetColor(System.Drawing.Color.White);
            rango.Style.Fill.PatternType=ExcelFillStyle.Solid;
            rango.Style.Fill.BackgroundColor.SetColor(System.Drawing.Color.FromArgb(21,55,83));
        }
        [HttpGet]
        public ActionResult AnalyticsExcel(string vista, string empresa, string desde, string hasta, string agente="", string cliente="", string codigo="", string producto="", string buscar="", string orden="current", bool descendente=true, string familias=null)
        {
            Response.Cache.SetNoStore();
            try {
                AnalyticsTexto(agente,cliente,codigo,producto,orden);
                var vistas = vista=="dashboard" ? new[] {"general","agentes","clientes","productos","producto-agente"} : vista=="perfil-agente" ? new[] {"agentes","clientes","producto-agente"} : new[] {vista};
                if (vistas.Any(v=>!new[] {"general","agentes","clientes","productos","producto-agente"}.Contains(v))) throw new ArgumentException("Vista inválida.");
                var f=AnalyticsFiltro(empresa,desde,hasta,1,MaximoAnalytics,buscar);
                _datos.ValidarAgenteAnalytics(f.Empresa,agente);
                if (!string.IsNullOrWhiteSpace(familias) && !new[] {"perfil-agente","clientes","producto-agente"}.Contains(vista)) throw new ArgumentException("El filtro de familias se aplica al perfil o a sus detalles de clientes y productos.");
                var seleccion=AnalyticsSeleccionarFamilias(f.Empresa,agente,familias,vista == "perfil-agente");
                using(var paquete=new ExcelPackage()) {
                    foreach(string dimension in vistas) {
                        var tabla=_datos.Analytics(f,dimension,agente,cliente,codigo,producto,orden,descendente,seleccion == null ? null : seleccion.Codigos);
                        if(tabla.Rows.Count>0 && Convert.ToInt32(tabla.Rows[0]["total"])>MaximoAnalytics) throw new ArgumentException("La exportación supera 40,000 filas en " + AnalyticsHojas[dimension] + ". Reduzca el rango o filtre.");
                        var hoja=paquete.Workbook.Worksheets.Add(AnalyticsHojas[dimension]);
                        var columnas=AnalyticsColumnas[dimension];
                        hoja.Cells[1,1].Value="K66 Analytics · "+AnalyticsHojas[dimension]+" · Importes en Q";
                        hoja.Cells[2,1].Value=(f.Empresa=="" ? "Todas las empresas" : AnalyticsEmpresa(f.Empresa))+" · "+f.Desde.ToString("yyyy-MM-dd")+" al "+f.Hasta.ToString("yyyy-MM-dd");
                        hoja.Cells[3,1].Value="Ventas netas: facturas menos notas de crédito, en quetzales sin IVA. Excluye CL0149, OTROS y EMPLEADOS. "+(_datos.AlcanceTotal ? "Todos los agentes." : "Agentes vinculados al usuario.");
                        string contexto = vista == "perfil-agente" || seleccion != null ? "Agente: " + agente + " · Familias: " + (seleccion == null ? "Todas" : seleccion.Descripcion) : "";
                        if (!string.IsNullOrWhiteSpace(cliente)) contexto += (contexto.Length > 0 ? " · " : "") + "Cliente: " + cliente.Trim();
                        if (!string.IsNullOrWhiteSpace(agente) && vista != "perfil-agente" && seleccion == null) contexto += (contexto.Length > 0 ? " · " : "") + "Agente: " + agente;
                        if (!string.IsNullOrWhiteSpace(buscar)) contexto += (contexto.Length > 0 ? " · " : "") + "Búsqueda: " + buscar.Trim();
                        if (!string.IsNullOrWhiteSpace(codigo)) contexto += (contexto.Length > 0 ? " · " : "") + (dimension=="clientes" ? "Código de cliente: " : "Código de producto: ") + codigo.Trim();
                        if (!string.IsNullOrWhiteSpace(producto)) contexto += (contexto.Length > 0 ? " · " : "") + "Producto: " + producto.Trim();
                        if (contexto.Length > 0) hoja.Cells[4,1].Value=CeldaSegura(contexto);
                        for(int c=0;c<columnas.Length;c++) { hoja.Cells[5,c+1].Value=columnas[c].Titulo; hoja.Column(c+1).Width=columnas[c].Ancho; }
                        int ultima=tabla.Rows.Count+5;
                        for(int c=0;c<columnas.Length;c++) {
                            var columna=columnas[c];
                            if(tabla.Rows.Count==0 || !tabla.Columns.Contains(columna.Clave)) continue;
                            for(int r=0;r<tabla.Rows.Count;r++) {
                                var valor=tabla.Rows[r][columna.Clave];
                                if(valor==DBNull.Value) continue;
                                var celda=hoja.Cells[r+6,c+1];
                                if(columna.Porcentaje) celda.Value=Convert.ToDecimal(valor)/100m;
                                else if(columna.Clave=="company") celda.Value=AnalyticsEmpresa(Convert.ToString(valor));
                                else celda.Value=valor is string ? CeldaSegura(valor) : valor;
                            }
                            if(columna.Formato!=null) hoja.Cells[6,c+1,ultima,c+1].Style.Numberformat.Format=columna.Formato;
                        }
                        // Totales como en el original: solo columnas que se pueden sumar, separadas de los datos.
                        if(tabla.Rows.Count>0) {
                            int filaTotal=ultima+2;
                            hoja.Cells[filaTotal,1].Value="TOTAL";
                            for(int c=0;c<columnas.Length;c++) if(columnas[c].Sumar && tabla.Columns.Contains(columnas[c].Clave)) {
                                string clave=columnas[c].Clave;
                                hoja.Cells[filaTotal,c+1].Value=tabla.Rows.Cast<DataRow>().Where(r=>r[clave]!=DBNull.Value).Sum(r=>Convert.ToDecimal(r[clave]));
                                hoja.Cells[filaTotal,c+1].Style.Numberformat.Format=columnas[c].Formato;
                            }
                            AnalyticsBarra(hoja.Cells[filaTotal,1,filaTotal,columnas.Length]);
                        }
                        AnalyticsBarra(hoja.Cells[5,1,5,columnas.Length]);
                        hoja.View.FreezePanes(6,1);
                        hoja.Cells[5,1,Math.Max(6,ultima),columnas.Length].AutoFilter=true;
                    }
                    return File(paquete.GetAsByteArray(),"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","K66-Analytics-"+DateTime.Today.ToString("yyyyMMdd")+".xlsx");
                }
            } catch(Exception ex) { return Error(ex); }
        }
    }
}
