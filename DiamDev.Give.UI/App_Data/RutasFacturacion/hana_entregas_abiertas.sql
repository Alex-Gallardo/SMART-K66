-- Rutas vs Facturación (SAP HANA): entregas que siguen sin facturar.
-- Un parámetro posicional: fecha mínima de la entrega.
SELECT H."DocNum" AS "NumeroEntrega"
FROM ODLN H
WHERE H."DocDate" >= TO_DATE(?)
  AND H."DocStatus" = 'O'
  AND H."CANCELED" = 'N';
