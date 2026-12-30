-- Rutas vs Facturación (SAP HANA): una fila por factura de un rango de fechas.
-- Dos parámetros posicionales: fecha inicial y fecha final.
WITH PARAMS AS
(
    SELECT TO_DATE(?) AS "Desde", TO_DATE(?) AS "Hasta" FROM DUMMY
)
SELECT
    H."DocNum"                              AS "NumeroFactura",
    TO_VARCHAR(H."DocDate", 'YYYY-MM-DD')   AS "FechaFactura",
    H."DocStatus"                           AS "EstadoFactura",
    H."isIns"                               AS "EsFacturaReserva",
    H."CardCode"                            AS "CardCode",
    C."CardName"                            AS "NombreCliente",
    SUM(L."Quantity")                       AS "Cajas"
FROM OINV H
CROSS JOIN PARAMS P
INNER JOIN INV1 L ON L."DocEntry" = H."DocEntry"
LEFT JOIN OCRD C ON C."CardCode" = H."CardCode"
WHERE H."DocDate" BETWEEN P."Desde" AND P."Hasta"
  AND H."CANCELED" = 'N'
GROUP BY H."DocNum", H."DocDate", H."DocStatus", H."isIns", H."CardCode", C."CardName"
ORDER BY H."DocDate", H."DocNum";
