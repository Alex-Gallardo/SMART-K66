-- Rutas vs Facturación (SAP HANA): documentos que mencionan un código de cambio o envío
-- de Rutas (por ejemplo CCG26-00019 o EPG26-00033) en sus comentarios o referencia.
-- Dos parámetros posicionales: fecha inicial y fecha final.
WITH PARAMS AS
(
    SELECT TO_DATE(?) AS "Desde", TO_DATE(?) AS "Hasta" FROM DUMMY
)
SELECT 'OIGE' AS "Tabla", H."DocNum" AS "Documento", H."Ref2" AS "Referencia2", H."Comments" AS "Comentarios"
FROM OIGE H CROSS JOIN PARAMS P
WHERE H."DocDate" BETWEEN P."Desde" AND P."Hasta"
  AND (H."Comments" LIKE_REGEXPR '[CE][A-Z]{2}[0-9]{2}-[0-9]+' FLAG 'i'
    OR H."Ref2" LIKE_REGEXPR '[CE][A-Z]{2}[0-9]{2}-[0-9]+' FLAG 'i')
UNION ALL
SELECT 'ODLN', H."DocNum", NULL, H."Comments"
FROM ODLN H CROSS JOIN PARAMS P
WHERE H."DocDate" BETWEEN P."Desde" AND P."Hasta" AND H."CANCELED" = 'N'
  AND H."Comments" LIKE_REGEXPR '[CE][A-Z]{2}[0-9]{2}-[0-9]+' FLAG 'i'
UNION ALL
SELECT 'OWTR', H."DocNum", NULL, H."Comments"
FROM OWTR H CROSS JOIN PARAMS P
WHERE H."DocDate" BETWEEN P."Desde" AND P."Hasta" AND H."CANCELED" = 'N'
  AND H."Comments" LIKE_REGEXPR '[CE][A-Z]{2}[0-9]{2}-[0-9]+' FLAG 'i'
UNION ALL
SELECT 'OINV', H."DocNum", NULL, H."Comments"
FROM OINV H CROSS JOIN PARAMS P
WHERE H."DocDate" BETWEEN P."Desde" AND P."Hasta" AND H."CANCELED" = 'N'
  AND H."Comments" LIKE_REGEXPR '[CE][A-Z]{2}[0-9]{2}-[0-9]+' FLAG 'i';
