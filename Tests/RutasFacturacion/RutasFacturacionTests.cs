using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Web;
using System.Web.Mvc;
using System.Web.Mvc.Razor;
using System.Web.Razor;
using System.Web.Routing;
using System.Web.Script.Serialization;
using DiamDev.Give.UI.App_Start;
using DiamDev.Give.UI.Controllers;

// Se compila junto con el controlador real; solo se sustituyen la seguridad y las consultas.
namespace DiamDev.Give.UI.App_Start
{
    public static class CustomHelper
    {
        public static string Consultado;
        public static bool Permitido;
        public static bool Permiso(string permiso) { Consultado = permiso; return Permitido; }
    }
}

namespace DiamDev.Give.BLL
{
    public class RolBL { public bool AutorizacionPermisoPorUsuario(string usuario, string permiso) { return false; } }
}

internal sealed class ControladorDePrueba : RutasFacturacionController
{
    public int Consultas;
    public string Esquema, Empresa;
    public bool Fallar;

    internal override Dictionary<string, object> Consultar(DateTime dia, DateTime hoy, string esquema, string empresa)
    {
        Consultas++;
        Esquema = esquema;
        Empresa = empresa;
        if (Fallar) throw new InvalidOperationException("detalle interno de conexión");
        return new Dictionary<string, object> { { "fechaReferencia", dia.ToString("yyyy-MM-dd") } };
    }
}

internal sealed class RespuestaFalsa : HttpResponseBase
{
    private readonly HttpCachePolicyBase cache = new CacheFalsa();
    public override int StatusCode { get; set; }
    public override bool TrySkipIisCustomErrors { get; set; }
    public override HttpCachePolicyBase Cache { get { return cache; } }
}

internal sealed class CacheFalsa : HttpCachePolicyBase
{
    public override void SetCacheability(HttpCacheability cacheability) { }
    public override void SetNoStore() { }
}

internal sealed class ContextoFalso : HttpContextBase
{
    private readonly HttpResponseBase respuesta = new RespuestaFalsa { StatusCode = 200 };
    public override HttpResponseBase Response { get { return respuesta; } }
}

internal static class RutasFacturacionTests
{
    private static int comprobaciones;

    private static void Igual(object esperado, object actual, string mensaje)
    {
        comprobaciones++;
        if (!object.Equals(esperado, actual))
            throw new Exception(mensaje + " Esperado: " + esperado + ". Actual: " + actual + ".");
    }

    private static ControladorDePrueba Nuevo()
    {
        var controlador = new ControladorDePrueba();
        controlador.ControllerContext = new ControllerContext(new ContextoFalso(), new RouteData(), controlador);
        return controlador;
    }

    private static Dictionary<string, object> Fila(params object[] pares)
    {
        var fila = new Dictionary<string, object>();
        for (var i = 0; i < pares.Length; i += 2) fila[(string)pares[i]] = pares[i + 1];
        return fila;
    }

    private static string Json(object datos) { return new JavaScriptSerializer().Serialize(datos); }

    public static int Main(string[] args)
    {
        Seguridad();
        Validaciones();
        Reglas();
        Razor(args[0]);
        Console.WriteLine("OK: " + comprobaciones + " comprobaciones del controlador y la vista Razor.");
        return 0;
    }

    private static void Seguridad()
    {
        var tipo = typeof(RutasFacturacionController);
        Igual(true, tipo.GetCustomAttributes(typeof(AuthorizeAttribute), false).Length > 0, "Falta [Authorize].");
        Igual(1, tipo.GetMethod("Index").GetCustomAttributes(typeof(PermisoAttribute), false).Length, "Index necesita [Permiso].");

        CustomHelper.Permitido = false;
        var controlador = Nuevo();
        var resultado = controlador.GetData("2026-12-30", "GRACO");
        Igual(403, controlador.Response.StatusCode, "Sin permiso debe responder 403.");
        Igual(0, controlador.Consultas, "Sin permiso no debe consultar.");
        Igual("Control.RutasFacturacion.Ver", CustomHelper.Consultado, "Debe comprobar su propio permiso.");
        Igual(true, Json(resultado.Data).Contains("error"), "El 403 debe explicarse en JSON.");
        CustomHelper.Permitido = true;
    }

