# Compila el controlador real con sustitutos de seguridad y consultas, y corre todas las pruebas del módulo.
$ErrorActionPreference = 'Stop'
$project = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$csc = 'C:\Windows\Microsoft.NET\Framework\v4.0.30319\csc.exe'
if (-not (Test-Path -LiteralPath $csc)) { throw 'Se requiere .NET Framework 4.x.' }

# Usa los paquetes restaurados del proyecto o, si no están, la caché de NuGet del usuario.
function Find-Libreria([string]$paquete, [string]$archivo) {
    $rutas = @(
        (Join-Path $project "packages\$paquete.$($args[0])\lib\net45\$archivo"),
        (Join-Path $env:USERPROFILE ".nuget\packages\$($paquete.ToLower())\$($args[0])\lib\net45\$archivo"))
    foreach ($ruta in $rutas) { if (Test-Path -LiteralPath $ruta) { return $ruta } }
    throw "Restaure el paquete NuGet $paquete $($args[0])."
}
$librerias = @(
    (Find-Libreria 'Microsoft.AspNet.Mvc' 'System.Web.Mvc.dll' '5.2.9'),
    (Find-Libreria 'Microsoft.AspNet.Razor' 'System.Web.Razor.dll' '3.2.9'),
    (Find-Libreria 'Microsoft.AspNet.WebPages' 'System.Web.WebPages.dll' '3.2.9'),
    (Find-Libreria 'Microsoft.AspNet.WebPages' 'System.Web.WebPages.Razor.dll' '3.2.9'))

$testDir = Join-Path $env:TEMP ('RutasFacturacionTests-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $testDir | Out-Null
try {
    $exe = Join-Path $testDir 'RutasFacturacionTests.exe'
    $referencias = $librerias | ForEach-Object { "/r:$_" }
    & $csc /nologo /warnaserror /codepage:65001 /target:exe "/out:$exe" /r:System.Core.dll /r:System.Data.dll /r:System.Configuration.dll /r:System.Web.dll /r:System.Web.Extensions.dll $referencias `
        (Join-Path $project 'DiamDev.Give.UI\Controllers\RutasFacturacionController.cs') `
        (Join-Path $project 'DiamDev.Give.UI\App_Start\PermisoAttribute.cs') `
        (Join-Path $PSScriptRoot 'RutasFacturacionTests.cs')
    if ($LASTEXITCODE -ne 0) { throw 'No compiló el controlador o sus pruebas.' }
    $librerias | ForEach-Object { Copy-Item -LiteralPath $_ -Destination $testDir }
    & $exe $project
    if ($LASTEXITCODE -ne 0) { throw 'Las pruebas del controlador fallaron.' }
}
finally { Remove-Item -LiteralPath $testDir -Recurse -Force }

foreach ($prueba in 'RutasFacturacionContractTests.js', 'RutasFacturacionDashboardTests.js') {
    & node (Join-Path $PSScriptRoot $prueba)
    if ($LASTEXITCODE -ne 0) { throw "Falló $prueba." }
}
