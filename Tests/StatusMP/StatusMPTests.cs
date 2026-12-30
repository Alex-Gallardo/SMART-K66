using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Principal;
using System.Web;
using System.Web.Mvc;
using System.Web.Mvc.Razor;
using System.Web.Razor;
using System.Web.Routing;
using System.Web.Script.Serialization;
using DiamDev.Give.UI.Controllers;

namespace DiamDev.Give.BLL
{
    public class RolBL
    {
        public static bool Permitido;
        public static string UltimoPermiso;
        public bool AutorizacionPermisoPorUsuario(string usuario, string permiso)
        {
            UltimoPermiso = permiso;
            return Permitido;
        }
    }
}

internal sealed class FakeCache : HttpCachePolicyBase
{
    public override void SetCacheability(HttpCacheability cacheability) { }
    public override void SetNoStore() { }
    public override void SetProxyMaxAge(TimeSpan delta) { }
    public override void AddValidationCallback(HttpCacheValidateHandler handler, object data) { }
}

internal sealed class FakeResponse : HttpResponseBase
{
    private readonly HttpCachePolicyBase _cache = new FakeCache();
    public override int StatusCode { get; set; }
    public override bool TrySkipIisCustomErrors { get; set; }
    public override bool SuppressFormsAuthenticationRedirect { get; set; }
    public override HttpCachePolicyBase Cache { get { return _cache; } }
}

internal sealed class FakeRequest : HttpRequestBase
{
    public override string HttpMethod { get { return "GET"; } }
}

internal sealed class FakeContext : HttpContextBase
{
    private readonly HttpRequestBase _request = new FakeRequest();
    private readonly HttpResponseBase _response = new FakeResponse();
    private readonly System.Collections.Hashtable _items = new System.Collections.Hashtable();
    public override IPrincipal User { get; set; }
    public override HttpRequestBase Request { get { return _request; } }
    public override HttpResponseBase Response { get { return _response; } }
    public override System.Collections.IDictionary Items { get { return _items; } }
}

internal static class StatusMPTests
{
    private static int _fallas;

    private static void Check(bool ok, string que)
    {
        Console.WriteLine((ok ? "OK: " : "FALLA: ") + que);
        if (!ok) _fallas++;
    }

    private static AuthorizationContext Autorizar(string accion, bool conSesion, bool conPermiso)
    {
        DiamDev.Give.BLL.RolBL.Permitido = conPermiso;
        var http = new FakeContext { User = new GenericPrincipal(new GenericIdentity(conSesion ? "ana" : ""), new string[0]) };
        var context = new ControllerContext(http, new RouteData(), new StatusMPController());
        var descriptor = new ReflectedControllerDescriptor(typeof(StatusMPController)).FindAction(context, accion);
        var auth = new AuthorizationContext(context, descriptor);
        foreach (var filtro in typeof(StatusMPController).GetCustomAttributes(typeof(AuthorizeAttribute), true).Cast<AuthorizeAttribute>())
            if (auth.Result == null) filtro.OnAuthorization(auth);
        return auth;
    }

    private static Dictionary<string, object> Fila(int orden, string fecha, string producido, int grupo, string unidad,
        string componente, double consumo, double buena)
    {
        return new Dictionary<string, object>(StringComparer.OrdinalIgnoreCase)
        {
            { "OrdenNo", orden }, { "FechaOrden", fecha }, { "ItemProducido", producido },
            { "DescripcionProducido", grupo == 158 ? "VASO PAPEL 0" + (8 + producido.Last() % 2) + "OZ SW" : producido },
            { "GrupoProducido", (short)grupo }, { "FamiliaProducido", "G" + grupo }, { "UnidadProducida", unidad },
            { "Componente", componente }, { "DescripcionComponente", componente }, { "UnidadConsumo", "MTS" },
            { "ConsumoReal", consumo }, { "EsBobinaPapel", componente.StartsWith("MP0") ? 1 : 0 },
            { "CantidadBuenaProducida", buena }
        };
    }

    // Empresa inventada: MP0 = bobinas, PP1 -> PP2 -> PT1 (vasos), y MP9 -> PP9 -> PT9 ajenos al papel.
    private static List<Dictionary<string, object>> ConsumoInventado()
    {
        var azar = new Random(158);
        var filas = new List<Dictionary<string, object>>();
        Func<string, int, string> codigo = (prefijo, n) => prefijo + azar.Next(n).ToString("0000");
        for (var orden = 1; orden <= 3000; orden++)
        {
            var fecha = new DateTime(2025, 12, 16).AddDays(azar.Next(360)).ToString("yyyy-MM-dd");
            var buena = azar.Next(1, 500);
            switch (orden % 6)
            {
                case 0: filas.Add(Fila(orden, fecha, codigo("PP1", 12), 136, "UNIDAD", codigo("MP0", 8), azar.Next(1, 900), buena)); break;
                case 1: filas.Add(Fila(orden, fecha, codigo("PP2", 12), 136, "UNIDAD", codigo("PP1", 12), azar.Next(1, 900), buena)); break;
                case 2:
                    var vaso = codigo("PT1", 20);
                    // Algunas órdenes de vasos solo registran la caja de cartón: su producción también cuenta.
                    if (azar.Next(5) > 0) filas.Add(Fila(orden, fecha, vaso, 158, "CAJA 500U", codigo("PP2", 12), azar.Next(1, 900), buena));
                    filas.Add(Fila(orden, fecha, vaso, 158, "CAJA 500U", codigo("MP9", 30), azar.Next(1, 90), buena));
                    break;
                case 3: filas.Add(Fila(orden, fecha, codigo("PP9", 40), 90, "KG", codigo("MP9", 30), azar.Next(1, 900), buena)); break;
                default: filas.Add(Fila(orden, fecha, codigo("PT9", 40), 91, "CAJA 12U", codigo("PP9", 40), azar.Next(1, 900), buena)); break;
            }
        }
        return filas;
    }

