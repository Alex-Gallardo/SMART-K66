-- STATUS MP · Pedidos de venta abiertos de vasos de papel (grupo 158).
-- Alimenta la deuda y las entregas próximas de la pestaña Producción.
-- CantidadPendiente en unidad de inventario (cajas): OpenQty * NumPerMsr.
-- La fecha es la de la línea; si no la trae, la del encabezado.
SELECT
    h."DocNum"                               AS "PedidoNumero",
    COALESCE(l."ShipDate", h."DocDueDate")   AS "FechaEntrega",
    h."CardCode"                             AS "CodigoCliente",
    h."CardName"                             AS "NombreCliente",
    l."ItemCode"                             AS "ItemCode",
    i."ItemName"                             AS "Descripcion",
    i."InvntryUom"                           AS "UDM",
    l."OpenQty" * l."NumPerMsr"              AS "CantidadPendiente"
FROM "ORDR" h
INNER JOIN "RDR1" l ON l."DocEntry" = h."DocEntry"
INNER JOIN "OITM" i ON i."ItemCode" = l."ItemCode"
WHERE h."DocStatus" = 'O'
  AND h."CANCELED" = 'N'
  AND l."LineStatus" = 'O'
  AND l."OpenQty" > 0
  AND i."ItmsGrpCod" = 158
ORDER BY COALESCE(l."ShipDate", h."DocDueDate"), l."ItemCode"
