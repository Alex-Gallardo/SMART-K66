-- Rutas vs Facturación (SAP HANA): líneas de facturas de un rango de fechas.
-- Dos parámetros posicionales: fecha inicial y fecha final.
-- "Cajas" es INV1.Quantity. La factura de reserva se reconoce por OINV.isIns:
-- en esta instalación OINV.Reserve siempre vale N.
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
    L."ItemCode"                            AS "ItemID",
    I."ItemName"                            AS "DescripcionItem",
    L."Quantity"                            AS "Cajas",
    L."WhsCode"                             AS "BodegaLinea"
FROM OINV H
CROSS JOIN PARAMS P
INNER JOIN INV1 L ON L."DocEntry" = H."DocEntry"
LEFT JOIN OCRD C ON C."CardCode" = H."CardCode"
LEFT JOIN OITM I ON I."ItemCode" = L."ItemCode"
WHERE H."DocDate" BETWEEN P."Desde" AND P."Hasta"
  AND H."CANCELED" = 'N'
ORDER BY H."DocNum", L."LineNum";
