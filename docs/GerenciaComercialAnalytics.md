# Analytics integrado en Gerencia Comercial

La entrada /GerenciaComercial/Index adapta el frontend de K66 Analytics a Razor y a servicios C# de SMART-K66. No requiere Node.js, Express, otro puerto, otra sesión ni credenciales nuevas. **La referencia de cálculo es K66-Analytics-Agentes-03** (`backend/src/sql.js` y `frontend/app.js`): con las mismas fechas, empresa y alcance, los importes, conteos y rankings deben ser iguales.

## Navegación

La presentación usa las superficies claras, bordes, controles y azul institucional de SMART-K66. Las clases internas llevan el prefijo gca- para impedir que el shell aplique márgenes de navegación al contenido del módulo. Las empresas se distinguen con acentos discretos en el selector. Los filtros avanzados son desplegables; los filtros no aplicables a una vista se ocultan. La barra de fechas ocupa una sola línea en escritorio, con Aplicar filtros y PDF / Imprimir a la derecha. Los criterios de cobertura y la hora de actualización están en el pie de página. Si falla la consulta principal, el aviso permanece hasta que se recuperen los datos.
- Resumen: ventas actuales/anteriores, crecimiento, conteos, tendencia mensual, empresas, tipo de venta y rankings. Incluye la tabla Venta general por empresa y tipo, con diferencia, % Diferencia y participación; a diferencia del original, no tiene una vista aparte. Su Excel conserva la hoja Venta General.
- Clientes y Productos: búsqueda, filtros, orden y paginación en SAP.
- Agentes: reúne las vistas Agentes, Perfil de agente y Producto–Agente del original. Abre con la lista de todos los agentes, con búsqueda, orden y Excel; usa las filas de AnalyticsPanel, así que coincide con Resumen y no vuelve a consultar SAP. Al elegir un agente en la lista o en el selector por empresa y SlpCode muestra su perfil: indicadores, tendencia y su posición, participación e indicador entre los agentes visibles, y después una caja de clientes y otra de productos. Cada una presenta Mayor venta (verde) y Menor venta (ámbar), hasta diez filas con venta, año anterior y cambio, la suma de la lista y su parte de la venta del agente, y su tabla de detalle. El cambio se redondea a un decimal: gris si es 0.0%, “Sin ant.” si no hubo venta comparable y N/D si el período comparable cerró en negativo; el porcentaje de las tablas y del Excel no cambia. Menor venta solo considera importes netos mayores a cero en el período y no repite los que ya están en Mayor venta; en productos omite los que empiezan con BONIFICACION, que siguen en los totales, la tabla de detalle y el Excel; ambas listas respetan las familias PT y no dependen de los filtros de las tablas. “← Todos los agentes” vuelve a la lista. Un nombre con varios SlpCode ocupa una sola fila, que no abre un perfil: el código se elige en el selector. Los detalles de clientes y de productos del perfil incluyen todos los del agente con movimientos en cualquiera de los dos años, con búsqueda, orden, páginas de diez y Excel propio; los clientes se filtran por producto comprado y los productos, por cliente. Su primera página llega con AnalyticsPerfil; lo demás consulta AnalyticsDetalle con las vistas clientes y producto-agente. El detalle de clientes suma solo lo vendido por ese agente, por lo que puede ser menor que en la vista Clientes, y puede listar más filas que Clientes con compras, que cuenta solo los que tienen venta neta actual. Los productos de todos los agentes juntos solo están en la hoja Producto-Agente del Excel de Resumen.
- Consultas operativas y reportes: /GerenciaComercial/Operaciones conserva el panel previo, sus consultas SAP/SQL, análisis y reportes existentes.
- Ventana “Cargando…”: gerencia-comercial-espera.js y .css, compartidos por ambas pantallas. Aparece en toda consulta o descarga que pase de 250 ms, es una sola aunque haya varias consultas y se cierra con la última, también si hay un error. A los 10 segundos permite continuar sin esperar; la consulta sigue en curso. Al escribir en un buscador no se abre, para no quitar el foco del campo: el spinner se muestra en la tabla. Las consultas nuevas deben usar iniciar(), que devuelve la función de cierre, y las descargas descargar().