    private static void Validaciones()
    {
        foreach (var fecha in new[] { null, "", "30/12/2026", "2026-02-30", "0202-12-30", "2099-01-01", "2026-12-30' OR 1=1" })
        {
            var controlador = Nuevo();
            controlador.GetData(fecha, "GRACO");
            Igual(400, controlador.Response.StatusCode, "Fecha inválida aceptada: " + fecha + ".");
            Igual(0, controlador.Consultas, "Una fecha inválida no debe consultar.");
        }
        foreach (var empresa in new[] { null, "", "SBO_GRACO", "OTRA" })
        {
            var controlador = Nuevo();
            controlador.GetData("2026-12-30", empresa);
            Igual(400, controlador.Response.StatusCode, "Empresa inválida aceptada: " + empresa + ".");
        }

        var esperado = new[]
        {
            new[] { "GRACO", "SBO_GRACO", "GRACO" }, new[] { "bolik", "SBOBOLIK", "BOLIK" }, new[] { "ESCOCESA", "SBOESCOCESA", "FAES" }
        };
        foreach (var caso in esperado)
        {
            var controlador = Nuevo();
            var resultado = controlador.GetData("2026-12-30", caso[0]);
            Igual(200, controlador.Response.StatusCode, "La consulta válida debe responder 200.");
            Igual(caso[1], controlador.Esquema, "Sociedad SAP incorrecta.");
            Igual(caso[2], controlador.Empresa, "Empresa de rutas incorrecta.");
            Igual(true, resultado.MaxJsonLength > 4 * 1024 * 1024, "La respuesta grande no debe cortarse.");
        }

        var roto = Nuevo();
        roto.Fallar = true;
        var error = roto.GetData("2026-12-30", "GRACO");
        Igual(500, roto.Response.StatusCode, "Un fallo debe responder 500.");
        Igual(false, Json(error.Data).Contains("detalle interno"), "El detalle del error no debe salir del servidor.");
    }

    private static void Reglas()
    {
        var lineas = new List<Dictionary<string, object>>
        {
            Fila("NumeroFactura", 10, "FechaFactura", "2026-12-29", "EstadoFactura", "O", "EsFacturaReserva", "N", "CardCode", "C1", "NombreCliente", "Uno", "ItemID", "A", "Cajas", 3m),
            Fila("NumeroFactura", 10, "FechaFactura", "2026-12-29", "EstadoFactura", "O", "EsFacturaReserva", "N", "CardCode", "C1", "NombreCliente", "Uno", "ItemID", "B", "Cajas", 4.5m),
            Fila("NumeroFactura", 11, "FechaFactura", "2026-12-30", "EstadoFactura", "C", "EsFacturaReserva", "Y", "CardCode", "C2", "NombreCliente", null, "ItemID", "A", "Cajas", null)
        };
        var encabezados = RutasFacturacionController.AgruparFacturas(lineas);
        Igual(2, encabezados.Count, "Una fila por factura.");
        Igual(7.5m, encabezados[0]["Cajas"], "Las cajas de la factura suman sus líneas.");
        Igual(0m, encabezados[1]["Cajas"], "Una cantidad vacía cuenta como cero.");

        var enRuta = new List<Dictionary<string, object>>
        {
            Fila("TipoDocumento", "FACTURA", "NumeroDocumento", "10 "),
            Fila("TipoDocumento", "ENTREGA", "NumeroDocumento", "500"),
            Fila("TipoDocumento", "ENTREGA", "NumeroDocumento", "501"),
            Fila("TipoDocumento", "TRASLADO", "NumeroDocumento", "11"),
            Fila("TipoDocumento", null, "NumeroDocumento", null)
        };
        Igual(2, RutasFacturacionController.LineasDeDocumentos(
            lineas, "NumeroFactura", RutasFacturacionController.Documentos(enRuta, "FACTURA"), new[] { "ItemID" }).Count,
            "Solo viajan las líneas de facturas en ruta; un traslado con el mismo número no cuenta.");

        var conRuta = RutasFacturacionController.FacturasConRuta(enRuta, new[]
        {
            Fila("NumeroFactura", 77, "NumeroEntrega", 500), Fila("NumeroFactura", 78, "NumeroEntrega", 999)
        });
        Igual("10,77", string.Join(",", conRuta.OrderBy(x => x)), "Cuenta la factura en ruta y la nacida de una entrega en ruta.");

        var pendientes = RutasFacturacionController.SoloSinFacturar(enRuta, new HashSet<string> { "500", "11" });
        Igual(1, pendientes.Count, "Solo quedan entregas abiertas en SAP.");
        Igual("500", pendientes[0]["NumeroDocumento"], "Entrega pendiente equivocada.");

        Igual(2, RutasFacturacionController.HastaFecha(lineas, "FechaFactura", new DateTime(2026, 12, 29)).Count, "El corte incluye el día elegido.");

        Igual("2026-12-30", RutasFacturacionController.ValorJson(new DateTime(2026, 12, 30), "date"), "Una fecha sin hora no lleva hora.");
        Igual("2026-12-30 14:05", RutasFacturacionController.ValorJson(new DateTime(2026, 12, 30, 14, 5, 9), "datetime"), "Fecha con hora.");
        Igual("07:30", RutasFacturacionController.ValorJson(new TimeSpan(7, 30, 0), "time"), "Hora.");
        Igual(true, RutasFacturacionController.ValorJson(true, "bit"), "Los demás tipos no cambian.");
    }

    private static void Razor(string proyecto)
    {
        const string vista = "~/Views/RutasFacturacion/Index.cshtml";
        var ruta = Path.Combine(proyecto, "DiamDev.Give.UI", "Views", "RutasFacturacion", "Index.cshtml");
        GeneratorResults resultado;
        using (var lector = new StreamReader(ruta))
            resultado = new RazorTemplateEngine(new MvcWebPageRazorHost(vista, ruta)).GenerateCode(lector);
        Igual(true, resultado.Success, "Razor: " + string.Join("; ", resultado.ParserErrors.Select(e => e.ToString())));
    }
}
