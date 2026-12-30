# Dashboard Rutas vs Facturación

`/RutasFacturacion/Index` cruza las rutas de reparto (SQL Server, APK66) con facturas, entregas, traslados y facturas de reserva de SAP (HANA). Solo lee. No agrega cadenas de conexión: usa `APK66Context` y `HanaOdbc`.

## Acceso

Un único permiso, `Control.RutasFacturacion.Ver`, da acceso a toda la información de Graco, Bolik y Escocesa. La pantalla redirige a NoAccess y `GetData` responde 403 sin él. `SqlMigrations/RutasFacturacion/01_permiso_menu.sql` crea el permiso y la entrada dentro de Dashboards; no lo asigna a ningún rol. Para ver la entrada, el rol necesita también `Control.Menu.Dashboards_admin`, el permiso del menú que la contiene.

## Archivos

- `Controllers/RutasFacturacionController.cs`: valida permiso, fecha y empresa, ejecuta las consultas y reduce la respuesta a lo que la pantalla usa.
- `App_Data/RutasFacturacion/`: `rutas_*.sql` van a APK66 con parámetros con nombre; `hana_*.sql` van a SAP con parámetros **posicionales**: no escribir signos de interrogación en los comentarios.
- `Scripts/App/rutas-facturacion.js`: cruce, indicadores, tablas, Excel y consulta. Los datos se pintan con `textContent`.
- `Scripts/App/gerencia-comercial-espera.js` y su CSS: ventana “Cargando…”, compartida con Gerencia Comercial.

Al cambiar el JS o el CSS hay que subir el `?v=` en la vista.

## Fechas

| Bloque | Período |
| --- | --- |
| Alertas y tendencias | Últimos 30 días hasta hoy (tendencias: 7, 14 o 30). No dependen del día elegido. |
| Día seleccionado | Solo el día elegido. |
| Acumulado | Hasta el día elegido, con el dato de hoy al lado. |

## Reglas

- **Rutas**: una fila por `ID_RUTA`, porque un vehículo puede salir varias veces al día. Se incluyen todos los estados, también Borrador (B) y Anulada (X), en tablas, indicadores y alertas; la columna Estado los distingue.
- **Entregado**: decide el resultado que registró el motorista. `NO ENTREGADO` e `INCIDENCIA` cuentan como no entregado aunque tengan hora. Sin resultado escrito, la hora de visita confirma la entrega.
- **Parada**: un cliente dentro de una ruta. Se confirma cuando todos sus documentos se entregaron.
- **Exportación** (serie 200 o ruta de exportación) cuenta como despachada; **cliente recoge** queda fuera de la eficiencia.
- **Factura con ruta**: viajó la factura o la entrega de la que nació (`INV1.BaseType = 15`).
- **Facturas sin ruta**: no cuentan las ventas a Escocesa o Bolik (interempresa) ni la serie 99 (emitida después de la entrega); aparecen etiquetadas en la tabla.
- **Reserva abierta**: `OINV.isIns = 'Y'` con `InvntSttus = 'O'`, mercadería sin entregar. `Reserve` siempre vale N en esta instalación, y `DocStatus` indica si la factura está pagada, no si se entregó.
- **Entregas pendientes de facturar**: viajaron en ruta y SAP las mantiene abiertas hoy. Al elegir un día pasado no se reconstruye el estado que tenían entonces.
- Las facturas, entregas y traslados cancelados en SAP no se cuentan.
- **Empresa transportista**: sale del NIT del propietario del vehículo (`EMPRESAS_POR_NIT` en el JS). Un NIT nuevo se muestra como “NIT …” hasta agregarlo.

Los umbrales (`UMBRALES`), los pesos de la calificación (`PESOS_SCORE`) y los motivos no atribuibles vienen del paquete original y están **pendientes de validar por Logística**; la pantalla lo avisa.

## Pruebas

    node Tests/RutasFacturacion/RutasFacturacionContractTests.js
    node Tests/RutasFacturacion/RutasFacturacionDashboardTests.js
    powershell -File Tests/RutasFacturacion/run.ps1
