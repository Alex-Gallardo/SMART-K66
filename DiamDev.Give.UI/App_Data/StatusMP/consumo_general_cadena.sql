-- STATUS MP · Consumo real de las órdenes BEAS cerradas de los últimos 12 meses.
-- Una fila por «este componente se consumió para producir este artículo», en todos
-- los niveles (bobina -> PP -> ... -> vaso), para reconstruir la cadena completa.
-- BEAS no permite saber de antemano cuántos niveles hay, así que la consulta trae toda
-- la empresa (unas 47,000 filas) y StatusMPController deja solo la cadena del papel.
-- EsBobinaPapel y GrupoProducido existen para ese recorte; no se envían a la página.
-- UnidadProducida (ej. «CAJA 500U») convierte la producción de cajas a vasos.
WITH CONSUMO AS (
    SELECT
        h."BELNR_ID"         AS "OrdenNo",
        h."BELDAT"           AS "FechaOrden",
        p."ItemCode"         AS "ItemProducido",
        ti."ItemName"        AS "DescripcionProducido",
        ti."ItmsGrpCod"      AS "GrupoProducido",
        tb."ItmsGrpNam"      AS "FamiliaProducido",
        p."ME_LAGER"         AS "UnidadProducida",
        s."ART1_ID"          AS "Componente",
        s."ItemName"         AS "DescripcionComponente",
        s."ME_VERBRAUCH"     AS "UnidadConsumo",
        s."BookedQty"        AS "ConsumoReal",
        CASE WHEN s."ART1_ID" LIKE 'MP%' AND UPPER(tc."ItemName") LIKE '%BOBINA PAPEL%'
             THEN 1 ELSE 0 END AS "EsBobinaPapel"
    FROM "BEAS_FTSTL" s
    INNER JOIN "BEAS_FTPOS" p
        ON p."BELNR_ID" = s."BELNR_ID" AND p."BELPOS_ID" = s."BELPOS_ID"
    INNER JOIN "BEAS_FTHAUPT" h ON h."BELNR_ID" = s."BELNR_ID"
    LEFT JOIN "OITM" ti ON ti."ItemCode" = p."ItemCode"
    LEFT JOIN "OITB" tb ON tb."ItmsGrpCod" = ti."ItmsGrpCod"
    LEFT JOIN "OITM" tc ON tc."ItemCode" = s."ART1_ID"
    WHERE h."ABGKZ" = 'J'
      AND h."BELDAT" >= ADD_MONTHS(CURRENT_DATE, -12)
      AND s."BookedQty" > 0
),
PRODUCCION AS (
    SELECT
        h."BELNR_ID"             AS "OrdenNo",
        p."ItemCode"             AS "ItemProducido",
        SUM(a."QUANTITY_GOOD")   AS "CantidadBuenaProducida"
    FROM "BEAS_FTAPL" a
    INNER JOIN "BEAS_FTPOS" p
        ON p."BELNR_ID" = a."BELNR_ID" AND p."BELPOS_ID" = a."BELPOS_ID"
    INNER JOIN "BEAS_FTHAUPT" h ON h."BELNR_ID" = a."BELNR_ID"
    WHERE h."ABGKZ" = 'J'
      AND h."BELDAT" >= ADD_MONTHS(CURRENT_DATE, -12)
    GROUP BY h."BELNR_ID", p."ItemCode"
)
SELECT
    c."OrdenNo",
    c."FechaOrden",
    c."ItemProducido",
    c."DescripcionProducido",
    c."GrupoProducido",
    c."FamiliaProducido",
    c."UnidadProducida",
    c."Componente",
    c."DescripcionComponente",
    c."UnidadConsumo",
    c."ConsumoReal",
    c."EsBobinaPapel",
    pr."CantidadBuenaProducida"
FROM CONSUMO c
LEFT JOIN PRODUCCION pr
    ON pr."OrdenNo" = c."OrdenNo" AND pr."ItemProducido" = c."ItemProducido"
ORDER BY c."FechaOrden", c."ItemProducido", c."Componente"
