/* Rutas vs Facturación: crea el permiso y la entrada de menú dentro de "Dashboards".
   NO asigna el permiso a ningún rol. Se puede repetir sin duplicar nada.
   1) Ejecutar tal cual (@Aplicar = 0): solo muestra lo que haría.
   2) Si el resultado es correcto, cambiar @Aplicar a 1 y ejecutar de nuevo.
   POS-SmartK66_DEV es la base de PRODUCCIÓN; POS-SmartK66 es la de pruebas. */
SET NOCOUNT ON;
SET XACT_ABORT ON;
DECLARE @BaseEsperada sysname = N'POS-SmartK66_DEV', @Aplicar bit = 0;

DECLARE @MenuPadreId int = 570, @PermisoPadre nvarchar(100) = N'Control.Menu.Dashboards_admin';
DECLARE @Permiso nvarchar(100) = N'Control.RutasFacturacion.Ver',
        @Modulo nvarchar(200) = N'Dashboards',
        @Descripcion nvarchar(500) = N'Ver dashboard Rutas vs Facturaci' + NCHAR(243) + N'n (todas las empresas)',
        @Titulo nvarchar(100) = N'Dashboard Rutas vs Facturaci' + NCHAR(243) + N'n',
        @Icono nvarchar(50) = N'clip-truck';

IF DB_NAME() <> @BaseEsperada THROW 56200, 'Base incorrecta: revise @BaseEsperada.', 1;
IF OBJECT_ID(N'dbo.Permiso', N'U') IS NULL OR OBJECT_ID(N'dbo.Menu', N'U') IS NULL
    THROW 56201, 'Faltan tablas de seguridad requeridas.', 1;
IF NOT EXISTS (SELECT 1 FROM dbo.Menu
               WHERE Menu_Id = @MenuPadreId AND PermisoId = @PermisoPadre AND Menu_Padre_Id IS NULL AND IsActive = 1)
    THROW 56202, 'El menú Dashboards no es el esperado: revise @MenuPadreId.', 1;
IF EXISTS (SELECT 1 FROM dbo.Permiso WHERE Nombre = @Permiso AND (Descripcion <> @Descripcion OR Modulo <> @Modulo))
    THROW 56203, 'El permiso ya existe con otra descripción o módulo.', 1;
IF EXISTS (SELECT 1 FROM dbo.Menu
           WHERE (Nombre = N'RutasFacturacion' OR Controller = N'RutasFacturacion')
             AND (ISNULL(Controller, N'') <> N'RutasFacturacion' OR ISNULL(Action, N'') <> N'Index'
                  OR ISNULL(PermisoId, N'') <> @Permiso OR ISNULL(Menu_Padre_Id, -1) <> @MenuPadreId))
    THROW 56204, 'Ya existe una entrada de menú incompatible.', 1;

SELECT DB_NAME() AS Base, @Aplicar AS Aplicar, @Permiso AS Permiso,
       CASE WHEN EXISTS (SELECT 1 FROM dbo.Permiso WHERE Nombre = @Permiso) THEN N'EXISTE' ELSE N'POR CREAR' END AS EstadoPermiso,
       CASE WHEN EXISTS (SELECT 1 FROM dbo.Menu WHERE Controller = N'RutasFacturacion') THEN N'EXISTE' ELSE N'POR CREAR' END AS EstadoMenu,
       (SELECT Titulo FROM dbo.Menu WHERE Menu_Id = @MenuPadreId) AS MenuPadre;
IF @Aplicar = 0 RETURN;

BEGIN TRY
    BEGIN TRANSACTION;

    IF NOT EXISTS (SELECT 1 FROM dbo.Permiso WITH (UPDLOCK, HOLDLOCK) WHERE Nombre = @Permiso)
        INSERT dbo.Permiso (Nombre, Descripcion, Modulo) VALUES (@Permiso, @Descripcion, @Modulo);

    -- Menu_Id no es autonumérico: se toma el siguiente con la tabla bloqueada.
    DECLARE @MenuId int, @Orden int;
    SELECT @MenuId = ISNULL(MAX(Menu_Id), 0) + 1 FROM dbo.Menu WITH (TABLOCKX, HOLDLOCK);
    SELECT @Orden = ISNULL(MAX(Orden), 0) + 1 FROM dbo.Menu WHERE Menu_Padre_Id = @MenuPadreId;

    IF NOT EXISTS (SELECT 1 FROM dbo.Menu WHERE Controller = N'RutasFacturacion')
        INSERT dbo.Menu (Menu_Id, Menu_Padre_Id, Nombre, Titulo, Action, Controller, Orden, IconName, IsActive, PermisoId)
        VALUES (@MenuId, @MenuPadreId, N'RutasFacturacion', @Titulo, N'Index', N'RutasFacturacion', @Orden, @Icono, 1, @Permiso);

    COMMIT TRANSACTION;
END TRY
BEGIN CATCH
    IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
    THROW;
END CATCH;

SELECT P.Nombre AS Permiso, P.Descripcion, P.Modulo,
       (SELECT COUNT(*) FROM dbo.Rol_Permiso RP WHERE RP.Permiso_Id = P.Nombre) AS RolesConElPermiso
FROM dbo.Permiso P WHERE P.Nombre = @Permiso;
SELECT Menu_Id, Menu_Padre_Id, Nombre, Titulo, Controller, Action, Orden, IconName, IsActive, PermisoId
FROM dbo.Menu WHERE Controller = N'RutasFacturacion';
