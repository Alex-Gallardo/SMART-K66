-- STATUS MP · Stock actual de bobinas de papel, sumado en todas las bodegas (OITM/OITW).
-- StockDisponibleAprox = físico menos comprometido.
-- LeadTimeDias es el campo de planificación de SAP; 0 o vacío significa «sin dato».
-- El JavaScript también acepta las columnas opcionales "RolComponente" y
-- "FactorVasosPorMetro" si algún día se crean como campos U_ en OITM.
SELECT
    i."ItemCode"                            AS "ItemCode",
    i."ItemName"                            AS "Descripcion",
    i."InvntryUom"                          AS "UnidadInventario",
    i."LeadTime"                            AS "LeadTimeDias",
    SUM(w."OnHand")                         AS "StockActual",
    SUM(w."IsCommited")                     AS "Comprometido",
    SUM(w."OnOrder")                        AS "EnPedidoDeCompra",
    SUM(w."OnHand") - SUM(w."IsCommited")   AS "StockDisponibleAprox"
FROM "OITM" i
INNER JOIN "OITW" w ON w."ItemCode" = i."ItemCode"
WHERE i."ItemCode" LIKE 'MP%'
  AND UPPER(i."ItemName") LIKE '%BOBINA PAPEL%'
GROUP BY i."ItemCode", i."ItemName", i."InvntryUom", i."LeadTime"
ORDER BY i."ItemCode"
