using System;
using System.Collections.Generic;
using System.Data;
using System.Data.Odbc;
using System.Data.SqlClient;
using System.Globalization;
using System.Linq;
using System.Security.Cryptography;
using System.Text;

namespace DiamDev.Give.DAL
{
    public sealed partial class GerenciaComercialDA
    {
        public sealed class VinculoUsuario
        {
            public long EmpresaId { get; set; }
            public string Codigo { get; set; }
        }
        public sealed class AgenteVinculado
        {
            public string Empresa { get; internal set; }
            public int CodigoSap { get; internal set; }
            public string Operador { get; internal set; }
            public string Nombre { get; internal set; }
            public string Clave { get { return Empresa + "|" + CodigoSap.ToString(CultureInfo.InvariantCulture); } }
        }
        private readonly List<AgenteVinculado> _alcance;
        private Dictionary<string,string> _nombresSql;
        public int AsignacionesInvalidas { get; private set; }
        public IList<AgenteVinculado> AgentesAutorizados { get { return _alcance.AsReadOnly(); } }
        public string HuellaAlcance
        {
            get {
                using (var hash = SHA256.Create())
                    return BitConverter.ToString(hash.ComputeHash(Encoding.UTF8.GetBytes(string.Join("\n", _alcance.Select(a => a.Clave + ":" + a.Operador))))).Replace("-", "");
            }
        }
        // Un DA sin asignaciones nunca concede acceso general.
        public GerenciaComercialDA() : this(new VinculoUsuario[0]) { }
        // alcanceTotal proviene del permiso Control.GerenciaComercial.VerTodo y solo amplía las consultas de Analytics.
        public GerenciaComercialDA(IEnumerable<VinculoUsuario> asignaciones, bool alcanceTotal = false)
        {
            AlcanceTotal = alcanceTotal;
            _alcance = new List<AgenteVinculado>();
            foreach (var v in asignaciones ?? Enumerable.Empty<VinculoUsuario>()) {
                if (v == null) { AsignacionesInvalidas++; continue; }
                string empresa = EmpresaIds.Where(e => e.Value == v.EmpresaId).Select(e => e.Key).FirstOrDefault();
                string codigo = (v.Codigo ?? "").Trim();
                int separador = codigo.IndexOf('-'), sap;
                string prefijo = separador < 0 ? codigo : codigo.Substring(0, separador).Trim();
                if (empresa == null || !int.TryParse(prefijo, NumberStyles.None, CultureInfo.InvariantCulture, out sap) || sap < 0) { AsignacionesInvalidas++; continue; }
                if (_alcance.Any(a => a.Empresa == empresa && a.CodigoSap == sap)) continue;
                _alcance.Add(new AgenteVinculado { Empresa = empresa, CodigoSap = sap, Operador = codigo,
                    Nombre = separador < 0 ? "Agente " + sap : codigo.Substring(separador + 1).Trim() });
            }
            _alcance.Sort((a,b) => string.CompareOrdinal(a.Clave,b.Clave));
        }
        // Algunos módulos admiten Codigo sin prefijo numérico. Se resuelve únicamente si SAP tiene un nombre exacto y único.
        public static IList<VinculoUsuario> ResolverAsignaciones(IEnumerable<VinculoUsuario> asignaciones)
        {
            var resultado = (asignaciones ?? Enumerable.Empty<VinculoUsuario>()).Where(v=>v!=null).ToList();
            foreach (var empresa in EmpresaIds) {
                var pendientes = resultado.Where(v=>v.EmpresaId==empresa.Value && !string.IsNullOrWhiteSpace(v.Codigo)).Where(v=>{
                    string texto=v.Codigo.Trim();int guion=texto.IndexOf('-'), numero;
                    string prefijo=guion<0?texto:texto.Substring(0,guion).Trim();
                    return !int.TryParse(prefijo,NumberStyles.None,CultureInfo.InvariantCulture,out numero);
                }).ToList();
                if(pendientes.Count==0)continue;
                var nombres=pendientes.Select(v=>v.Codigo.Trim().ToUpperInvariant()).Distinct().ToArray();
                var ps=nombres.Select(n=>new OdbcParameter("nombreAsignado",OdbcType.NVarChar){Value=n}).ToArray();
                string sql="SELECT \"SlpCode\" AS \"Codigo\", \"SlpName\" AS \"Nombre\" FROM "+Schema(empresa.Key)+".\"OSLP\" WHERE UPPER(TRIM(\"SlpName\")) IN ("+string.Join(",",nombres.Select(n=>"?"))+")";
                var filas=HanaHelper.EjecutarConsulta(sql,ps).Rows.Cast<DataRow>().ToList();
                foreach(var pendiente in pendientes){
                    var coincidencias=filas.Where(r=>string.Equals(Convert.ToString(r["Nombre"]).Trim(),pendiente.Codigo.Trim(),StringComparison.OrdinalIgnoreCase)).ToList();
                    if(coincidencias.Count!=1)continue;
                    int codigo;
                    if(!int.TryParse(Convert.ToString(coincidencias[0]["Codigo"]),NumberStyles.None,CultureInfo.InvariantCulture,out codigo))continue;
                    int indice=resultado.IndexOf(pendiente);
                    resultado[indice]=new VinculoUsuario{EmpresaId=pendiente.EmpresaId,Codigo=codigo.ToString(CultureInfo.InvariantCulture)+"-"+Convert.ToString(coincidencias[0]["Nombre"])};
                }
            }
            return resultado;
        }
        private void ExigirAlcance()
        {
            if (_alcance.Count == 0) throw new UnauthorizedAccessException("No tiene agentes válidos asignados en Usuario_Empresa. Solicite la revisión de sus vínculos.");
        }
        public void ValidarEmpresa(string empresa)
        {
            ExigirAlcance();
            if (!string.IsNullOrEmpty(empresa) && !_alcance.Any(a => a.Empresa == empresa))
                throw new UnauthorizedAccessException("La empresa no está asignada a su usuario.");
        }
        public void ValidarAgente(string empresa, string agente, bool claveCompuesta = false)
        {
            ValidarEmpresa(empresa);
            if (string.IsNullOrWhiteSpace(agente)) return;
            if (!_alcance.Any(a => (string.IsNullOrEmpty(empresa) || a.Empresa == empresa) &&
                (claveCompuesta ? a.Clave == agente : a.CodigoSap.ToString(CultureInfo.InvariantCulture) == agente)))
                throw new UnauthorizedAccessException("El agente no está asignado a su usuario para esta empresa.");
        }
        private string PermisoSap(string empresa, string columna)
        {
            return "EXISTS (SELECT 1 FROM GC_Alcance GC WHERE GC.\"Empresa\"='" + empresa + "' AND GC.\"Agente\"=" + columna + ")";
        }
        private string ProductoPermitido(string empresa, string columna)
        {
            string schema = Schema(empresa);
            return "EXISTS (SELECT 1 FROM " + schema + ".\"OINV\" GH JOIN " + schema + ".\"INV1\" GL ON GL.\"DocEntry\"=GH.\"DocEntry\" WHERE GH.\"CANCELED\"='N' AND GL.\"ItemCode\"=" + columna + " AND " + PermisoSap(empresa,"GH.\"SlpCode\"") + ")";
        }
        private DataTable ConsultaHana(string sql, OdbcParameter[] parametros = null)
        {
            ExigirAlcance();
            var ps = new List<OdbcParameter>();
            var filas = new List<string>();
            foreach (var a in _alcance) {
                filas.Add("SELECT CAST(? AS NVARCHAR(10)) AS \"Empresa\", CAST(? AS INTEGER) AS \"Agente\" FROM DUMMY");
                ps.Add(new OdbcParameter("gcEmpresa",OdbcType.NVarChar) { Value = a.Empresa });
                ps.Add(new OdbcParameter("gcAgente",OdbcType.Int) { Value = a.CodigoSap });
            }
            if (parametros != null) ps.AddRange(parametros);
            // La coma solo separa GC_Alcance de otros bloques WITH; ante un SELECT directo deja la consulta inválida.
            string prefijo = "WITH GC_Alcance AS (" + string.Join(" UNION ALL ",filas) + ")";
            return HanaHelper.EjecutarConsulta(prefijo + (sql.StartsWith("WITH ",StringComparison.Ordinal) ? ", " + sql.Substring(5) : " " + sql),ps.ToArray());
        }
        // En POS el vendedor es texto. Solo se aceptan nombres SAP inequívocos o el código completo asignado.
        private Dictionary<string,string> NombresSql()
        {
            if (_nombresSql != null) return _nombresSql;
            string sql = string.Join(" UNION ALL ",SeleccionarEmpresas("").Select(e => {
                string s = Schema(e);
                return "SELECT '" + e + "' AS \"Empresa\", S.\"SlpCode\" AS \"Codigo\", S.\"SlpName\" AS \"Nombre\" FROM " + s + ".\"OSLP\" S WHERE COALESCE(TRIM(S.\"SlpName\"),'')<>'' AND " + PermisoSap(e,"S.\"SlpCode\"") +
                    " AND NOT EXISTS (SELECT 1 FROM " + s + ".\"OSLP\" OT WHERE UPPER(TRIM(OT.\"SlpName\"))=UPPER(TRIM(S.\"SlpName\")) AND OT.\"SlpCode\"<>S.\"SlpCode\")";
            }));
            var nombres = ConsultaHana(sql);
            _nombresSql = nombres.Rows.Cast<DataRow>().ToDictionary(r => Convert.ToString(r["Empresa"]) + "|" + Convert.ToString(r["Codigo"]),r => Convert.ToString(r["Nombre"]));
            return _nombresSql;
        }
        private string PermisoSql(string empresaCol, string vendedorCol, bool nombreSolo = false)
        {
            ExigirAlcance();
            return "(" + string.Join(" OR ",_alcance.Select((a,i) => "(" + empresaCol + "=@gcEmpresa" + i +
                " AND (" + vendedorCol + " COLLATE Latin1_General_BIN2=@gcNombre" + i + (nombreSolo ? "" : " OR " + vendedorCol + " COLLATE Latin1_General_BIN2=@gcOperador" + i) + "))")) + ")";
        }
        private void ParametrosAlcanceSql(SqlCommand cmd)
        {
            var nombres = NombresSql();
            for (int i=0;i<_alcance.Count;i++) {
                var a = _alcance[i]; string nombre;
                cmd.Parameters.Add("@gcEmpresa"+i,SqlDbType.BigInt).Value=EmpresaIds[a.Empresa];
                cmd.Parameters.Add("@gcOperador"+i,SqlDbType.NVarChar,128).Value=a.Operador;
                cmd.Parameters.Add("@gcNombre"+i,SqlDbType.NVarChar,300).Value=nombres.TryGetValue(a.Clave,out nombre) ? (object)nombre : DBNull.Value;
            }
        }
    }
}
