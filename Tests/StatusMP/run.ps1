# Pruebas de Status MP: controlador, permiso, vista, consultas y cálculo. No se conecta a ninguna base.
$ErrorActionPreference = 'Stop'
$project = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$csc = 'C:\Windows\Microsoft.NET\Framework\v4.0.30319\csc.exe'
if (-not (Test-Path -LiteralPath $csc)) { throw 'Se requiere .NET Framework 4.x.' }
$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) { throw 'Se requiere Node.js.' }

# Los paquetes pueden estar en la solución o en la caché de NuGet del usuario.
function Find-PackageDll([string]$id, [string]$version, [string]$dll) {
    $candidatos = @(
        (Join-Path $project "packages\$id.$version\lib\net45\$dll"),
        (Join-Path $env:USERPROFILE ".nuget\packages\$($id.ToLowerInvariant())\$version\lib\net45\$dll"))
    foreach ($ruta in $candidatos) { if (Test-Path -LiteralPath $ruta) { return $ruta } }
    throw "Falta el paquete NuGet $id $version."
}
$dlls = @(
    (Find-PackageDll 'Microsoft.AspNet.Mvc' '5.2.9' 'System.Web.Mvc.dll'),
    (Find-PackageDll 'Microsoft.AspNet.Razor' '3.2.9' 'System.Web.Razor.dll'),
    (Find-PackageDll 'Microsoft.AspNet.WebPages' '3.2.9' 'System.Web.WebPages.dll'),
    (Find-PackageDll 'Microsoft.AspNet.WebPages' '3.2.9' 'System.Web.WebPages.Razor.dll'))

$testDir = Join-Path $env:TEMP ('StatusMPTests-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $testDir | Out-Null
try {
    $exe = Join-Path $testDir 'StatusMPTests.exe'
    $referencias = @('System.Core.dll', 'System.Data.dll', 'System.Configuration.dll', 'System.Web.dll', 'System.Web.Extensions.dll') + $dlls |
        ForEach-Object { "/r:$_" }
    & $csc /nologo /target:exe "/out:$exe" $referencias `
        (Join-Path $project 'DiamDev.Give.UI\Controllers\StatusMPController.cs') `
        (Join-Path $project 'DiamDev.Give.UI\App_Start\PermisoAttribute.cs') `
        (Join-Path $project 'DiamDev.Give.UI\App_Start\StatusMPPermisoAttribute.cs') `
        (Join-Path $PSScriptRoot 'StatusMPTests.cs')
    if ($LASTEXITCODE -ne 0) { throw 'No compiló.' }
    $dlls | ForEach-Object { Copy-Item -LiteralPath $_ -Destination $testDir }
    & $exe $project $testDir
    if ($LASTEXITCODE -ne 0) { throw 'Fallaron las pruebas del controlador.' }
    & $node.Source (Join-Path $PSScriptRoot 'StatusMPContractTests.js')
    if ($LASTEXITCODE -ne 0) { throw 'Falló el contrato.' }
    & $node.Source (Join-Path $PSScriptRoot 'StatusMPCalculoTests.js') (Join-Path $testDir 'completo.json') (Join-Path $testDir 'cadena.json') (Join-Path $testDir 'stock.json')
    if ($LASTEXITCODE -ne 0) { throw 'Falló el cálculo.' }
}
finally { Remove-Item -LiteralPath $testDir -Recurse -Force -ErrorAction SilentlyContinue }
