# Permiso de Gerencia Comercial

Ejecutar `01_permiso_menu.sql` en la base `POS-SmartK66_DEV` al desplegar el cambio. El script es repetible y registra `Control.GerenciaComercial.Ver` junto con la entrada principal del menú.

El permiso queda **sin asignar a roles**, según lo solicitado. Hasta que se conceda desde la administración de roles, ningún usuario podrá ver la entrada ni consultar la vista o sus endpoints. La última consulta del script permite comprobar las asignaciones existentes.

## Ver todos los agentes y empresas

`02_permiso_ver_todo.sql` registra `Control.GerenciaComercial.VerTodo`. Quien lo tenga ve en el Analytics de Gerencia Comercial a todos los agentes y empresas, sin depender de `Usuario_Empresa`. No amplía Consultas y reportes. El rol también necesita `Control.GerenciaComercial.Ver`.

Tampoco se asigna a ningún rol por defecto: puede hacerse desde la administración de roles o escribiendo el nombre exacto del rol en `@RolNombre` antes de ejecutar. Para producción, cambiar `POS-SmartK66_DEV` por `POS-SmartK66` en las dos líneas que lo mencionan.

Sin ejecutar este script el módulo sigue funcionando; todos los usuarios quedan limitados a sus agentes asignados.
