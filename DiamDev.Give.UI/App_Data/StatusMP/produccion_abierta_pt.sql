-- STATUS MP · Órdenes de producción BEAS abiertas de vasos de papel (grupo 158).
-- Se restan de lo que hay que producir. BEAS marca con 'J' lo cerrado.
-- Cantidades en ME_LAGER, que coincide con la unidad de inventario en las órdenes abiertas.
SELECT
    h."BELNR_ID"                             AS "OrdenNumero",
    h."BELDAT"                               AS "FechaOrden",
    p."LIEFERDATUM"                          AS "FechaEntrega",
    p."ItemCode"                             AS "ItemCode",
    p."ItemName"                             AS "Descripcion",
    p."ME_LAGER"                             AS "UDM",
    p."MENGE"                                AS "CantidadOT",
    p."GEL_MENGE"                            AS "CantidadEntregada",
    GREATEST(p."MENGE" - p."GEL_MENGE", 0)   AS "Pendiente"
FROM "BEAS_FTPOS" p
INNER JOIN "BEAS_FTHAUPT" h ON h."BELNR_ID" = p."BELNR_ID"
INNER JOIN "OITM" i ON i."ItemCode" = p."ItemCode"
WHERE COALESCE(p."ABGKZ", 'N') <> 'J'
  AND COALESCE(h."ABGKZ", 'N') <> 'J'
  AND i."ItmsGrpCod" = 158
  AND p."MENGE" - p."GEL_MENGE" > 0
ORDER BY p."ItemCode", h."BELDAT"
