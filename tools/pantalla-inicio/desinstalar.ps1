<#
.SYNOPSIS
    Saca el inicio automático de la Pantalla de The Burger House.

.DESCRIPTION
    Borra los accesos "Pantalla Burger House" (Inicio automático y Escritorio).
    Con -BorrarSesion borra también %LOCALAPPDATA%\BurgerHousePantalla (lanzador y perfil de Chrome con la sesión
    del usuario cocina). Cerrá esa ventana de Chrome antes. Se puede correr varias veces.

.EXAMPLE
    powershell -NoProfile -ExecutionPolicy Bypass -File .\desinstalar.ps1
    powershell -NoProfile -ExecutionPolicy Bypass -File .\desinstalar.ps1 -BorrarSesion
#>
[CmdletBinding()]
param([switch]$BorrarSesion)

$ErrorActionPreference = 'Stop'

try {
    $accesos = @(
        (Join-Path ([Environment]::GetFolderPath('Startup')) 'Pantalla Burger House.lnk'),
        (Join-Path ([Environment]::GetFolderPath('Desktop')) 'Pantalla Burger House.lnk')
    )
    foreach ($lnk in $accesos) {
        if (Test-Path -LiteralPath $lnk) { Remove-Item -LiteralPath $lnk -Force; Write-Host "Borrado: $lnk" }
    }
    if ($BorrarSesion) {
        $dir = Join-Path $env:LOCALAPPDATA 'BurgerHousePantalla'
        if (Test-Path -LiteralPath $dir) { Remove-Item -LiteralPath $dir -Recurse -Force; Write-Host "Borrado: $dir" }
    }
    Write-Host ''
    Write-Host 'Listo: la Pantalla ya no se abre sola al iniciar Windows.' -ForegroundColor Green
    exit 0
}
catch {
    Write-Host ''
    Write-Host ("  [ERROR] " + $_.Exception.Message + ' (¿Chrome de la Pantalla sigue abierto? Cerralo y repetí.)') -ForegroundColor Red
    exit 1
}
