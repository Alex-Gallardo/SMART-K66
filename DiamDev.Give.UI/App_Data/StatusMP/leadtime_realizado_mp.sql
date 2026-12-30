-- STATUS MP · Tiempo real entre la orden de compra y su recepción (bobinas de papel).
-- Una fila por recepción (PDN1) enlazada a la línea de la orden (BaseType 22); los días
-- se calculan en la página con la primera recepción. Sin documentos anulados.
-- Parámetros ODBC, por posición: fecha desde y fecha hasta (OPOR.DocDate).
SELECT
    o."DocEntry"     AS "OrdenDocEntry",
    o."DocNum"       AS "OrdenNumero",
    o."DocDate"      AS "FechaPedido",
    p."CardCode"     AS "CodigoProveedor",
    p."CardName"     AS "NombreProveedor",
    l."LineNum"      AS "NumeroLinea",
    l."ItemCode"     AS "ItemCode",
    i."ItemName"     AS "Descripcion",
    l."Quantity"     AS "CantidadPedida",
    r."DocEntry"     AS "RecepcionDocEntry",
    r."DocNum"       AS "RecepcionNumero",
    r."DocDate"      AS "FechaRecepcion",
    rl."Quantity"    AS "CantidadRecibida"
FROM "OPOR" o
INNER JOIN "POR1" l ON l."DocEntry" = o."DocEntry"
INNER JOIN "OCRD" p ON p."CardCode" = o."CardCode"
INNER JOIN "OITM" i ON i."ItemCode" = l."ItemCode"
INNER JOIN "PDN1" rl
    ON rl."BaseEntry" = o."DocEntry" AND rl."BaseLine" = l."LineNum" AND rl."BaseType" = 22
INNER JOIN "OPDN" r ON r."DocEntry" = rl."DocEntry"
WHERE l."ItemCode" LIKE 'MP%'
  AND UPPER(i."ItemName") LIKE '%BOBINA PAPEL%'
  AND o."CANCELED" = 'N'
  AND r."CANCELED" = 'N'
  AND o."DocDate" BETWEEN ? AND ?
ORDER BY o."DocDate" DESC, o."DocEntry", l."LineNum", r."DocDate"
