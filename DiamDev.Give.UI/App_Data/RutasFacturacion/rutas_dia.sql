-- Rutas vs Facturación (SQL Server, APK66): paradas de las rutas de un día.
-- Parámetros: @fecha, @empresa (GRACO, BOLIK o FAES).
-- Incluye todos los estados de ruta, también borrador (B) y anulada (X), por decisión del negocio.
-- FechaHoraEntrega solo trae valor si el piloto visitó al cliente y registró la hora.
SELECT
    cab.ID_RUTA        AS IdRuta,
    cab.STATUS         AS EstadoRuta,
    cab.FECHA_RUTA     AS Fecha,
    cab.PLACA          AS Vehiculo,
    cab.HR_SALIDA      AS HoraSalida,
    cab.HR_ENTRADA     AS HoraRegreso,
    cab.PILOTO         AS Piloto,
    cab.CENTRO_DIST    AS BodegaDespacho,
    cab.TIPO_RT        AS TipoRuta,
    CASE
        WHEN veh.EMPRESA IS NULL THEN NULL
        WHEN UPPER(LTRIM(RTRIM(veh.EMPRESA))) = N'K66'
          OR REPLACE(REPLACE(veh.NIT, N'-', N''), N' ', N'') = N'43402488' THEN N'PROPIO'
        ELSE N'RENTADO'
    END                AS TipoVehiculo,
    det.NOM_DESPACHO   AS NombreDespacho,
    det.CLIENTE        AS NombreCliente,
    det.TIPO           AS TipoDocumento,
    det.ID_DOCUMENTO   AS NumeroDocumento,
    CASE WHEN det.TIPO = N'FACTURA'  THEN det.ID_DOCUMENTO END AS NumeroFactura,
    CASE WHEN det.TIPO = N'TRASLADO' THEN det.ID_DOCUMENTO END AS NumeroTraslado,
    det.NO_BULTOS      AS Cajas,
    CASE WHEN det.MO_VISITO = 1 AND det.MO_HR_ENTRADA IS NOT NULL
         THEN CAST(cab.FECHA_RUTA AS datetime) + CAST(det.MO_HR_ENTRADA AS datetime) END AS FechaHoraEntrega,
    det.MO_ENTREGA     AS MoEntregaRaw,
    det.MO_OBSER       AS Observaciones
FROM dbo.RT_RUTAS cab
INNER JOIN dbo.RT_RUTAS_DET det ON det.ID_RUTA = cab.ID_RUTA
LEFT JOIN dbo.RT_VEHICULOS veh ON veh.PLACA = cab.PLACA
WHERE cab.FECHA_RUTA = @fecha
  AND det.ID_EMPRESA = @empresa
ORDER BY cab.PLACA, cab.HR_SALIDA, cab.ID_RUTA, det.ROWID;
