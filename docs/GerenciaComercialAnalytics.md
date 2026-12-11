# Analytics integrado en Gerencia Comercial

La nueva entrada /GerenciaComercial/Index adapta el frontend de [analytics-agents-k66](https://github.com/Alex-Gallardo/analytics-agents-k66), revisión 3c3e429829e51d97c08d17e99cf6557a7216f295. El HTML, diseño y gráficos SVG se adaptaron a Razor y a servicios C# de SMART-K66. No requiere Node.js, Express, otro puerto, otra sesión ni credenciales nuevas.

## Navegación

La presentación usa las superficies claras, bordes, controles y azul institucional de SMART-K66. Las clases internas llevan el prefijo gca- para impedir que el shell aplique márgenes de navegación al contenido del módulo. Las empresas se distinguen con acentos discretos en el selector. Los filtros avanzados y criterios de cobertura son desplegables; los filtros no aplicables a una vista se ocultan.
- Resumen: ventas LOCAL en GTQ sin IVA, actuales/anteriores, crecimiento, conteos completos, tendencia mensual, empresas y rankings.
- Venta general, Agentes, Clientes, Productos y Producto–Agente: búsqueda, filtros, orden y paginación en SAP.
- Dashboard de agentes: selector por empresa y SlpCode, indicadores, tendencia, diez clientes principales y diez resultados producto/unidad. “Explorar todos los productos” abre el detalle paginado del agente.
- Consultas operativas y reportes: /GerenciaComercial/Operaciones conserva el panel previo, sus consultas SAP/SQL, análisis y reportes existentes.

## Alcance por Usuario_Empresa

El permiso existente Control.GerenciaComercial.Ver habilita el módulo. Los datos disponibles se limitan a las asignaciones del usuario autenticado obtenidas mediante UsuarioEmpresaBL.ObtenerPorUsuarioId; el navegador no proporciona la identidad ni el conjunto autorizado. No se agregan permisos ni excepciones por rol.

Cada vínculo se identifica por empresa y SlpCode. Los códigos numéricos y el formato código-nombre se normalizan y deduplican por esa pareja. Los registros que contienen solo un nombre se resuelven contra OSLP con parámetros y solo se aceptan si hay una coincidencia única en su empresa. Asignaciones desconocidas, incompletas o ambiguas se omiten con un aviso. Sin asignaciones válidas o ante un fallo de validación no se consultan movimientos comerciales.

Alcance devuelve únicamente las empresas y los agentes vinculados. Una única empresa y un único agente se seleccionan automáticamente; los demás usuarios pueden consultar su consolidado y perfiles individuales. “Todos” significa todos sus agentes asignados. Los agentes sin movimientos siguen disponibles en el selector. Se conserva la interfaz y el filtro de familias PT.

Los predicados se aplican en SAP/SQL antes de agrupar, contar, calcular participaciones y paginar. Las ventas, créditos y pedidos SAP se atribuyen al SlpCode del documento; la cartera y los cobros operativos se restringen a la asignación actual del cliente en OCRD. El catálogo operativo de productos se limita a artículos de facturas autorizadas. Las participaciones usan el resultado de los agentes autorizados de cada empresa y moneda, antes de los filtros del detalle.

En POS, Pedido_K66.Vendedor es texto. El alcance compara empresa y código completo asignado o nombre SAP inequívoco, utilizando parámetros y comparación binaria. Los nombres SAP vacíos o duplicados no autorizan una coincidencia por nombre. Un fallo al resolver esa correspondencia bloquea la consulta SQL; no existe una alternativa de acceso general.

La protección cubre Analytics, Consultas operativas, históricos, comparativos, avances, detalles y exportaciones Excel/PDF. Solicitudes directas a empresas o agentes ajenos reciben HTTP 403. Los detalles verifican la pertenencia del encabezado antes de consultar sus renglones o contactos. La caché del resumen incorpora usuario y huella de sus asignaciones, calculadas en cada solicitud. No requiere migraciones ni nuevas claves de configuración.

## Datos y criterios
Se consultan OINV/INV1 menos ORIN/RIN1, sin documentos cancelados, solo documentos de artículos y líneas con ItemCode. Las fechas inclusivas usan DocDate; la comparación corresponde a las mismas fechas del año anterior y admite hasta un año. La tendencia conserva mes y año para rangos que cruzan diciembre.

Resumen y su Excel usan únicamente LOCAL (CardCode con prefijo CL), calculado con LineTotal de facturas menos notas de crédito, independientemente de la moneda del documento. El filtro se aplica antes de agrupar, contar y calcular rankings y participaciones, conservando el alcance por Usuario_Empresa. Reproduce siempre los criterios del proyecto de referencia: excluye CL0149, OTROS y EMPLEADOS; requiere coincidencia con OSLP y conserva las líneas de documentos de artículos aunque su ItemCode esté vacío. Estos criterios no dependen del selector de cobertura de otras vistas. No incluye exportación. Sus importes se presentan en GTQ sin IVA.

El selector Moneda se retiró de Index. Las demás vistas mantienen su criterio existente y el valor predeterminado GTQ; sus endpoints conservan compatibilidad con USD. En estas vistas, GTQ usa LineTotal para documentos Q/QTZ/GTQ; USD usa TotalFrgn para documentos USD. No se mezclan monedas ni se convierten en el navegador. Esta base de líneas puede diferir de los totales de encabezado del panel operativo por descuentos y ajustes; no representa una conciliación contable con ese panel.

En las demás vistas, la cobertura predeterminada es Completa. En Resumen, Criterios de consulta muestra las exclusiones fijas y oculta únicamente su selector de cobertura; al volver al detalle se conserva la selección anterior. El Excel y la impresión de Resumen identifican la cobertura Analytics. “Exclusiones Analytics” reproduce las exclusiones explícitas del origen: cliente CL0149 y vendedores OTROS/EMPLEADOS. Local/Exportación conserva el criterio del origen: prefijo CL del código del cliente. No equivale al frente comercial del usuario.

Las vistas de detalle y sus filtros identifican agentes por Empresa|SlpCode. Fuera de Resumen, los conteos distinguen empresa y solo cuentan líneas con importe actual no cero. Productos y Producto–Agente separan las cantidades por unidad; Clientes las muestra solo cuando existe una unidad única. La participación usa el total de los agentes autorizados de la empresa y moneda antes de filtrar el detalle. Base anterior cero muestra N/D. Fuera de Resumen, base negativa usa valor absoluto para calcular la variación. Las participaciones con importes negativos se muestran como importes en lugar de un anillo.

Resumen indica el rango aplicado y cuántas asignaciones de agente abarca la empresa seleccionada. Los conteos incluyen los grupos de cliente y producto de cualquiera de los dos períodos, incluso si el importe actual es cero. El ranking de agentes suma las ventas autorizadas por nombre como en la referencia. El ranking y la hoja de productos consolidan el importe por empresa y código antes de ordenar, y las cantidades de unidades mixtas quedan vacías en Excel. La variación de Resumen divide la diferencia por el importe anterior con su signo.

## Filtro de productos por cliente y consolidación de Clientes

Se adaptan los cambios de Clientes y Productos del paquete local K66-Analytics-Agentes-03 (CAMBIOS_2026-12-09.md) a las consultas C# existentes.

En Productos y Producto–Agente, Cliente / razón social busca parcialmente por código SAP o nombre del cliente, sin distinguir mayúsculas. Se parametriza y se aplica antes de agrupar productos, sobre facturas y notas de crédito de ambos períodos. Los caracteres %, _ y barra invertida se tratan como texto literal. Se combina con empresa, fechas, moneda, agente, producto, cobertura y familias PT cuando estén presentes. Los productos conservan su separación por unidad.

La participación mantiene la base de empresa y moneda autorizada con los criterios previos de agente/familia, antes del nuevo filtro de cliente. El filtro no modifica el Dashboard general. La escritura espera 400 ms y reinicia la página; los resultados anteriores se retiran durante la consulta. Excel e impresión quedan bloqueados mientras exista una consulta pendiente o fallida. Las respuestas atrasadas se descartan y cambiar de vista cancela las consultas diferidas.

Clientes muestra una fila por empresa y código SAP. Los importes anterior y actual consolidan las líneas autorizadas de todas las unidades y agentes. Si intervienen distintos códigos de agente, se muestra VARIOS AGENTES, incluso si sus nombres coinciden. Si existe una sola unidad en los períodos comparados se suman las cantidades; si hay varias se muestra UNIDADES MIXTAS y las cantidades son no aplicables (—). Un cero real se conserva como cero.

Excel vuelve a consultar SAP con los mismos filtros, identifica el cliente en el encabezado y deja vacías las cantidades no aplicables. La impresión también identifica el filtro. Se conserva Usuario_Empresa y el permiso Control.GerenciaComercial.Ver.

## Búsqueda y filtros por vista

La búsqueda general se ejecuta en servidor sobre los campos de negocio aplicables de cada vista: empresa, códigos, nombres, agentes, unidades, tipo, importes y métricas visibles. Se excluyen claves internas y metadatos de paginación. Los criterios son texto parcial sin distinguir mayúsculas; %, _ y barra invertida se buscan literalmente. Los importes se introducen sin moneda ni separador de miles (por ejemplo, 1250.50); los ceros decimales finales se normalizan únicamente al buscar campos numéricos. Los códigos y nombres conservan el texto literal. Las búsquedas de etiquetas como VARIOS AGENTES y UNIDADES MIXTAS están disponibles en Clientes.

Clientes, Productos y Producto–Agente abren los filtros avanzados inicialmente con el componente desplegable existente. El campo Código indica cliente o producto según la vista. Los controles no aplicables se limpian y, al cambiar empresa, se elimina un agente seleccionado que no corresponda a ella. El selector sigue identificando agentes por empresa y código SAP y conserva los autorizados sin movimientos.

Si una página posterior a la primera queda vacía porque disminuyen los resultados, el servidor cuenta con los mismos filtros y recupera la última página válida. Si el conjunto cambia otra vez, permite una recuperación adicional a la primera página. La respuesta comunica la página efectiva y el navegador actualiza el paginador; un conjunto vacío se muestra en la página uno. Las búsquedas y los filtros nuevos mantienen el alcance de Usuario_Empresa.

Excel consulta los mismos criterios y orden que la tabla. Excel e impresión identifican los filtros activos de agente, cliente, código, producto y búsqueda cuando correspondan. Los porcentajes conservan la base autorizada previa al filtro de detalle.

## Familias PT de BOLIK

Se adapta el filtro de familias de `K66-Analytics-Agentes-03` únicamente al Perfil de agente cuando se selecciona BOLIK. El catálogo proviene de OITB: nombres que empiezan por PT, con al menos un artículo en OITM. No se filtra por prefijo del código de producto. Se usa el schema configurado en HanaSchema.BOLIK y la clasificación actual del artículo, incluso para las ventas históricas.

Todas las familias PT están seleccionadas inicialmente. Se pueden elegir varias, conservando al menos una; “Seleccionar todas” restaura el conjunto. La selección se aplica a las líneas de facturas y notas de crédito de ambos períodos y recalcula ventas, crecimiento, tendencia, conteos y rankings. Un catálogo vacío o fallido bloquea el perfil y permite reintentar; nunca se sustituye por una consulta sin filtro.

“Explorar todos los productos” conserva las familias en las búsquedas, orden, páginas, Excel e impresión. Limpiar filtros de detalle conserva ese contexto; entrar desde la navegación habitual lo elimina. El perfil y sus exportaciones identifican las familias seleccionadas. Las demás vistas y empresas mantienen su alcance anterior. Los códigos se validan contra el catálogo PT en cada consulta y viajan como parámetros ODBC.

## Servicios y exportaciones
Todos los endpoints heredan Control.GerenciaComercial.Ver y Authorize del controlador. No se crean permisos nuevos.
- Alcance: empresas y agentes asignados al usuario autenticado, estado sin vínculos y advertencias de configuración.
- AnalyticsPanel: general, tendencia, agentes, cinco resultados por empresa y producto y conteos. Máximo 10,000 agentes, con error visible si se supera.
- AnalyticsDetalle: hasta 100 filas por página, filtros y orden parametrizados o restringidos a columnas conocidas.
- AnalyticsFamilias: catálogo PT de BOLIK, de solo lectura y bajo el mismo permiso comercial.
- AnalyticsPerfil: ventas, tendencia, clientes principales agregados por cliente y productos separados por medida; admite selección de familias PT de BOLIK.
- AnalyticsExcel: vuelve a consultar SAP con los filtros; hasta 10,000 filas por hoja. Exporta números como números y neutraliza textos interpretables como fórmulas. Dashboard exporta cinco hojas; perfil exporta agentes, clientes y producto-agente.
- PDF / Imprimir vista: usa el diálogo del navegador para imprimir o guardar la vista actual como PDF. Indica empresa, fechas, moneda, cobertura y alcance de página. Las tablas imprimen la página visible; Excel contiene el detalle filtrado. Los reportes PDF completos anteriores siguen en Consultas operativas.

Las consultas de datos son SELECT, con schemas HanaSchema.* existentes y parámetros ODBC. SQL POS se mantiene disponible en Consultas operativas y no se suma a SAP. Se eliminaron los datasets ilustrativos del frontend; un fallo de fuente se informa y deshabilita exportación.

## Conciliación en SAP

Para el 10/12/2026, consultar el mismo día en ambos sistemas y comparar por empresa la fila LOCAL de la tabla de referencia con la venta actual de Resumen. La tarjeta principal del proyecto independiente suma también EXPORTACIÓN. Para medir la diferencia de alcance, filtrar los movimientos LOCAL de referencia a los mismos pares empresa y SlpCode de la sesión SMART-K66. Contrastar por separado el efecto de los agentes no vinculados y las asignaciones inválidas.

## Verificación
El verificador analytics-sql.test.js ejecuta 41 consultas emitidas por el DAL compilado sobre datos sintéticos en SQLite. Adapta únicamente las funciones de fecha/formato y CAST de fecha de HANA; comprueba agrupaciones, créditos, alcance, monedas, unidades mixtas, porcentajes, caracteres especiales, familias, búsquedas por campos de negocio, importes con ceros decimales, conteos y paginación. Usa node:sqlite integrado en Node (probado con v22.22.0), sin dependencias adicionales de producción. Esta prueba no sustituye la validación del SQL en SAP HANA real.

analytics-summary-parity.test.js compara las consultas emitidas por C# con el módulo SQL original del paquete K66-Analytics-Agentes-03-Cambios/K66-Analytics-Agentes-03/backend/src/sql.js, conservado sin cambios en Tests/GerenciaComercial/Fixtures/analytics-reference-sql.mjs (SHA256 normalizado a LF: d5066b35356f99cd9c6452321495601c76ca15a002017467d70fdf953250be7e). La referencia solo se usa en pruebas y no requiere instalar el backend original. Ejecuta 20 escenarios sobre seis dimensiones y tres empresas. La misma base en memoria se acota a LOCAL y a los agentes autorizados antes de ejecutar la referencia, sin cambiar su SQL comercial. Incluye CL0149, OTROS, EMPLEADOS, OSLP ausente/nulo, ItemCode vacío/nulo, créditos, cancelados, moneda documental USD, fechas y alcance. Esta prueba detectó la inclusión indebida de CL0149 antes de la corrección. Los importes se comparan con la consulta original, no con cifras de producción reconstruidas en fixtures.

Las pruebas de alcance cubren uno y varios agentes, códigos iguales entre empresas, deduplicación, nombres sin prefijo y ambiguos, ausencia de vínculos, consultas manipuladas a los endpoints y parámetros de SAP/POS. Las pruebas de interfaz verifican que las fuentes esperen a la validación, los selectores se limiten a las asignaciones y el perfil individual se seleccione automáticamente. Edge añade escenarios de un agente, sin asignaciones y error de validación, además de los seis casos visuales existentes.

Ejecutar Tests/GerenciaComercial/run.ps1 para compilación, filtros, permisos, SQL generado, PDF previo, Razor y pruebas existentes. Incluye validación de códigos PT, pertenencia al catálogo, orden posicional ODBC, alcance de los cinco bloques del perfil y lectura del Excel generado. Ejecutar Tests/GerenciaComercial/analytics-browser-smoke.ps1 para las siete vistas, búsqueda, paginación, identidad de agentes, retiro del selector Moneda, criterio LOCAL del resumen, texto seguro, estilos y apertura de impresión en Edge con datos simulados. Verifica familias múltiples, selección mínima, respuesta atrasada, catálogo vacío/fallido, recuperación y conservación del contexto en el detalle. El script conserva el HTML de prueba en TEMP para revisión visual; esos datos no se despliegan.

La prueba de navegador carga las hojas de estilo del layout real, incluyendo Bootstrap, main.css, main-responsive.css, Site.css y ui-shell.css, dentro de una estructura con encabezado, menú y contenedor de contenido. Ejecuta las siete vistas a 1440, 1366, 1024, 768 y 390 px, menú compacto y zoom del 125 %. Comprueba alineación sin doble margen, superficies claras, importes largos, foco y activación por teclado, filtros desplegables, estados vacíos/error/recuperación, impresión sin margen lateral y ausencia de desbordamiento fuera de las tablas. El helper analytics-layout-browser.test.js usa DevTools de Edge sin paquetes adicionales y guarda capturas de dashboard, clientes, perfil y selector PT de BOLIK.

La comprobación contra datos reales y tiempos de respuesta de HANA requiere el entorno conectado de SMART-K66. Las pruebas locales no certifican importes reales ni planes de ejecución de SAP.
