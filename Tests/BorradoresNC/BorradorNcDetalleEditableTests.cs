using System;
using System.Reflection;
using DiamDev.Give.BLL;
using DiamDev.Give.Entities;

internal static class BorradorNcDetalleEditableTests
{
    private static readonly DateTime FechaBorrador = new DateTime(2026, 12, 15);

    private static string Aplicar(BorradorNcDetalle detalle, FacturaBorradorNc factura, string operador)
    {
        var aplicar = typeof(BorradorNcBLL).GetMethod("AplicarDatosFactura",
            BindingFlags.NonPublic | BindingFlags.Static);
        return (string)aplicar.Invoke(null, new object[]
        {
            detalle, factura, FechaBorrador, BorradorNcBLL.EsEncabezadoEditable(operador)
        });
    }

    private static void Exigir(bool condicion, string mensaje)
    {
        if (!condicion) throw new Exception(mensaje);
    }

    private static BorradorNcDetalle Captura()
    {
        return new BorradorNcDetalle
        {
            FechaDoc = new DateTime(2026, 8, 23), SerieFel = " SER-CORREGIDA ",
            NumeroFel = " FEL-CORREGIDO ", Documento = "editable",
            TotalFactura = 999m, Pagado = 888m, Moneda = "USD", Importe = 25m
        };
    }

    public static void Main()
    {
        var factura = new FacturaBorradorNc
        {
            DocNum = "100", DocDate = new DateTime(2026, 8, 21), SerieFel = "SER-SAP",
            NumeroFel = "FEL-SAP", DocTotal = 100m, Pagado = 10m, Moneda = "GTQ"
        };
        var detalle = Captura();
        Exigir(Aplicar(detalle, factura, "SALA DE VENTAS") == null, "Debe aceptar una captura válida.");
        Exigir(detalle.FechaDoc == new DateTime(2026, 8, 23) && detalle.SerieFel == "SER-CORREGIDA" &&
            detalle.NumeroFel == "FEL-CORREGIDO", "Debe conservar la fecha y los datos FEL capturados.");
        Exigir(detalle.Documento == "100" && detalle.TotalFactura == 100m && detalle.Pagado == 10m &&
            detalle.Moneda == "GTQ" && detalle.Importe == 25m, "Debe validar los montos con la factura SAP.");

        detalle = Captura();
        Exigir(Aplicar(detalle, factura, "AGENTE") == null, "Debe aceptar la captura habitual.");
        Exigir(detalle.FechaDoc == factura.DocDate && detalle.SerieFel == factura.SerieFel &&
            detalle.NumeroFel == factura.NumeroFel, "El operador habitual debe conservar los campos SAP.");

        detalle = Captura();
        detalle.FechaDoc = FechaBorrador.AddDays(1);
        Exigir(Aplicar(detalle, factura, "SALA DE VENTAS").Contains("posterior"),
            "Debe rechazar la fecha capturada posterior al borrador.");
        detalle = Captura();
        detalle.NumeroFel = new string('0', 151);
        Exigir(Aplicar(detalle, factura, "SALA DE VENTAS").Contains("150"),
            "Debe rechazar un número FEL que exceda la longitud en SQL.");

        factura.DocDate = FechaBorrador.AddDays(1);
        Exigir(Aplicar(Captura(), factura, "SALA DE VENTAS").Contains("posterior"),
            "La fecha capturada no debe ocultar una fecha SAP posterior al borrador.");
        Console.WriteLine("OK C#: captura del detalle, datos oficiales de SAP y validaciones de fecha y FEL.");
    }
}
