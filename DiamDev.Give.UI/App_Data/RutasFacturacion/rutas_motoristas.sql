-- Rutas vs Facturación (SQL Server, APK66): paradas para tendencias, alertas y calificación.
-- Parámetros: @desde, @hasta, @empresa.
SELECT
    cab.ID_RUTA        AS IdRuta,
    cab.STATUS         AS EstadoRuta,
    cab.FECHA_RUTA     AS Fecha,
    cab.PLACA          AS Vehiculo,
    cab.PILOTO         AS Piloto,
    cab.HR_SALIDA      AS HoraSalida,
    cab.HR_ENTRADA     AS HoraRegreso,
    cab.LIQUIDADO      AS Liquidado,
    cab.FECHA_LIQ      AS FechaLiquidacion,
    cab.TIPO_RT        AS TipoRuta,
    veh.NIT            AS NitVehiculo,
    veh.EMPRESA        AS PropietarioVehiculo,
    det.TIPO           AS TipoDocumento,
    det.ID_DOCUMENTO   AS NumeroDocumento,
    det.CLIENTE        AS NombreCliente,
    det.NOM_DESPACHO   AS NombreDespacho,
    det.NO_BULTOS      AS Cajas,
    CASE WHEN det.MO_VISITO = 1 AND det.MO_HR_ENTRADA IS NOT NULL
         THEN CAST(cab.FECHA_RUTA AS datetime) + CAST(det.MO_HR_ENTRADA AS datetime) END AS FechaHoraEntrega,
    det.MO_ENTREGA     AS MoEntregaRaw,
    det.MO_MOTIVO      AS Motivo
FROM dbo.RT_RUTAS cab
INNER JOIN dbo.RT_RUTAS_DET det ON det.ID_RUTA = cab.ID_RUTA
LEFT JOIN dbo.RT_VEHICULOS veh ON veh.PLACA = cab.PLACA
WHERE cab.FECHA_RUTA BETWEEN @desde AND @hasta
  AND det.ID_EMPRESA = @empresa
ORDER BY cab.FECHA_RUTA, cab.PILOTO, det.ROWID;
