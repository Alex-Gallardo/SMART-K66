$ErrorActionPreference = 'Stop'
$project = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$packages = Join-Path $project 'packages'
if (-not (Test-Path -LiteralPath $packages)) {
    $packages = Join-Path (Split-Path $project -Parent) 'SMART-K66\packages'
}
if (-not (Test-Path -LiteralPath $packages)) { throw 'Restaure los paquetes NuGet antes de ejecutar las pruebas.' }
$csc = 'C:\Windows\Microsoft.NET\Framework\v4.0.30319\csc.exe'
if (-not (Test-Path -LiteralPath $csc)) { throw 'Se requiere .NET Framework 4.x.' }
$mvc = Join-Path $packages 'Microsoft.AspNet.Mvc.5.2.9\lib\net45\System.Web.Mvc.dll'
$epplus = Join-Path $packages 'EPPlus.4.5.2.1\lib\net40\EPPlus.dll'
$razor = Join-Path $packages 'Microsoft.AspNet.Razor.3.2.9\lib\net45\System.Web.Razor.dll'
$webpages = Join-Path $packages 'Microsoft.AspNet.WebPages.3.2.9\lib\net45\System.Web.WebPages.dll'
$webpagesRazor = Join-Path $packages 'Microsoft.AspNet.WebPages.3.2.9\lib\net45\System.Web.WebPages.Razor.dll'
$testDir = Join-Path $env:TEMP ('GerenciaComercialTests-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $testDir | Out-Null
$hanaStub = Join-Path $testDir 'HanaStub.cs'
$uiStub = Join-Path $testDir 'UiStub.cs'
@'
namespace DiamDev.Give.DAL {
    public static class HanaHelper {
        public static readonly System.Collections.Generic.List<string> Consultas = new System.Collections.Generic.List<string>();
        public static readonly System.Collections.Generic.List<System.Data.Odbc.OdbcParameter[]> Parametros = new System.Collections.Generic.List<System.Data.Odbc.OdbcParameter[]>();
        public static readonly System.Collections.Generic.Queue<System.Data.DataTable> Resultados = new System.Collections.Generic.Queue<System.Data.DataTable>();
        public static System.Data.DataTable EjecutarConsulta(string sql, System.Data.Odbc.OdbcParameter[] parametros = null) {
            Consultas.Add(sql);
            Parametros.Add(parametros);
            if (Resultados.Count > 0) return Resultados.Dequeue();
            var table = new System.Data.DataTable();
            table.Columns.Add("Dato", typeof(int));
            table.Columns.Add("TotalFilas", typeof(int));
            table.Rows.Add(1, 1);
            return table;
        }
    }
}
'@ | Set-Content -LiteralPath $hanaStub -Encoding UTF8
@'
namespace DiamDev.Give.UI.App_Start {
    public static class CustomHelper { public static void setTitle(string a, string b) {} public static long UsuarioId = 1; public static long getUserId() { return UsuarioId; } }
}
namespace DiamDev.Give.BLL {
    public class UsuarioEmpresaBL {
        public static readonly System.Collections.Generic.Dictionary<long,System.Collections.Generic.List<DiamDev.Give.DAL.GerenciaComercialDA.VinculoUsuario>> Asignaciones =
            new System.Collections.Generic.Dictionary<long,System.Collections.Generic.List<DiamDev.Give.DAL.GerenciaComercialDA.VinculoUsuario>> {
                {1,new System.Collections.Generic.List<DiamDev.Give.DAL.GerenciaComercialDA.VinculoUsuario> {
                    new DiamDev.Give.DAL.GerenciaComercialDA.VinculoUsuario {EmpresaId=20210705001L,Codigo="2-Agente BOLIK"},
                    new DiamDev.Give.DAL.GerenciaComercialDA.VinculoUsuario {EmpresaId=20210705003L,Codigo="1-Agente FAES"},
                    new DiamDev.Give.DAL.GerenciaComercialDA.VinculoUsuario {EmpresaId=20210705003L,Codigo="2-Gerencia"},
                    new DiamDev.Give.DAL.GerenciaComercialDA.VinculoUsuario {EmpresaId=20210705004L,Codigo="2-Agente GRACO"}
                }}
            };
        public System.Collections.Generic.List<DiamDev.Give.DAL.GerenciaComercialDA.VinculoUsuario> ObtenerPorUsuarioId(long usuarioId) {
            return Asignaciones.ContainsKey(usuarioId) ? Asignaciones[usuarioId] : new System.Collections.Generic.List<DiamDev.Give.DAL.GerenciaComercialDA.VinculoUsuario>();
        }
    }
    public class RolBL {
        public static bool Permitido;
        public static bool VerTodo;
        public static string UltimoPermiso;
        public bool AutorizacionPermisoPorUsuario(string usuario, string permiso) {
            UltimoPermiso = permiso;
            return permiso == "Control.GerenciaComercial.VerTodo" ? VerTodo : Permitido;
        }
    }
}
'@ | Set-Content -LiteralPath $uiStub -Encoding UTF8
$dal = Join-Path $testDir 'GerenciaComercialDA.dll'
$ui = Join-Path $testDir 'GerenciaComercialUI.dll'
$exe = Join-Path $testDir 'GerenciaComercialTests.exe'
@'
<configuration><appSettings>
<add key="HanaSchema.BOLIK" value="SBOBOLIK" />
<add key="HanaSchema.FAES" value="SBOESCOCESA" />
<add key="HanaSchema.GRACO" value="SBO_GRACO" />
</appSettings></configuration>
'@ | Set-Content -LiteralPath ($exe + '.config') -Encoding UTF8
& $csc /nologo /target:library "/out:$dal" /r:System.Core.dll /r:System.Data.dll /r:System.Configuration.dll (Join-Path $project 'DiamDev.Give.DAL\GerenciaComercialDA.cs') (Join-Path $project 'DiamDev.Give.DAL\GerenciaComercialAlcanceDA.cs') (Join-Path $project 'DiamDev.Give.DAL\GerenciaComercialAnalisisDA.cs') (Join-Path $project 'DiamDev.Give.DAL\GerenciaComercialAvancesDA.cs') (Join-Path $project 'DiamDev.Give.DAL\GerenciaComercialAnalyticsDA.cs') $hanaStub
if ($LASTEXITCODE -ne 0) { throw 'No compiló la capa de datos.' }
& $csc /nologo /target:library "/out:$ui" /r:System.Core.dll /r:System.Data.dll /r:System.Drawing.dll /r:System.Web.dll "/r:$dal" "/r:$mvc" "/r:$epplus" (Join-Path $project 'DiamDev.Give.UI\Controllers\GerenciaComercialController.cs') (Join-Path $project 'DiamDev.Give.UI\Controllers\GerenciaComercialAnalyticsController.cs') (Join-Path $project 'DiamDev.Give.UI\Controllers\GerenciaComercialAvancesPdf.cs') (Join-Path $project 'DiamDev.Give.UI\App_Start\PermisoAttribute.cs') $uiStub
if ($LASTEXITCODE -ne 0) { throw 'No compiló el controlador.' }
& $csc /nologo /target:exe "/out:$exe" /r:System.Core.dll /r:System.Data.dll /r:System.Web.dll /r:System.Web.Extensions.dll "/r:$dal" "/r:$ui" "/r:$mvc" "/r:$epplus" (Join-Path $PSScriptRoot 'GerenciaComercialTests.cs')
if ($LASTEXITCODE -ne 0) { throw 'No compilaron las pruebas.' }
Copy-Item -LiteralPath $mvc -Destination $testDir
Copy-Item -LiteralPath $epplus -Destination $testDir
$previousFixtures = $env:GC_ANALYTICS_SQL_FIXTURES
$sqlFixtures = Join-Path $testDir 'analytics-sql.json'
$env:GC_ANALYTICS_SQL_FIXTURES = $sqlFixtures
try { & $exe } finally { $env:GC_ANALYTICS_SQL_FIXTURES = $previousFixtures }
if ($LASTEXITCODE -ne 0) { throw 'Las pruebas fallaron.' }
$razorExe = Join-Path $testDir 'RazorSyntaxCheck.exe'
& $csc /nologo /target:exe "/out:$razorExe" /r:System.Core.dll /r:System.Web.dll "/r:$mvc" "/r:$razor" "/r:$webpages" "/r:$webpagesRazor" (Join-Path $PSScriptRoot 'RazorSyntaxCheck.cs')
if ($LASTEXITCODE -ne 0) { throw 'No compiló el verificador Razor.' }
Copy-Item -LiteralPath $razor -Destination $testDir
Copy-Item -LiteralPath $webpages -Destination $testDir
Copy-Item -LiteralPath $webpagesRazor -Destination $testDir
& $razorExe $project
if ($LASTEXITCODE -ne 0) { throw 'Razor contiene errores.' }
$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) { throw 'Se requiere Node.js para las pruebas de interfaz.' }
& $node.Source (Join-Path $PSScriptRoot 'analytics-sql.test.js') $sqlFixtures
if ($LASTEXITCODE -ne 0) { throw 'Las pruebas de agregación SQL fallaron.' }
& $node.Source (Join-Path $PSScriptRoot 'analytics-parity.test.js') $sqlFixtures
if ($LASTEXITCODE -ne 0) { throw 'Analytics no coincide con el SQL original.' }
& $node.Source (Join-Path $PSScriptRoot 'gerencia-comercial-ui.test.js')
if ($LASTEXITCODE -ne 0) { throw 'Las pruebas de interfaz fallaron.' }
& $node.Source --check (Join-Path $project 'DiamDev.Give.UI\Scripts\App\gerencia-comercial-analisis.js')
if ($LASTEXITCODE -ne 0) { throw 'JavaScript de análisis contiene errores.' }
& $node.Source (Join-Path $PSScriptRoot 'gerencia-comercial-analisis-ui.test.js')
if ($LASTEXITCODE -ne 0) { throw 'Las pruebas de análisis comercial fallaron.' }
& $node.Source --check (Join-Path $project 'DiamDev.Give.UI\Scripts\App\gerencia-comercial-avances.js')
if ($LASTEXITCODE -ne 0) { throw 'JavaScript de avances contiene errores.' }
& $node.Source (Join-Path $PSScriptRoot 'gerencia-comercial-avances-ui.test.js')
if ($LASTEXITCODE -ne 0) { throw 'Las pruebas de avances fallaron.' }
& $node.Source --check (Join-Path $project 'DiamDev.Give.UI\Scripts\App\gerencia-comercial-espera.js')
if ($LASTEXITCODE -ne 0) { throw 'JavaScript de la ventana de carga contiene errores.' }
& $node.Source --check (Join-Path $project 'DiamDev.Give.UI\Scripts\App\gerencia-comercial-analytics.js')
if ($LASTEXITCODE -ne 0) { throw 'JavaScript de Analytics contiene errores.' }
