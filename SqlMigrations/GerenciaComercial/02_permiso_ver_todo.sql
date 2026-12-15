/* Gerencia Comercial: registra Control.GerenciaComercial.VerTodo.
   Quien lo tenga ve en Analytics a todos los agentes y empresas. No amplía Consultas y reportes.
   Por defecto NO lo asigna a ningún rol. Es repetible.
   Opcional: escriba en @RolNombre el nombre exacto de un rol para asignárselo. */
USE [POS-SmartK66_DEV];
GO
SET XACT_ABORT ON;
SET NOCOUNT ON;

DECLARE @RolNombre nvarchar(150) = NULL; -- Ejemplo: N'Gerencia Comercial'

IF DB_NAME() <> N'POS-SmartK66_DEV'
    THROW 55310, 'Base incorrecta para Gerencia Comercial.', 1;
IF OBJECT_ID(N'dbo.Permiso', N'U') IS NULL OR OBJECT_ID(N'dbo.Rol', N'U') IS NULL
   OR OBJECT_ID(N'dbo.Rol_Permiso', N'U') IS NULL
    THROW 55311, 'Faltan tablas de seguridad requeridas.', 1;
IF @RolNombre IS NOT NULL AND (SELECT COUNT(*) FROM dbo.Rol WHERE Nombre = @RolNombre) <> 1
    THROW 55312, 'El rol indicado no existe o está repetido.', 1;

BEGIN TRY
    BEGIN TRANSACTION;

    DECLARE @Permiso nvarchar(100) = N'Control.GerenciaComercial.VerTodo';

    IF NOT EXISTS (SELECT 1 FROM dbo.Permiso WITH (UPDLOCK, HOLDLOCK) WHERE Nombre = @Permiso)
        INSERT dbo.Permiso (Nombre, Descripcion, Modulo)
        VALUES (@Permiso, N'Ver todos los agentes y empresas en Gerencia Comercial', N'Gerencia Comercial');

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

-- Comprobación. Un rol necesita también Control.GerenciaComercial.Ver para entrar al módulo.
SELECT Nombre, Descripcion, Modulo FROM dbo.Permiso
WHERE Nombre IN (N'Control.GerenciaComercial.Ver', N'Control.GerenciaComercial.VerTodo');
SELECT R.Rol_Id, R.Nombre AS Rol, RP.Permiso_Id
FROM dbo.Rol_Permiso RP JOIN dbo.Rol R ON R.Rol_Id = RP.Rol_Id
WHERE RP.Permiso_Id IN (N'Control.GerenciaComercial.Ver', N'Control.GerenciaComercial.VerTodo')
ORDER BY R.Nombre, RP.Permiso_Id;
GO
