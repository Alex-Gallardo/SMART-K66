-- Rutas vs Facturación (SAP HANA): líneas de entregas de un rango de fechas.
-- Dos parámetros posicionales: fecha inicial y fecha final.
-- EstadoEntrega: O = abierta (sin facturar), C = cerrada (facturada).
-- CANCELED = N descarta la entrega cancelada (Y) y su documento de cancelación (C).
WITH PARAMS AS
(
    SELECT TO_DATE(?) AS "Desde", TO_DATE(?) AS "Hasta" FROM DUMMY
)
SELECT
    H."DocNum"                              AS "NumeroEntrega",
    TO_VARCHAR(H."DocDate", 'YYYY-MM-DD')   AS "FechaEntrega",
    H."DocStatus"                           AS "EstadoEntrega",
    H."Comments"                            AS "ComentarioEntrega",
    L."ItemCode"                            AS "ItemID",
    I."ItemName"                            AS "DescripcionItem",
    L."Quantity"                            AS "Cajas",
    L."WhsCode"                             AS "BodegaLinea"
FROM ODLN H
CROSS JOIN PARAMS P
INNER JOIN DLN1 L ON L."DocEntry" = H."DocEntry"
LEFT JOIN OITM I ON I."ItemCode" = L."ItemCode"
WHERE H."DocDate" BETWEEN P."Desde" AND P."Hasta"
  AND H."CANCELED" = 'N'
ORDER BY H."DocNum", L."LineNum";