## Alcance por Usuario_Empresa

El permiso Control.GerenciaComercial.Ver habilita el módulo. Los datos disponibles se limitan a las asignaciones del usuario autenticado obtenidas mediante UsuarioEmpresaBL.ObtenerPorUsuarioId; el navegador no proporciona la identidad ni el conjunto autorizado.

El permiso adicional **Control.GerenciaComercial.VerTodo** (`SqlMigrations/GerenciaComercial/02_permiso_ver_todo.sql`) permite ver en Analytics a todas las empresas y vendedores, incluido el SlpCode -1, igual que el proyecto original. No requiere asignaciones en Usuario_Empresa. Se comprueba en el servidor en cada solicitud y no amplía Consultas operativas, que siguen limitadas a las asignaciones. Sin VerTodo el cálculo es el mismo, pero solo sobre los agentes del usuario, por lo que los totales son menores que los del original si faltan agentes.

Sin VerTodo, cada vínculo se identifica por empresa y SlpCode. Los códigos numéricos y el formato código-nombre se normalizan y deduplican por esa pareja. Los registros que contienen solo un nombre se resuelven contra OSLP con parámetros y solo se aceptan si hay una coincidencia única en su empresa. Asignaciones desconocidas, incompletas o ambiguas se omiten con un aviso. Sin asignaciones válidas o ante un fallo de validación no se consultan movimientos comerciales.

Alcance devuelve únicamente las empresas y los agentes vinculados. Una única empresa y un único agente se seleccionan automáticamente, y Agentes abre directamente ese perfil; los demás usuarios pueden consultar su consolidado y perfiles individuales. “Todos” significa todos sus agentes asignados. Los agentes sin movimientos siguen disponibles en el selector. Se conserva la interfaz y el filtro de familias PT.

Los predicados se aplican en SAP/SQL antes de agrupar, contar, calcular participaciones y paginar. Las ventas, créditos y pedidos SAP se atribuyen al SlpCode del documento; la cartera y los cobros operativos se restringen a la asignación actual del cliente en OCRD. El catálogo operativo de productos se limita a artículos de facturas autorizadas.

En POS, Pedido_K66.Vendedor es texto. El alcance compara empresa y código completo asignado o nombre SAP inequívoco, utilizando parámetros y comparación binaria. Los nombres SAP vacíos o duplicados no autorizan una coincidencia por nombre. Un fallo al resolver esa correspondencia bloquea la consulta SQL; no existe una alternativa de acceso general.

La protección cubre Analytics, Consultas operativas, históricos, comparativos, avances, detalles y exportaciones Excel/PDF. Solicitudes directas a empresas o agentes ajenos reciben HTTP 403. Los detalles verifican la pertenencia del encabezado antes de consultar sus renglones o contactos. La caché del resumen incorpora usuario y huella de sus asignaciones, calculadas en cada solicitud. No requiere migraciones ni nuevas claves de configuración.

## Datos y criterios
Se consultan OINV/INV1 menos ORIN/RIN1 con los criterios del original: sin cancelados, solo documentos de artículos (incluidas sus líneas sin ItemCode), vendedor existente en OSLP, y siempre sin el cliente CL0149 ni los vendedores OTROS y EMPLEADOS. Las fechas inclusivas usan DocDate; la comparación corresponde a las mismas fechas del año anterior y admite hasta un año. La tendencia conserva mes y año para rangos que cruzan diciembre.

No hay filtro de moneda ni de cobertura. Todo se expresa en quetzales con LineTotal, la moneda local de SAP, también en los documentos emitidos en USD. Esta base de líneas puede diferir de los totales de encabezado del panel operativo por descuentos y ajustes; no representa una conciliación contable con ese panel.

