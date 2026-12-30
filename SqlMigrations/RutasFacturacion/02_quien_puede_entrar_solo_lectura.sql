/* Rutas vs Facturación: SOLO LECTURA. Usuarios activos con el permiso, para revisar después de asignarlo a un rol.
   VeElMenu = 0: puede abrir la dirección, pero le falta el permiso del menú Dashboards para ver la entrada. */
SET NOCOUNT ON;
SELECT U.Login, U.Nombre,
       CASE WHEN EXISTS (
           SELECT 1 FROM dbo.Usuario_Rol UR2
           INNER JOIN dbo.Rol_Permiso RP2 ON RP2.Rol_Id = UR2.Rol_Id
           WHERE UR2.Usuario_Id = U.Usuario_Id AND RP2.Permiso_Id = N'Control.Menu.Dashboards_admin') THEN 1 ELSE 0 END AS VeElMenu
FROM dbo.Usuario U
WHERE U.Activo = 1
  AND EXISTS (SELECT 1 FROM dbo.Usuario_Rol UR
              INNER JOIN dbo.Rol_Permiso RP ON RP.Rol_Id = UR.Rol_Id
              WHERE UR.Usuario_Id = U.Usuario_Id AND RP.Permiso_Id = N'Control.RutasFacturacion.Ver')
ORDER BY U.Nombre;
