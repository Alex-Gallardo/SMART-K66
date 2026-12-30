/* Status MP: registra el permiso y la entrada del menú, junto a Dashboard OTIF.
   Por defecto NO asigna el permiso a ningún rol. Es repetible.
   Opcional: escriba en @RolNombre el nombre exacto de un rol para asignárselo.
   ATENCIÓN: POS-SmartK66_DEV es la base de PRODUCCIÓN, aunque el nombre sugiera lo contrario.
   Para probarlo antes en pruebas, usar POS-SmartK66 en USE y en la validación de DB_NAME(). */
USE [POS-SmartK66_DEV];
GO
SET XACT_ABORT ON;
SET NOCOUNT ON;

DECLARE @RolNombre nvarchar(150) = NULL; -- Ejemplo: N'PRODUCCION'

IF DB_NAME() <> N'POS-SmartK66_DEV'
    THROW 58100, 'Base incorrecta para Status MP.', 1;
IF OBJECT_ID(N'dbo.Permiso', N'U') IS NULL OR OBJECT_ID(N'dbo.Menu', N'U') IS NULL
   OR OBJECT_ID(N'dbo.Rol', N'U') IS NULL OR OBJECT_ID(N'dbo.Rol_Permiso', N'U') IS NULL
    THROW 58101, 'Faltan tablas de seguridad requeridas.', 1;
IF @RolNombre IS NOT NULL AND (SELECT COUNT(*) FROM dbo.Rol WHERE Nombre = @RolNombre) <> 1
    THROW 58102, 'El rol indicado no existe o está repetido.', 1;

BEGIN TRY
    BEGIN TRANSACTION;

    DECLARE @Permiso nvarchar(100) = N'Control.Dashboards.Ver_dashboard_StatusMP';

    -- Mismo módulo que el permiso de OTIF, para que aparezcan juntos al administrar roles.
    DECLARE @Modulo nvarchar(200) =
        (SELECT Modulo FROM dbo.Permiso WHERE Nombre = N'Control.Dashboards.Ver_dashboard_OTIF');

    IF NOT EXISTS (SELECT 1 FROM dbo.Permiso WITH (UPDLOCK, HOLDLOCK) WHERE Nombre = @Permiso)
        INSERT dbo.Permiso (Nombre, Descripcion, Modulo)
        VALUES (@Permiso, N'Consultar el dashboard Status MP (papel y vasos de papel)',
                ISNULL(@Modulo, N'Dashboards'));

    IF (SELECT COUNT(*) FROM dbo.Menu WHERE Controller = N'StatusMP' AND Action = N'Index') > 1
        THROW 58103, 'Hay más de una entrada de menú de Status MP.', 1;

    IF EXISTS (SELECT 1 FROM dbo.Menu WHERE Controller = N'StatusMP' AND Action = N'Index')
    BEGIN
        IF EXISTS (SELECT 1 FROM dbo.Menu WHERE Controller = N'StatusMP' AND Action = N'Index'
                   AND PermisoId <> @Permiso)
            THROW 58104, 'La entrada de menú existente de Status MP usa otro permiso.', 1;
    END
    ELSE
    BEGIN
        IF (SELECT COUNT(*) FROM dbo.Menu WHERE Controller = N'OTIF' AND Action = N'Index'
            AND Menu_Padre_Id IS NOT NULL) <> 1
            THROW 58105, 'No se encontró un único menú padre: revise la entrada de Dashboard OTIF.', 1;

        DECLARE @PadreId int, @MenuId int, @Orden int;
        SELECT @PadreId = Menu_Padre_Id FROM dbo.Menu
        WHERE Controller = N'OTIF' AND Action = N'Index' AND Menu_Padre_Id IS NOT NULL;
        SELECT @MenuId = ISNULL(MAX(Menu_Id), 0) + 1 FROM dbo.Menu WITH (TABLOCKX, HOLDLOCK);
        SELECT @Orden = ISNULL(MAX(Orden), 0) + 1 FROM dbo.Menu WHERE Menu_Padre_Id = @PadreId;

        INSERT dbo.Menu (Menu_Id, Menu_Padre_Id, Nombre, Titulo, Action, Controller,
                         Orden, IconName, IsActive, PermisoId)
        VALUES (@MenuId, @PadreId, N'Dashboard Status MP', N'Dashboard Status MP', N'Index',
                N'StatusMP', @Orden, N'clip-file-pdf', 1, @Permiso);
    END;

    INSERT dbo.Rol_Permiso (Rol_Id, Permiso_Id)
    SELECT R.Rol_Id, @Permiso
    FROM dbo.Rol R
    WHERE R.Nombre = @RolNombre
      AND NOT EXISTS (SELECT 1 FROM dbo.Rol_Permiso RP WITH (UPDLOCK, HOLDLOCK)
                      WHERE RP.Rol_Id = R.Rol_Id AND RP.Permiso_Id = @Permiso);

    COMMIT TRANSACTION;
END TRY
BEGIN CATCH
    IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
    THROW;
END CATCH;
GO

-- Comprobación.
SELECT Nombre, Descripcion, Modulo FROM dbo.Permiso
WHERE Nombre = N'Control.Dashboards.Ver_dashboard_StatusMP';

SELECT M.Menu_Id, P.Titulo AS Padre, P.PermisoId AS PermisoDelPadre, P.IsActive AS PadreActivo,
       M.Titulo, M.Controller, M.Orden, M.IsActive, M.PermisoId
FROM dbo.Menu M
LEFT JOIN dbo.Menu P ON P.Menu_Id = M.Menu_Padre_Id
WHERE M.Controller = N'StatusMP';

-- El menú solo muestra Status MP a los roles que también ven el grupo que lo contiene.
SELECT R.Rol_Id, R.Nombre AS Rol,
       CASE WHEN EXISTS (SELECT 1 FROM dbo.Rol_Permiso X WHERE X.Rol_Id = R.Rol_Id
                         AND X.Permiso_Id = N'Control.Dashboards.Ver_dashboard_StatusMP')
            THEN 'Si' ELSE 'No' END AS PuedeEntrar,
       CASE WHEN EXISTS (SELECT 1 FROM dbo.Rol_Permiso X
                         JOIN dbo.Menu P ON P.PermisoId = X.Permiso_Id
                         JOIN dbo.Menu M ON M.Menu_Padre_Id = P.Menu_Id AND M.Controller = N'StatusMP'
                         WHERE X.Rol_Id = R.Rol_Id)
            THEN 'Si' ELSE 'No' END AS VeElGrupoDelMenu
FROM dbo.Rol R
ORDER BY R.Nombre;
GO