Local/Exportación conserva el criterio del origen: prefijo CL del código del cliente. No equivale al frente comercial del usuario. El total de Resumen suma ambos tipos.

La lista de Agentes y la hoja Producto-Agente agrupan por empresa y nombre de vendedor; el Top 5 de Resumen suma el nombre entre empresas. Los selectores de agente usan Empresa|SlpCode. Resumen cuenta los clientes y productos de cualquiera de los dos períodos; Perfil de agente, los que tienen venta neta actual. Productos agrupa por empresa y código y suma sus cantidades, como el original, aunque haya varias unidades; Clientes las muestra solo cuando existe una unidad única.

La participación divide entre la venta actual de todas las filas visibles por empresa y, en productos, por cliente, antes de los demás filtros de detalle. Por eso coincide entre la tabla de Resumen y la hoja Venta General del Excel. La variación divide entre la base anterior con su signo; una base cero muestra N/D.

Diferencias intencionales con el original: la gráfica dibuja solo los meses del rango; las participaciones con importes negativos se muestran como importes en lugar de un anillo; Clientes conserva la columna Empresa; y al elegir un agente en Clientes o en su perfil se incluyen las ventas de ese agente a clientes compartidos, que el original oculta bajo VARIOS AGENTES.

## Filtro de productos por cliente y consolidación de Clientes

Se adaptan los cambios de Clientes y Productos del paquete local K66-Analytics-Agentes-03 (CAMBIOS_2026-12-09.md) a las consultas C# existentes.

En Productos y en el detalle de productos del perfil, Cliente / razón social busca parcialmente por código SAP o nombre del cliente, sin distinguir mayúsculas. Se parametriza y se aplica antes de agrupar productos, sobre facturas y notas de crédito de ambos períodos. Los caracteres %, _ y barra invertida se tratan como texto literal. Se combina con empresa, fechas, agente, producto y familias PT cuando estén presentes.

Con un cliente, la participación usa el total de ese cliente. El filtro Producto comprado del detalle de clientes funciona igual en sentido inverso: busca por código o nombre de producto antes de agrupar por cliente, así que los importes y cantidades son solo de ese producto. Estos filtros no modifican el Dashboard general. La escritura espera 400 ms y reinicia la página; los resultados anteriores se retiran durante la consulta. Excel e impresión quedan bloqueados mientras exista una consulta pendiente o fallida. Las respuestas atrasadas se descartan y cambiar de vista cancela las consultas diferidas.

Clientes muestra una fila por empresa y código SAP. Los importes anterior y actual consolidan las líneas autorizadas de todas las unidades y agentes. Si intervienen agentes con distinto nombre, se muestra VARIOS AGENTES. Si existe una sola unidad en los períodos comparados se suman las cantidades; si hay varias se muestra UNIDADES MIXTAS y las cantidades son no aplicables (—). Un cero real se conserva como cero.

Excel vuelve a consultar SAP con los mismos filtros, identifica el cliente en el encabezado y deja vacías las cantidades no aplicables. La impresión también identifica el filtro. Se conserva Usuario_Empresa y el permiso Control.GerenciaComercial.Ver.

## Búsqueda y filtros por vista

La búsqueda general se ejecuta en servidor, salvo en la lista de Agentes, que filtra en el navegador las filas ya cargadas con los mismos campos que usa su Excel. Se aplica sobre los campos de negocio aplicables de cada vista: empresa, códigos, nombres, agentes, unidades, tipo, importes y métricas visibles. Se excluyen claves internas y metadatos de paginación. Los criterios son texto parcial sin distinguir mayúsculas; %, _ y barra invertida se buscan literalmente. Los importes se introducen sin moneda ni separador de miles (por ejemplo, 1250.50); los ceros decimales finales se normalizan únicamente al buscar campos numéricos. Los códigos y nombres conservan el texto literal. Las búsquedas de etiquetas como VARIOS AGENTES y UNIDADES MIXTAS están disponibles en Clientes.

