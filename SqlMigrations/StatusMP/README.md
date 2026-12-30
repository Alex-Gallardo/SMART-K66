# Status MP

Dashboard de papel y vasos de papel de **Graco**: cobertura por tipo de vaso, pedido a proveedor y producción sugerida. Ruta: `/StatusMP`.

## Publicación

1. Publicar la aplicación con el proyecto actualizado.
2. Ejecutar `01_permiso_menu.sql`. Crea el permiso `Control.Dashboards.Ver_dashboard_StatusMP` y la entrada de menú junto a Dashboard OTIF. Es repetible y no asigna roles, salvo que se escriba uno en `@RolNombre`.
3. Asignar el permiso a los roles que correspondan. El menú solo muestra la entrada si el rol también tiene el permiso del grupo que la contiene; la última tabla del script lo indica.

El script apunta a `POS-SmartK66_DEV`, que es la base de **producción** aunque el nombre sugiera lo contrario. Para probarlo antes en pruebas, usar `POS-SmartK66` en `USE` y en la validación de `DB_NAME()`.

Para ocultarlo sin publicar de nuevo: `UPDATE dbo.Menu SET IsActive = 0 WHERE Controller = N'StatusMP';`. Para impedir la entrada, quitar el permiso a los roles.

## Qué datos usa

Las consultas están en `DiamDev.Give.UI/App_Data/StatusMP` y solo leen `SBO_GRACO`.

| Consulta | Contenido |
| --- | --- |
| `ordenes_compra_mp` | Órdenes de compra del rango y todas las abiertas, sin anuladas |
| `leadtime_realizado_mp` | Días entre la orden y su primera recepción |
| `stock_bobinas_papel` | Stock de bobinas |
| `consumo_general_cadena` | Consumo BEAS de 12 meses, bobina → producto en proceso → vaso |
| `stock_pt_vasos_papel` | Stock de vasos (grupo 158) |
| `consumo_pt_vasos_papel` | Ventas del rango, sin facturas anuladas |
| `consumo_cliente_pt` | Consumo mensual por cliente, menos notas de crédito |
| `pedidos_pendientes_pt` | Pedidos de clientes por entregar |
| `produccion_abierta_pt` | Producción BEAS pendiente |

El grupo 158 solo significa vasos de papel en Graco; en Bolik es otra familia. Por eso la página no tiene selector de empresa.

## Cambios de cálculo respecto al paquete original

- Las ventas excluyen facturas anuladas. Antes sumaban la factura y su anulación: 574,549.5 cajas contra 365,747.5 reales.
- «Hace un año a hoy» cuenta como 12 meses; antes, según el día, como 13.
- La producción de BEAS viene en cajas y se convierte a vasos con la unidad de cada orden, aunque no se haya cargado el archivo de parámetros.
- Una consulta caída muestra un aviso rojo en vez de contarse como cero.

## Límites

- Los supuestos, los archivos de parámetros y pronóstico, las migraciones y los proveedores elegidos se guardan solo en el navegador de cada persona. Dos personas pueden ver sugerencias distintas.
- La clasificación de bobinas y vasos depende del texto de la descripción en SAP.

## Pruebas

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File Tests\StatusMP\run.ps1
```

No se conectan a ninguna base. Requieren .NET Framework 4.x, Node.js y los paquetes NuGet restaurados.
