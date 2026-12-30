-- STATUS MP · Órdenes de compra de bobinas de papel (OPOR/POR1).
-- Una fila por línea. Trae las líneas del rango de fechas y, además, toda línea
-- que siga abierta aunque la orden sea más antigua: ese papel también viene en camino.
-- Las cantidades van en unidad de inventario (NumPerMsr), porque el papel en camino se
-- suma al stock; el precio es por la unidad de compra de la orden.
-- CantidadPendiente = OpenQty de SAP (pedido menos recibido).
-- CantidadFacturada = facturas de compra vigentes enlazadas a la línea (BaseType 22).
-- Los alias van entre comillas: HANA pasa a mayúsculas los que no las llevan.
-- Parámetros ODBC, por posición: fecha desde y fecha hasta (OPOR.DocDate).
SELECT
    o."DocEntry"              AS "OrdenDocEntry",
    o."DocNum"                AS "OrdenNumero",
    o."DocDate"               AS "FechaPedido",
    o."DocDueDate"            AS "FechaEntregaEsperada",
    o."DocStatus"             AS "EstadoOrden",
    p."CardCode"              AS "CodigoProveedor",
    p."CardName"              AS "NombreProveedor",
    l."LineNum"               AS "NumeroLinea",
    l."ItemCode"              AS "ItemCode",
    i."ItemName"              AS "Descripcion",
    l."Quantity" * l."NumPerMsr"   AS "CantidadPedida",
    l."OpenQty" * l."NumPerMsr"    AS "CantidadPendiente",
    l."Price"                 AS "PrecioUnitario",
    l."LineTotal"             AS "TotalLinea",
    o."DocCur"                AS "Moneda",
    l."LineStatus"            AS "EstadoLinea",
    fact."CantidadFacturada"  AS "CantidadFacturada",
    o."Comments"              AS "Comentarios"
FROM "OPOR" o
INNER JOIN "POR1" l ON l."DocEntry" = o."DocEntry"
INNER JOIN "OCRD" p ON p."CardCode" = o."CardCode"
INNER JOIN "OITM" i ON i."ItemCode" = l."ItemCode"
LEFT JOIN (
    SELECT
        fl."BaseEntry",
        fl."BaseLine",
        SUM(fl."Quantity" * fl."NumPerMsr") AS "CantidadFacturada"
    FROM "PCH1" fl
    INNER JOIN "OPCH" fh ON fh."DocEntry" = fl."DocEntry"
    WHERE fl."BaseType" = 22
      AND fh."CANCELED" = 'N'
    GROUP BY fl."BaseEntry", fl."BaseLine"
) fact ON fact."BaseEntry" = o."DocEntry" AND fact."BaseLine" = l."LineNum"
WHERE l."ItemCode" LIKE 'MP%'
  AND UPPER(i."ItemName") LIKE '%BOBINA PAPEL%'
  AND o."CANCELED" = 'N'
  AND (
        (l."LineStatus" = 'O' AND l."OpenQty" > 0)
        OR o."DocDate" BETWEEN ? AND ?
      )
ORDER BY o."DocDate" DESC, o."DocEntry", l."LineNum"