Clientes y Productos abren los filtros avanzados inicialmente con el componente desplegable existente. El campo Código indica cliente o producto según la vista. Los controles no aplicables se limpian y, al cambiar empresa, se elimina un agente seleccionado que no corresponda a ella. El selector sigue identificando agentes por empresa y código SAP y conserva los autorizados sin movimientos.

Si una página posterior a la primera queda vacía porque disminuyen los resultados, el servidor cuenta con los mismos filtros y recupera la última página válida. Si el conjunto cambia otra vez, permite una recuperación adicional a la primera página. La respuesta comunica la página efectiva y el navegador actualiza el paginador; un conjunto vacío se muestra en la página uno. Las búsquedas y los filtros nuevos mantienen el alcance de Usuario_Empresa.

Excel consulta los mismos criterios y orden que la tabla. Excel e impresión identifican los filtros activos de agente, cliente, código, producto y búsqueda cuando correspondan.

## Familias PT de BOLIK

Se adapta el filtro de familias de `K66-Analytics-Agentes-03` únicamente al perfil de un agente cuando se selecciona BOLIK. La lista de agentes y la posición del perfil suman toda la venta de BOLIK, por lo que pueden no coincidir con los importes filtrados; ambas lo indican. El catálogo proviene de OITB: nombres que empiezan por PT, con al menos un artículo en OITM. No se filtra por prefijo del código de producto. Se usa el schema configurado en HanaSchema.BOLIK y la clasificación actual del artículo, incluso para las ventas históricas.

Todas las familias PT están seleccionadas inicialmente. Se pueden elegir varias, conservando al menos una; “Seleccionar todas” restaura el conjunto. La selección se aplica a las líneas de facturas y notas de crédito de ambos períodos y recalcula ventas, crecimiento, tendencia, conteos y rankings. Un catálogo vacío o fallido bloquea el perfil y permite reintentar; nunca se sustituye por una consulta sin filtro.

Los detalles de clientes y productos del perfil conservan las familias en las búsquedas, orden, páginas, Excel e impresión. Limpiar sus filtros mantiene las familias elegidas. El perfil y sus exportaciones identifican las familias seleccionadas. Las demás vistas y empresas mantienen su alcance anterior. Los códigos se validan contra el catálogo PT en cada consulta y viajan como parámetros ODBC.

## Servicios y exportaciones
Todos los endpoints heredan Control.GerenciaComercial.Ver y Authorize del controlador. No se crean permisos nuevos.
- Alcance: empresas y agentes asignados al usuario autenticado, estado sin vínculos y advertencias de configuración.
- AnalyticsPanel: general, tendencia, agentes, cinco productos y conteos.
- AnalyticsDetalle: hasta 100 filas por página, filtros y orden parametrizados o restringidos a columnas conocidas.
- AnalyticsFamilias: catálogo PT de BOLIK, de solo lectura y bajo el mismo permiso comercial.
- AnalyticsPerfil: ventas, tendencia, conteos y, en la misma consulta de clientes y en la de productos, la primera página y los diez de menor venta (en productos, sin bonificaciones); admite selección de familias PT de BOLIK.
- AnalyticsExcel: el navegador lo descarga sin salir de la pantalla, así que un error se avisa en ella. Vuelve a consultar SAP con los filtros; hasta 40,000 filas por hoja, como el original. Exporta números como números, agrega una fila de totales y neutraliza textos interpretables como fórmulas. Dashboard exporta cinco hojas; perfil exporta agentes, clientes y producto-agente.
- PDF / Imprimir vista: usa el diálogo del navegador para imprimir o guardar la vista actual como PDF. Indica empresa, fechas, criterios y alcance de página. Las tablas imprimen la página visible; Excel contiene el detalle filtrado. Los reportes PDF completos anteriores siguen en Consultas operativas.

