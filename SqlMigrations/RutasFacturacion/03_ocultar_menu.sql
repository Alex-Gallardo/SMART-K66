/* Rutas vs Facturación: oculta la entrada de menú sin borrar nada. Usar solo si hay que retirar el dashboard.
   El acceso por dirección se corta quitando Control.RutasFacturacion.Ver a los roles, en la pantalla de Roles. */
SET NOCOUNT ON;
DECLARE @BaseEsperada sysname = N'POS-SmartK66_DEV', @Aplicar bit = 0;
IF DB_NAME() <> @BaseEsperada THROW 56400, 'Base incorrecta: revise @BaseEsperada.', 1;
IF @Aplicar = 1 UPDATE dbo.Menu SET IsActive = 0 WHERE Controller = N'RutasFacturacion' AND IsActive = 1;
SELECT Menu_Id, Titulo, IsActive, @Aplicar AS Aplicar FROM dbo.Menu WHERE Controller = N'RutasFacturacion';
