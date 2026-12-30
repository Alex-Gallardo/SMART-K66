"use strict";

// Datos inventados con la misma forma que entrega GetData. Día elegido: 29/12/2026; hoy: 30/12/2026.
const parada = (ruta, tipo, documento, cliente, cajas, resto) => Object.assign({}, ruta, {
    TipoDocumento: tipo, NumeroDocumento: documento, NombreCliente: cliente, NombreDespacho: cliente, Cajas: cajas,
    NumeroFactura: tipo === "FACTURA" ? documento : null, NumeroTraslado: tipo === "TRASLADO" ? documento : null,
    FechaHoraEntrega: null, MoEntregaRaw: null, Observaciones: null, Motivo: null, SinFacturar: false
}, resto);
const ruta = (id, estado, fecha, placa, piloto, resto) => Object.assign({
    IdRuta: id, EstadoRuta: estado, Fecha: fecha, Vehiculo: placa, Piloto: piloto, HoraSalida: "06:30", HoraRegreso: "15:10",
    BodegaDespacho: "CD1", TipoRuta: "LOCAL", TipoVehiculo: "PROPIO", NitVehiculo: "4340248-8", PropietarioVehiculo: "K66",
    Liquidado: false, FechaLiquidacion: null
}, resto);

const HTML = "<img src=x onerror=alert(1)>";
const r1 = ruta("RG26-0001", "C", "2026-12-29", "P-100", "Juan Pérez");
const r2 = ruta("RG26-0002", "A", "2026-12-29", "P-100", "Juan Pérez", { HoraSalida: "15:40", HoraRegreso: null });
const r3 = ruta("RG26-0003", "X", "2026-12-29", "C-200", "TRANSPORTE NUEVO - Luis", { TipoRuta: "EXPORTACION", TipoVehiculo: "RENTADO", NitVehiculo: "999-1", PropietarioVehiculo: "OTRO" });
const r4 = ruta("RG26-0004", "B", "2026-12-29", "CLIENTE", "CLIENTE RECOGE");

const rutas = [
    parada(r1, "FACTURA", "1001", "Tienda Uno", 10, { MoEntregaRaw: "ENTREGADO", FechaHoraEntrega: "2026-12-29 09:15" }),
    parada(r1, "FACTURA", "1002", HTML, 5, { MoEntregaRaw: "NO ENTREGADO", FechaHoraEntrega: "2026-12-29 10:00", Observaciones: HTML, Motivo: "CLIENTE CERRADO" }),
    parada(r1, "ENTREGA", "5001", "Tienda Tres", 8, { MoEntregaRaw: "ENTREGADO", SinFacturar: true }),
    parada(r2, "TRASLADO", "900", "Bodega Dos", 20),
    parada(r3, "FACTURA", "2000001", "Exporta SA", 50),
    parada(r4, "FACTURA", "1003", "Tienda Cuatro", 4)
];
const antigua = ruta("RG26-0900", "C", "2026-12-15", "P-300", "Ana López", { HoraRegreso: null, NitVehiculo: "67476074", PropietarioVehiculo: "OSORIO" });
const motoristas = rutas.concat(
    parada(antigua, "FACTURA", "800", "Tienda Ocho", 6, { MoEntregaRaw: "INCIDENCIA", Motivo: null }),
    Array.from({ length: 11 }, (_, i) => parada(antigua, "FACTURA", String(801 + i), "Cliente " + i, 1, { FechaHoraEntrega: "2026-12-15 11:00" })));

const factura = (numero, fecha, cliente, cajas, resto) => Object.assign({
    NumeroFactura: numero, FechaFactura: fecha, EstadoFactura: "O", EsFacturaReserva: "N", CardCode: "CL" + numero, NombreCliente: cliente, Cajas: cajas
}, resto);
const encabezados = [
    factura(1001, "2026-12-28", "Tienda Uno", 10), factura(1002, "2026-12-29", HTML, 5), factura(1003, "2026-12-29", "Tienda Cuatro", 4),
    factura(1050, "2026-12-20", "Tienda Tarde", 30), factura(2000050, "2026-12-29", "Exporta SA", 40),
    factura(1060, "2026-12-10", "INDUSTRIAS BOLIK", 70), factura(99000001, "2026-12-11", "Tienda Serie", 12),
    factura(800, "2026-12-14", "Tienda Ocho", 6), factura(801, "2026-12-12", "Cliente 0", 1)
];
const linea = (campo, numero, item, cajas, bodega, resto) => Object.assign({ [campo]: numero, ItemID: item, DescripcionItem: "Producto " + item, Cajas: cajas, BodegaLinea: bodega }, resto);
const cambio = parada(r1, "CAMBIO", "CCG26-00019", "Tienda Uno", 1, { MoEntregaRaw: "ENTREGADO", Agente: "Vendedor A", DocumentoAcompanante: "FACTURA 1001", CajasAcompanante: 10, Ayudante: "Beto" });
const envio = parada(r1, "ENVIO", "EPG26-00033", HTML, 2, { Agente: "Vendedor A" });
const reserva = [factura(700, "2026-11-30", "Tienda Reserva", 25)];

module.exports = {
    HTML,
    datos: () => JSON.parse(JSON.stringify({
        fechaReferencia: "2026-12-29", fechaHoy: "2026-12-30",
        rutas, confirmacionMotoristas: motoristas,
        facturas: encabezados.filter(f => f.FechaFactura === "2026-12-29"),
        facturasEncabezado: encabezados, facturasEncabezadoHoy: encabezados.concat(factura(1070, "2026-12-30", "Tienda Hoy", 3)),
        facturasParaItems: [
            linea("NumeroFactura", 1001, "A1", 6, "BD1", { FechaFactura: "2026-12-28" }),
            linea("NumeroFactura", 1001, "A2", 4, "BD2", { FechaFactura: "2026-12-28" }),
            linea("NumeroFactura", 1002, "A1", 5, "BD1", { FechaFactura: "2026-12-29" })
        ],
        entregasParaItems: [linea("NumeroEntrega", 5001, "A3", 8, "BD1")],
        trasladosParaItems: [{ NumeroTraslado: 900, ItemID: "A1", DescripcionItem: "Producto A1", Cajas: 20, BodegaOrigen: "BD1", BodegaDestino: "BD3" }],
        facturasConRuta: ["1001", "1002", "1003", "2000001", "800", "801"],
        entregas: [
            { NumeroEntrega: 5001, EstadoEntrega: "O", ComentarioEntrega: null, Cajas: 8 },
            { NumeroEntrega: 5002, EstadoEntrega: "O", ComentarioEntrega: "Creditos confirma su despacho", Cajas: 9 }
        ],
        rutasPendientesAlDia: [rutas[2], parada(antigua, "ENTREGA", "4900", "Tienda Nueve", 3, { SinFacturar: true })],
        rutasPendientesLive: [rutas[2]],
        reserva, reservaLive: reserva,
        cambiosEnvios: [cambio, envio],
        respaldoCambios: [{ Tabla: "OIGE", Documento: 333, Referencia2: null, Comentarios: "Reclamo ccg26-00019" }],
        respaldoCambiosError: false
    }))
};