Las consultas de datos son SELECT, con schemas HanaSchema.* existentes y parámetros ODBC. SQL POS se mantiene disponible en Consultas operativas y no se suma a SAP. Se eliminaron los datasets ilustrativos del frontend; un fallo de fuente se informa y deshabilita exportación.

## Verificación
analytics-parity.test.js compara las consultas emitidas por C# con el SQL original, conservado sin cambios en Tests/GerenciaComercial/Fixtures/analytics-reference-sql.mjs y verificado por SHA256. Cubre 21 escenarios (exportación, USD, vendedor -1, exclusiones, créditos, cancelados, líneas sin código, unidades, bases negativas y otros) en todas las vistas, empresas, filtros de cliente, familias y agente, con VerTodo y con agentes asignados.

Para conciliar con datos reales: asignar VerTodo a un usuario, usar en ambos sistemas las mismas fechas y empresa, y comparar las cinco tarjetas, la tabla Venta general por empresa y tipo y los rankings. Si hay diferencias, comparar primero esa tabla.

El verificador analytics-sql.test.js ejecuta 29 consultas emitidas por el DAL compilado sobre datos sintéticos en SQLite. Adapta únicamente las funciones de fecha/formato y CAST de fecha de HANA; comprueba agrupaciones, créditos, alcance, documentos en USD, unidades mixtas, porcentajes, caracteres especiales, familias, búsquedas por campos de negocio, importes con ceros decimales, conteos y paginación. Usa node:sqlite integrado en Node (probado con v22.22.0), sin dependencias adicionales de producción. Esta prueba no sustituye la validación del SQL en SAP HANA real.

Las pruebas de alcance cubren uno y varios agentes, códigos iguales entre empresas, deduplicación, nombres sin prefijo y ambiguos, ausencia de vínculos, consultas manipuladas a los endpoints y parámetros de SAP/POS. Las pruebas de interfaz verifican que las fuentes esperen a la validación, los selectores se limiten a las asignaciones y el perfil individual se seleccione automáticamente. Edge añade escenarios de un agente, sin asignaciones y error de validación, además de los seis casos visuales existentes.

Ejecutar Tests/GerenciaComercial/run.ps1 para compilación, filtros, permisos, SQL generado, PDF previo, Razor y pruebas existentes. Incluye validación de códigos PT, pertenencia al catálogo, orden posicional ODBC, alcance de los cinco bloques del perfil y lectura del Excel generado. Ejecutar Tests/GerenciaComercial/analytics-browser-smoke.ps1 para las cuatro vistas, búsqueda, paginación, identidad de agentes, texto seguro, estilos y apertura de impresión en Edge con datos simulados. Verifica familias múltiples, selección mínima, respuesta atrasada, catálogo vacío/fallido, recuperación y conservación del contexto en el detalle. El script conserva el HTML de prueba en TEMP para revisión visual; esos datos no se despliegan.

La prueba de navegador carga las hojas de estilo del layout real, incluyendo Bootstrap, main.css, main-responsive.css, Site.css y ui-shell.css, dentro de una estructura con encabezado, menú y contenedor de contenido. Ejecuta las cuatro vistas a 1440, 1366, 1024, 768 y 390 px, menú compacto y zoom del 125 %. Comprueba alineación sin doble margen, superficies claras, importes largos, foco y activación por teclado, filtros desplegables, estados vacíos/error/recuperación, impresión sin margen lateral y ausencia de desbordamiento fuera de las tablas. El helper analytics-layout-browser.test.js usa DevTools de Edge sin paquetes adicionales y guarda capturas de dashboard, clientes, agentes, perfil y selector PT de BOLIK.

La comprobación contra datos reales y tiempos de respuesta de HANA requiere el entorno conectado de SMART-K66. Las pruebas locales no certifican importes reales ni planes de ejecución de SAP.
