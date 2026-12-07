using System;
using System.Collections.Generic;
using System.Linq;
using System.Reflection;
using System.Web.Mvc;
using DiamDev.Give.Entities;
using DiamDev.Give.DAL;
using DiamDev.Give.UI.Controllers;

internal static class PanelTests
{
    static int n;
    static void Check(bool valor,string mensaje){n++;if(!valor) throw new Exception(mensaje);}
    static void Rechaza(Action accion,int status){try{accion();}catch(PilotoException e){Check(e.StatusCode==status,"Estado de rechazo");return;}throw new Exception("Faltó rechazar la operación");}
    public static int Run()
    {
        var hoy=new DateTime(2026,9,29);
        var f=new PilotoPanelFiltro();f.Validar(hoy);Check(f.Desde=="2026-09-29" && f.Liquidacion=="no" && f.Seccion=="rutas","Inicio en rutas sin liquidadas");
        foreach(var estado in new[]{"B","A","E","C","L","X"}) {var filtro=new PilotoPanelFiltro{Estado=estado};filtro.Validar(hoy);Check(filtro.Estado==estado,"Panel acepta estado "+estado);}
        Check(new PilotoRuta{Estado="B"}.EstadoNombre=="Borrador" && new PilotoRuta{Estado="L"}.EstadoNombre=="Liquidada","Panel identifica nuevos estados");
        Check(PilotoPanelReglas.TamanoPagina==50,"Cada página admite hasta 50 resultados");
        Check(PilotoReglas.HoraEntregaGuatemala(new DateTime(2026,10,17,2,15,45,900,DateTimeKind.Utc))==new TimeSpan(20,15,45),"Hora de entrega usa Guatemala y segundos completos");
        foreach (var periodo in new[] {
            new { Desde="2026-10-01", Hasta="2026-10-01", Inicio=new DateTime(2026,10,1), Fin=new DateTime(2026,10,2) },
            new { Desde="2026-09-01", Hasta="2026-10-01", Inicio=new DateTime(2026,9,1), Fin=new DateTime(2026,10,2) },
            new { Desde="2026-09-01", Hasta="2026-10-02", Inicio=new DateTime(2026,9,1), Fin=new DateTime(2026,10,3) },
            new { Desde="2026-10-01", Hasta="2026-12-07", Inicio=new DateTime(2026,10,1), Fin=new DateTime(2026,12,8) },
            new { Desde="2025-01-01", Hasta="2026-12-31", Inicio=new DateTime(2025,1,1), Fin=new DateTime(2027,1,1) }
        }) {
            var filtro=new PilotoPanelFiltro{Desde=periodo.Desde,Hasta=periodo.Hasta,Liquidacion="todas"};
            filtro.Validar(hoy);
            Check(filtro.Inicio==periodo.Inicio && filtro.Fin==periodo.Fin,"Incluye todo el período "+periodo.Desde+" a "+periodo.Hasta);
        }
        Rechaza(()=>new PilotoPanelFiltro{Desde="2026-02-30",Hasta="2026-03-01"}.Validar(hoy),400);
        Rechaza(()=>new PilotoPanelFiltro{Desde="9999-12-30",Hasta="9999-12-31"}.Validar(hoy),400);
        Rechaza(()=>new PilotoPanelFiltro{Desde="2026-09-30",Hasta="2026-09-29"}.Validar(hoy),400);
        Rechaza(()=>new PilotoPanelFiltro{Estado="E'; DROP"}.Validar(hoy),400);
        Rechaza(()=>new PilotoPanelFiltro{Pagina=0}.Validar(hoy),400);
        Rechaza(()=>new PilotoPanelFiltro{Usuario=-1}.Validar(hoy),400);
        Rechaza(()=>PilotoPanelReglas.ExigirAcceso(true,false),403);
        Rechaza(()=>PilotoPanelReglas.ExigirAcceso(false,true),403);
        PilotoPanelReglas.ExigirAcceso(true,true);
        Check(PilotoPanelReglas.Permiso!="Pilotos.Administrar","Permisos separados");
        foreach(var metodo in new[]{"Panel","PanelDetalle","PanelImagen","PanelExportar"}) {
            var action=typeof(PilotoController).GetMethod(metodo);
            Check(action.GetCustomAttributes(typeof(HttpGetAttribute),false).Length==1,"Panel solo consulta: "+metodo);
        }
        var dao=(PilotoPanelDA)System.Runtime.Serialization.FormatterServices.GetUninitializedObject(typeof(PilotoPanelDA));
        typeof(PilotoPanelDA).GetField("apk",BindingFlags.Instance|BindingFlags.NonPublic).SetValue(dao,"[TEST_RUTAS]");
        Check(dao.SqlCrearRutas.Contains("INTO #PanelRutas") && !dao.SqlCrearRutas.Contains("@"),"La tabla temporal se crea fuera del comando parametrizado");
        Check(dao.SqlRutas.StartsWith("INSERT #PanelRutas") && !dao.SqlRutas.Contains("INTO #PanelRutas"),"La consulta parametrizada solo inserta en la tabla existente");
        Check(dao.SqlRutas.Contains("r.STATUS IN(N'B',N'A',N'E',N'C',N'L',N'X')"),"Panel incluye nuevos estados y conserva anuladas históricas");
        Check(dao.SqlAsignaciones.Contains("JOIN Accesos a ON a.Empleado_RowId=e.ROWID AND a.EmpresaId IS NULL") &&
              dao.SqlAsignaciones.Contains("JOIN dbo.PilotoEmpresaPlaca ep ON ep.Placa=r.PLACA") &&
              dao.SqlAsignaciones.Contains("pv.Activo=1") && dao.SqlAsignaciones.Contains("v.ESTADO=1") &&
              !dao.SqlAsignaciones.Contains("PilotoCentro"),"Panel asigna pilotos propios por identidad y empresas por placa activa");
        var p=new PilotoPanelPiloto{Id=10,Login="piloto",Empleado="JULIO",Operador="piloto",CuentaActiva=true,RolPiloto=true,PermisoVer=true,PermisoConfirmar=true,VinculoActivo=true,EmpleadoActivo=true,EmpleadoUnico=true};p.Centros.Add("PC");p.PlacasDisponibles.Add("ABC");p.Placas.Add("ABC");
        var datos=new PilotoRuta{Id="RUTA",Estado="E",Piloto="JULIO",Centro="PC",Placa="ABC",Fecha=hoy};
        Check(p.Coincide(new PilotoRuta{Piloto="JULIO",Centro="OTRO",Placa="OTRA"}),"piloto propio coincide aunque cambien centro y placa");
        Check(!p.Coincide(new PilotoRuta{Piloto="OTRO",Centro="PC",Placa="ABC"}),"piloto propio no accede a rutas de otro piloto");
        p.Centros.Clear();p.Placas.Clear();p.PlacasDisponibles.Clear();p.Revisar();
        Check(p.PuedeConsultar && p.Alertas.Count==0 && p.Coincide(datos),"sin centros ni placas sigue disponible el acceso del piloto propio");
        datos.Documentos.Add(new PilotoDocumento{RowId=1,Documento="F1",Cliente="CLIENTE",Direccion="DIR"});
        datos.Version=PilotoReglas.Version(datos);
        var ruta=new PilotoPanelRuta{Datos=datos};ruta.Pilotos.Add(p);ruta.Clientes.Add(new PilotoPanelCliente{Primero=1,Documentos=new List<PilotoPanelDocumento>{new PilotoPanelDocumento{Datos=datos.Documentos[0],Fuente="APK66"}}});
        var xml="<documentos><d id=\"1\"><visito>true</visito><entrega>ENTREGADO</entrega><motivo/><observaciones/></d></documentos>";
        Check(!PilotoPanelReglas.AplicarBorrador(ruta,10,1,datos.Version,xml,true,hoy),"Sin catálogo verificado no suma avance, aunque coincida la versión de una copia");
        Check(!PilotoPanelReglas.AplicarBorrador(ruta,11,1,datos.Version,xml,true,hoy,true),"Otro usuario no suma avance");
        Check(!PilotoPanelReglas.AplicarBorrador(ruta,10,1,"vieja",xml,true,hoy,true),"Versión incompatible no suma avance");
        Check(!PilotoPanelReglas.AplicarBorrador(ruta,10,1,datos.Version,xml.Replace("id=\"1\"","id=\"2\""),true,hoy,true),"Otro documento no suma avance");
        Check(!PilotoPanelReglas.AplicarBorrador(ruta,10,1,datos.Version,"<mal",true,hoy,true),"XML corrupto no rompe el panel");
        Check(!PilotoPanelReglas.AplicarBorrador(ruta,10,1,datos.Version,xml.Replace("true","false"),true,hoy,true),"Entrega sin visita no suma avance");
        ruta.Liquidada=true;Check(!PilotoPanelReglas.AplicarBorrador(ruta,10,1,datos.Version,xml,true,hoy,true),"Liquidada no recupera borradores");ruta.Liquidada=false;
        ruta.Pilotos.Add(p);Check(!PilotoPanelReglas.AplicarBorrador(ruta,10,1,datos.Version,xml,true,hoy,true),"Asignación ambigua no suma avance");ruta.Pilotos.RemoveAt(1);
        Check(PilotoPanelReglas.AplicarBorrador(ruta,10,1,datos.Version,xml,true,hoy,true),"Borrador vigente suma avance");
        Check(ruta.ListaParaCierre && ruta.Porcentaje==100 && ruta.Documentos.First().Fuente.StartsWith("POS"),"Avance POS separado de definitivo");
        f.Avance="listo";f.Resultado="ENTREGADO";Check(PilotoPanelReglas.Coincide(ruta,f),"Filtros de avance y resultado");f.Resultado="INCIDENCIA";Check(!PilotoPanelReglas.Coincide(ruta,f),"Incidencia filtra documentos");
        Check(PilotoPanelReglas.Csv("=1+1")=="\"'=1+1\"","CSV protege fórmulas");Check(PilotoPanelReglas.Csv(" \t@SUM(1)").StartsWith("\"'"),"CSV protege espacios iniciales");Check(PilotoPanelReglas.Csv("a\"b")=="\"a\"\"b\"","CSV codifica comillas");
        Check(PilotoPanelReglas.HoraGuatemala(new DateTime(2026,9,30,1,0,0)).Date==hoy,"UTC al día anterior en Guatemala");
        Check(PilotoPanelReglas.TipoEventoGarita("I")=="Entrada de garita" && PilotoPanelReglas.DescripcionEventoGarita("I",null,null)=="Hora de entrada registrada","evento de entrada no se confunde con diferencia resuelta");
        Check(PilotoPanelReglas.DescripcionEventoGarita("I","Regresó con carga",null)=="Hora de entrada registrada · Regresó con carga","observación de entrada visible en actividad");
        Check(PilotoPanelReglas.TipoEventoGarita("R")=="Diferencia resuelta" && PilotoPanelReglas.TipoEventoGarita("S")=="Salida de garita","tipos de garita anteriores conservados");
        var eventos=PilotoPanelReglas.OrdenarActividad(new[]{new PilotoPanelActividad{Tipo="Cierre POS",FechaUtc=new DateTime(2026,10,29,19,58,42)},new PilotoPanelActividad{Tipo="Entrada de garita",FechaUtc=new DateTime(2026,10,29,21,11,6)},new PilotoPanelActividad{Tipo="Salida de garita",FechaUtc=new DateTime(2026,10,29,19,56,6)}});
        Check(eventos.Select(e=>e.Tipo).SequenceEqual(new[]{"Entrada de garita","Cierre POS","Salida de garita"}),"actividad POS y Garita en orden cronológico descendente");
        p.VinculoActivo=false;p.Revisar();Check(p.Alertas.Count>0 && !p.Coincide(datos),"Vínculo inactivo alertado");
        var versionAdmin=PilotoAdminRutaReglas.Version(datos,false,1);
        datos.Placa="OTRA";
        Check(versionAdmin!=PilotoAdminRutaReglas.Version(datos,false,1),"La edición detecta asignación obsoleta");
        var cambio=new PilotoAdminRutaGuardar{RutaId="RUTA",Version=versionAdmin,Fecha=hoy,Piloto="JULIO",Centro="PC",Placa="OTRA",Estado="E",Motivo="Corrección de vehículo",Ayudante="SIN AYUDANTE",Despacho="DESPACHO",Revisor="REVISOR"};
        PilotoAdminRutaReglas.Validar(cambio);
        cambio.Estado="C";PilotoAdminRutaReglas.Validar(cambio);
        cambio.Estado="E";cambio.Motivo=" ";Rechaza(()=>PilotoAdminRutaReglas.Validar(cambio),400);
        var documento=new PilotoAdminDocumentoGuardar{RutaId="RUTA",RowId=17,Version="version",Tipo="FACTURA",Empresa="GRACO",Documento="10001",Agente="AGENTE",Bultos=2,Cliente="CLIENTE",MotivoCambio="Corrección administrativa"};
        PilotoAdminDocumentoReglas.Validar(documento,false);
        documento.RowId=0;Rechaza(()=>PilotoAdminDocumentoReglas.Validar(documento,false),400);
        documento.RowId=17;
        Rechaza(()=>PilotoAdminDocumentoReglas.Validar(documento,true),400);
        documento.Visito=false;documento.Entrega="NO ENTREGADO";documento.MotivoNoEntrega="TIEMPO RUTA";documento.Observacion="No se visitó por tiempo de ruta";
        PilotoAdminDocumentoReglas.Validar(documento,true);
        var versionDocumento=PilotoAdminDocumentoReglas.Version(documento,"ruta1");
        documento.Bultos=3;Check(versionDocumento!=PilotoAdminDocumentoReglas.Version(documento,"ruta1"),"Cambios del documento invalidan su versión");
        documento.Bultos=2;Check(versionDocumento!=PilotoAdminDocumentoReglas.Version(documento,"ruta2"),"Cambios de ruta invalidan la versión del documento");
        documento.HoraEntrada=new TimeSpan(10,0,0);Rechaza(()=>PilotoAdminDocumentoReglas.Validar(documento,true),400);
        documento.HoraEntrada=null;documento.Entrega="ENTREGADO";Rechaza(()=>PilotoAdminDocumentoReglas.Validar(documento,true),400);
        documento.Visito=true;PilotoAdminDocumentoReglas.Validar(documento,true);
        foreach(var nombre in new[]{"GuardarDocumento","EliminarDocumento"}) Check(typeof(PilotoController).GetMethods().Any(x=>x.Name==nombre && x.GetCustomAttributes(typeof(HttpPostAttribute),false).Length==1 && x.GetCustomAttributes(typeof(ValidateAntiForgeryTokenAttribute),false).Length==1),"CRUD documental protegido: "+nombre);
        var acciones=typeof(PilotoController).GetMethods().Where(x=>x.Name=="EditarRuta").ToArray();
        Check(acciones.Length==2 && acciones.Any(x=>x.GetCustomAttributes(typeof(HttpGetAttribute),false).Length==1) &&
              acciones.Any(x=>x.GetCustomAttributes(typeof(HttpPostAttribute),false).Length==1 && x.GetCustomAttributes(typeof(ValidateAntiForgeryTokenAttribute),false).Length==1),
              "La edición administrativa usa GET y POST protegido con antifalsificación");
        Console.WriteLine("OK Panel: "+n+" comprobaciones; sin SQL.");return 0;
    }
    public static int Sql()
    {
        var tipo=typeof(PilotoPanelDA);var da=(PilotoPanelDA)System.Runtime.Serialization.FormatterServices.GetUninitializedObject(tipo);
        tipo.GetField("apk",BindingFlags.Instance|BindingFlags.NonPublic).SetValue(da,"[TEST_RUTAS]");
        foreach(var nombre in new[]{"SqlCrearRutas","SqlRutas","SqlDocumentos","SqlPilotos","SqlAsignaciones"}) Console.WriteLine(tipo.GetProperty(nombre,BindingFlags.Instance|BindingFlags.NonPublic).GetValue(da,null));
        Console.WriteLine(PilotoPanelDA.SqlInstalacion);
        Console.WriteLine(tipo.GetProperty("SqlArtefactos",BindingFlags.Instance|BindingFlags.NonPublic).GetValue(da,null));
        Console.WriteLine(tipo.GetProperty("SqlActividad",BindingFlags.Instance|BindingFlags.NonPublic).GetValue(da,null));
        tipo.GetField("eventosClientes",BindingFlags.Instance|BindingFlags.NonPublic).SetValue(da,true);
        Console.WriteLine(tipo.GetProperty("SqlArtefactos",BindingFlags.Instance|BindingFlags.NonPublic).GetValue(da,null));
        Console.WriteLine(tipo.GetProperty("SqlActividad",BindingFlags.Instance|BindingFlags.NonPublic).GetValue(da,null));
        tipo.GetField("eventosRutas",BindingFlags.Instance|BindingFlags.NonPublic).SetValue(da,true);
        Console.WriteLine(tipo.GetProperty("SqlActividad",BindingFlags.Instance|BindingFlags.NonPublic).GetValue(da,null));return 0;
    }
}
