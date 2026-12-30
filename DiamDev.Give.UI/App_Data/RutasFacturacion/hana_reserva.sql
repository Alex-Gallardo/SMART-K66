-- Rutas vs Facturación (SAP HANA): facturas de reserva con mercadería sin entregar.
-- Un parámetro posicional: fecha máxima de la factura.
-- isIns = Y identifica la reserva; InvntSttus = O, que su inventario sigue pendiente.
-- DocStatus no sirve aquí: indica si la factura está pagada, no si se entregó.
SELECT
    H."DocNum"                              AS "NumeroFactura",
    TO_VARCHAR(H."DocDate", 'YYYY-MM-DD')   AS "FechaFactura",
    H."CardCode"                            AS "CardCode",
    C."CardName"                            AS "NombreCliente",
    SUM(L."Quantity")                       AS "Cajas"
FROM OINV H
INNER JOIN INV1 L ON L."DocEntry" = H."DocEntry"
LEFT JOIN OCRD C ON C."CardCode" = H."CardCode"
WHERE H."DocDate" <= TO_DATE(?)
  AND H."isIns" = 'Y'
  AND H."InvntSttus" = 'O'
  AND H."CANCELED" = 'N'
GROUP BY H."DocNum", H."DocDate", H."CardCode", C."CardName"
ORDER BY H."DocDate", H."DocNum";
