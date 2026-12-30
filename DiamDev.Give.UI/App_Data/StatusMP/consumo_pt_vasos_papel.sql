-- STATUS MP · Ventas facturadas de vasos de papel (OINV/INV1, grupo 158).
-- Una fila por línea de factura. CANCELED = 'N' deja fuera la factura anulada (Y) y su
-- documento de cancelación (C): los dos traen cantidad positiva y contarían doble.
-- CantidadFacturada en unidad de inventario (InvQty), la misma del stock.
-- Parámetros ODBC, por posición: fecha desde y fecha hasta (OINV.DocDate).
SELECT
    h."DocEntry"      AS "FacturaDocEntry",
    h."DocNum"        AS "FacturaNumero",
    h."DocDate"       AS "FechaFactura",
    h."CardCode"      AS "CodigoCliente",
    h."CardName"      AS "NombreCliente",
    l."LineNum"       AS "NumeroLinea",
    l."ItemCode"      AS "ItemCode",
    i."ItemName"      AS "Descripcion",
    tb."ItmsGrpNam"   AS "Familia",
    l."InvQty"        AS "CantidadFacturada",
    l."LineTotal"     AS "TotalLinea",
    h."DocCur"        AS "Moneda"
FROM "OINV" h
INNER JOIN "INV1" l ON l."DocEntry" = h."DocEntry"
INNER JOIN "OITM" i ON i."ItemCode" = l."ItemCode"
INNER JOIN "OITB" tb ON tb."ItmsGrpCod" = i."ItmsGrpCod"
WHERE i."ItmsGrpCod" = 158
  AND h."CANCELED" = 'N'
  AND h."DocDate" BETWEEN ? AND ?
ORDER BY h."DocDate" DESC, h."DocEntry", l."LineNum"
