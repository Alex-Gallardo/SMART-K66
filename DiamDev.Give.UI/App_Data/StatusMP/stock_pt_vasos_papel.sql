-- STATUS MP · Stock actual de vasos terminados, grupo 158 = PT VASOS PAPEL en SBO_GRACO.
-- Cantidades en la unidad de inventario del artículo (cajas).
SELECT
    i."ItemCode"                            AS "ItemCode",
    i."ItemName"                            AS "Descripcion",
    i."InvntryUom"                          AS "UnidadInventario",
    tb."ItmsGrpNam"                         AS "Familia",
    SUM(w."OnHand")                         AS "StockActual",
    SUM(w."IsCommited")                     AS "Comprometido",
    SUM(w."OnOrder")                        AS "EnPedidoDeCompra",
    SUM(w."OnHand") - SUM(w."IsCommited")   AS "StockDisponibleAprox"
FROM "OITM" i
INNER JOIN "OITB" tb ON tb."ItmsGrpCod" = i."ItmsGrpCod"
INNER JOIN "OITW" w ON w."ItemCode" = i."ItemCode"
WHERE i."ItmsGrpCod" = 158
GROUP BY i."ItemCode", i."ItemName", i."InvntryUom", tb."ItmsGrpNam"
ORDER BY i."ItemCode"
