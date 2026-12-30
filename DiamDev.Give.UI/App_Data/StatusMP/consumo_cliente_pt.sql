-- STATUS MP · Consumo mensual por cliente y vaso (grupo 158), promedio de 12 meses.
-- Facturas menos notas de crédito, sin documentos anulados, en unidad de inventario.
-- Reparte por cliente las migraciones de código del archivo de parámetros.
SELECT
    x."CodigoCliente",
    x."DescripcionCliente",
    x."CodigoProducto",
    x."DescripcionProducto",
    x."UDM",
    ROUND(SUM(x."Cantidad") / 12, 2) AS "ConsumoMensual12m"
FROM (
    SELECT
        h."CardCode"     AS "CodigoCliente",
        c."CardName"     AS "DescripcionCliente",
        l."ItemCode"     AS "CodigoProducto",
        i."ItemName"     AS "DescripcionProducto",
        i."InvntryUom"   AS "UDM",
        l."InvQty"       AS "Cantidad"
    FROM "OINV" h
    INNER JOIN "INV1" l ON l."DocEntry" = h."DocEntry"
    INNER JOIN "OITM" i ON i."ItemCode" = l."ItemCode"
    INNER JOIN "OCRD" c ON c."CardCode" = h."CardCode"
    WHERE i."ItmsGrpCod" = 158
      AND h."CANCELED" = 'N'
      AND h."DocDate" BETWEEN ADD_MONTHS(CURRENT_DATE, -12) AND CURRENT_DATE
    UNION ALL
    SELECT
        h."CardCode",
        c."CardName",
        l."ItemCode",
        i."ItemName",
        i."InvntryUom",
        -l."InvQty"
    FROM "ORIN" h
    INNER JOIN "RIN1" l ON l."DocEntry" = h."DocEntry"
    INNER JOIN "OITM" i ON i."ItemCode" = l."ItemCode"
    INNER JOIN "OCRD" c ON c."CardCode" = h."CardCode"
    WHERE i."ItmsGrpCod" = 158
      AND h."CANCELED" = 'N'
      AND h."DocDate" BETWEEN ADD_MONTHS(CURRENT_DATE, -12) AND CURRENT_DATE
) x
GROUP BY x."CodigoCliente", x."DescripcionCliente", x."CodigoProducto", x."DescripcionProducto", x."UDM"
HAVING SUM(x."Cantidad") <> 0
ORDER BY x."CodigoProducto", SUM(x."Cantidad") DESC
