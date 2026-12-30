-- Rutas vs Facturación (SAP HANA): entrega de la que nació cada factura.
-- Dos parámetros posicionales: fecha inicial y fecha final de la factura.
-- Si la ruta llevó la entrega, su factura posterior también cuenta como "con ruta".
WITH PARAMS AS
(
    SELECT TO_DATE(?) AS "Desde", TO_DATE(?) AS "Hasta" FROM DUMMY
)
SELECT DISTINCT
    H."DocNum" AS "NumeroFactura",
    E."DocNum" AS "NumeroEntrega"
FROM OINV H
CROSS JOIN PARAMS P
INNER JOIN INV1 L ON L."DocEntry" = H."DocEntry" AND L."BaseType" = 15
INNER JOIN ODLN E ON E."DocEntry" = L."BaseEntry"
WHERE H."DocDate" BETWEEN P."Desde" AND P."Hasta"
  AND H."CANCELED" = 'N';
