-- Rutas vs Facturación (SQL Server, APK66): paradas de cambios (reclamos) y envíos (reposición, muestras).
-- Parámetros: @desde, @hasta, @empresa.
-- El acompañante es la factura o entrega con más cajas para el mismo cliente en la misma ruta.
SELECT
    cab.FECHA_RUTA     AS Fecha,
    cab.PLACA          AS Vehiculo,
    cab.PILOTO         AS Piloto,
    cab.AYUDANTE       AS Ayudante,
    det.TIPO           AS TipoDocumento,
    det.ID_DOCUMENTO   AS NumeroDocumento,
    det.CLIENTE        AS NombreCliente,
    det.AGENTE         AS Agente,
    det.NOM_DESPACHO   AS NombreDespacho,
    det.DIR_DESPACHO   AS DireccionDespacho,
    det.NO_BULTOS      AS Cajas,
    CASE WHEN det.MO_VISITO = 1 AND det.MO_HR_ENTRADA IS NOT NULL
         THEN CAST(cab.FECHA_RUTA AS datetime) + CAST(det.MO_HR_ENTRADA AS datetime) END AS FechaHoraEntrega,
    det.MO_ENTREGA     AS MoEntregaRaw,
    det.MO_MOTIVO      AS Motivo,
    det.MO_OBSER       AS Observaciones,
    aco.Documento      AS DocumentoAcompanante,
    aco.Cajas          AS CajasAcompanante
FROM dbo.RT_RUTAS cab
INNER JOIN dbo.RT_RUTAS_DET det ON det.ID_RUTA = cab.ID_RUTA
OUTER APPLY
(
    SELECT TOP (1) d2.TIPO + N' ' + d2.ID_DOCUMENTO AS Documento, d2.NO_BULTOS AS Cajas
    FROM dbo.RT_RUTAS_DET d2
    WHERE d2.ID_RUTA = det.ID_RUTA
      AND d2.CLIENTE = det.CLIENTE
      AND d2.TIPO IN (N'FACTURA', N'ENTREGA')
    ORDER BY d2.NO_BULTOS DESC, d2.ROWID
) aco
WHERE cab.FECHA_RUTA BETWEEN @desde AND @hasta
  AND det.ID_EMPRESA = @empresa
  AND det.TIPO IN (N'CAMBIO', N'ENVIO')
ORDER BY cab.FECHA_RUTA DESC, cab.PLACA, det.ROWID;