    public static int Main(string[] args)
    {
        // ---- permiso
        var pagina = Autorizar("Index", true, true);
        Check(pagina.Result == null, "con permiso se abre la página");
        Check(DiamDev.Give.BLL.RolBL.UltimoPermiso == "Control.Dashboards.Ver_dashboard_StatusMP", "se consulta el permiso de Status MP");
        Check(Autorizar("Index", false, false).Result is HttpUnauthorizedResult, "sin sesión la página lleva al login");
        var redireccion = Autorizar("Index", true, false).Result as RedirectToRouteResult;
        Check(redireccion != null && (string)redireccion.RouteValues["action"] == "NoAccess", "sin permiso la página lleva a NoAccess");
        foreach (var metodo in typeof(StatusMPController).GetMethods().Where(x => x.ReturnType == typeof(JsonResult)))
        {
            var sinPermiso = Autorizar(metodo.Name, true, false);
            var sinSesion = Autorizar(metodo.Name, false, false);
            Check(sinPermiso.Result is JsonResult && sinPermiso.HttpContext.Response.StatusCode == 403 &&
                  sinSesion.Result is JsonResult && sinSesion.HttpContext.Response.StatusCode == 401 &&
                  sinSesion.HttpContext.Response.SuppressFormsAuthenticationRedirect,
                metodo.Name + " responde 403 y 401 en JSON");
        }

        // ---- fechas
        foreach (var rango in new[] { new string[] { null, null }, new[] { "2026-02-01", "2026-01-01" }, new[] { "01/01/2026", "2026-02-01" }, new[] { "2000-01-01", "2026-01-01" } })
        {
            var controller = new StatusMPController();
            controller.ControllerContext = new ControllerContext(new FakeContext(), new RouteData(), controller);
            controller.GetComprasMP(rango[0], rango[1]);
            Check(controller.Response.StatusCode == 400, "rango rechazado: " + (rango[0] ?? "vacío") + " a " + (rango[1] ?? "vacío"));
        }

        // ---- cadena de papel, con un ciclo entre productos en proceso
        var ciclo = StatusMPController.SoloCadenaDePapel(new List<Dictionary<string, object>>
        {
            Fila(1, "2026-01-01", "PP1", 136, "U", "MP01", 1, 1), Fila(2, "2026-01-01", "PP2", 136, "U", "PP1", 1, 1),
            Fila(3, "2026-01-01", "PP1", 136, "U", "PP2", 1, 1), Fila(4, "2026-01-01", "PP9", 90, "U", "MP99", 1, 1)
        });
        Check(ciclo.Count == 3, "la cadena termina aunque haya ciclos y descarta lo ajeno al papel");

        var serializer = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };
        File.WriteAllText(Path.Combine(args[1], "completo.json"), serializer.Serialize(ConsumoInventado()));
        File.WriteAllText(Path.Combine(args[1], "cadena.json"), serializer.Serialize(StatusMPController.SoloCadenaDePapel(ConsumoInventado())));
        File.WriteAllText(Path.Combine(args[1], "stock.json"), serializer.Serialize(Enumerable.Range(0, 8).Select(n => new
        {
            ItemCode = "MP0" + n.ToString("0000"), Descripcion = "BOBINA PAPEL 940MM", UnidadInventario = "MTS",
            StockActual = 1000 * n, Comprometido = 0, EnPedidoDeCompra = 0, StockDisponibleAprox = 1000 * n
        })));

        // ---- sintaxis de la vista
        var ruta = Path.Combine(args[0], "DiamDev.Give.UI", "Views", "StatusMP", "Index.cshtml");
        GeneratorResults razor;
        using (var reader = new StreamReader(ruta))
            razor = new RazorTemplateEngine(new MvcWebPageRazorHost("~/Views/StatusMP/Index.cshtml", ruta)).GenerateCode(reader);
        foreach (var error in razor.ParserErrors) Console.WriteLine(error);
        Check(razor.Success, "la vista Razor no tiene errores de sintaxis");

        return _fallas == 0 ? 0 : 1;
    }
}
