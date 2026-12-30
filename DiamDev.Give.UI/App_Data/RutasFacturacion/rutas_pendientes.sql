-- Rutas vs Facturación (SQL Server, APK66): entregas llevadas en ruta en un rango de fechas.
-- Parámetros: @desde, @hasta, @empresa. El controlador conserva solo las que SAP mantiene sin facturar.
SELECT
    cab.ID_RUTA        AS IdRuta,
    cab.FECHA_RUTA     AS Fecha,
    cab.PLACA          AS Vehiculo,
    det.TIPO           AS TipoDocumento,
    det.ID_DOCUMENTO   AS NumeroDocumento,
    det.CLIENTE        AS NombreCliente,
    CASE WHEN det.MO_VISITO = 1 AND det.MO_HR_ENTRADA IS NOT NULL
         THEN CAST(cab.FECHA_RUTA AS datetime) + CAST(det.MO_HR_ENTRADA AS datetime) END AS FechaHoraEntrega,
    det.MO_ENTREGA     AS MoEntregaRaw,
    det.MO_OBSER       AS Observaciones,
    det.NO_BULTOS      AS Cajas
FROM dbo.RT_RUTAS cab
INNER JOIN dbo.RT_RUTAS_DET det ON det.ID_RUTA = cab.ID_RUTA
WHERE cab.FECHA_RUTA BETWEEN @desde AND @hasta
  AND det.ID_EMPRESA = @empresa
  AND det.TIPO = N'ENTREGA'
ORDER BY cab.FECHA_RUTA, det.ROWID;
