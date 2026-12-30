-- Rutas vs Facturación (SQL Server, APK66): facturas y entregas que ya aparecen en alguna ruta.
-- Parámetros: @desde, @hasta, @empresa.
SELECT DISTINCT
    det.TIPO           AS TipoDocumento,
    det.ID_DOCUMENTO   AS NumeroDocumento
FROM dbo.RT_RUTAS cab
INNER JOIN dbo.RT_RUTAS_DET det ON det.ID_RUTA = cab.ID_RUTA
WHERE cab.FECHA_RUTA BETWEEN @desde AND @hasta
  AND det.ID_EMPRESA = @empresa
  AND det.TIPO IN (N'FACTURA', N'ENTREGA')
  AND det.ID_DOCUMENTO IS NOT NULL;
