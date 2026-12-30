-- Rutas vs Facturación (SAP HANA): líneas de traslados de un rango de fechas.
-- Dos parámetros posicionales: fecha inicial y fecha final.
-- Solo se consulta cuando las rutas del día llevan traslados.
WITH PARAMS AS
(
    SELECT TO_DATE(?) AS "Desde", TO_DATE(?) AS "Hasta" FROM DUMMY
)
SELECT
    H."DocNum"                              AS "NumeroTraslado",
    L."FromWhsCod"                          AS "BodegaOrigen",
    L."WhsCode"                             AS "BodegaDestino",
    L."ItemCode"                            AS "ItemID",
    I."ItemName"                            AS "DescripcionItem",
    L."Quantity"                            AS "Cajas"
FROM OWTR H
CROSS JOIN PARAMS P
INNER JOIN WTR1 L ON L."DocEntry" = H."DocEntry"
LEFT JOIN OITM I ON I."ItemCode" = L."ItemCode"
WHERE H."DocDate" BETWEEN P."Desde" AND P."Hasta"
  AND H."CANCELED" = 'N'
ORDER BY H."DocNum", L."LineNum";
