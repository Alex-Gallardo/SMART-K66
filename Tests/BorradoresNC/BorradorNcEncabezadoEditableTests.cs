using System;
using System.Reflection;
using DiamDev.Give.BLL;
using DiamDev.Give.Entities;

internal static class BorradorNcEncabezadoEditableTests
{
    private static void Igual(string esperado, string actual, string campo)
    {
        if (actual != esperado)
            throw new Exception(campo + ": se esperaba '" + esperado + "', se obtuvo '" + actual + "'.");
    }

    private static void AplicarDatosCliente(BorradorNcEncabezado borrador, ClienteHana cliente)
    {
        var aplicar = typeof(BorradorNcBLL).GetMethod("AplicarDatosCliente",
            BindingFlags.NonPublic | BindingFlags.Static);
        aplicar.Invoke(null, new object[]
        {
            borrador, cliente, BorradorNcBLL.EsEncabezadoEditable(borrador.Agente)
        });
    }

    public static void Main()
    {
        foreach (var operador in new[] { null, "GERENCIA", "EXPORTACION", "SALA DE VENTAS NORTE" })
            if (BorradorNcBLL.EsEncabezadoEditable(operador))
                throw new Exception("Se habilitó un operador fuera de Sala de Ventas.");

        var cliente = new ClienteHana
        {
            CardCode = "CL0001", SlpName = "Agente SAP", CardName = "Cliente SAP",
            LicTradNum = "123", Address = "Dirección SAP", Email = "sap@example.test"
        };
        var editable = new BorradorNcEncabezado
        {
            Agente = " sala de ventas ", IdCliente = "cl0001", Nombre = " Cliente corregido ",
            Nit = " 456 ", Direccion = " Dirección corregida ", Correo = " corregido@example.test "
        };
        AplicarDatosCliente(editable, cliente);
        Igual("CL0001", editable.IdCliente, "Código SAP");
        Igual("Agente SAP", editable.Agente, "Agente de la factura");
        Igual("Cliente corregido", editable.Nombre, "Nombre editado");
        Igual("456", editable.Nit, "NIT editado");
        Igual("Dirección corregida", editable.Direccion, "Dirección editada");
        Igual("corregido@example.test", editable.Correo, "Correo editado");

        var editableSinContacto = new BorradorNcEncabezado { Agente = "SALA DE VENTAS" };
        AplicarDatosCliente(editableSinContacto, cliente);
        Igual(null, editableSinContacto.Direccion, "Dirección eliminada");
        Igual(null, editableSinContacto.Correo, "Correo eliminado");

        cliente.SlpName = "SALA DE VENTAS";
        var habitual = new BorradorNcEncabezado
        {
            Agente = "Agente habitual", Nombre = "Nombre enviado", Nit = "999",
            Direccion = " Dirección alternativa "
        };
        AplicarDatosCliente(habitual, cliente);
        Igual("Cliente SAP", habitual.Nombre, "Nombre habitual");
        Igual("123", habitual.Nit, "NIT habitual");
        Igual("Dirección alternativa", habitual.Direccion, "Dirección habitual editada");
        Igual("sap@example.test", habitual.Correo, "Correo habitual de SAP");

        Console.WriteLine("OK C#: Sala de Ventas conserva la captura y el agente habitual usa los datos de SAP.");
    }
}
