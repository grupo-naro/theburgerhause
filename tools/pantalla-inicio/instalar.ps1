<#
.SYNOPSIS
    Hace que la Pantalla de The Burger House se abra sola en Chrome, a pantalla completa, al iniciar Windows.

.DESCRIPTION
    - Copia abrir-pantalla.ps1 a %LOCALAPPDATA%\BurgerHousePantalla.
    - Crea "Pantalla Burger House" en el Inicio automático del usuario actual y en el Escritorio (para reabrirla).
    - Abre la Pantalla ahora, para iniciar sesión UNA vez con el usuario cocina (la sesión queda guardada).
    No necesita Administrador. Se puede correr varias veces (pisa lo anterior).

.EXAMPLE
    powershell -NoProfile -ExecutionPolicy Bypass -File .\instalar.ps1
    powershell -NoProfile -ExecutionPolicy Bypass -File .\instalar.ps1 -Url https://otro-dominio/pantalla
#>
[CmdletBinding()]
param(
    [string]$Url = 'https://theburgerhouse828.com.ar/pantalla',
    [switch]$SinAbrir
)

$ErrorActionPreference = 'Stop'

try {
    if ($Url -notmatch '^https?://') { throw "La dirección '$Url' tiene que empezar con https://" }

    $origen = Join-Path $PSScriptRoot 'abrir-pantalla.ps1'
    if (-not (Test-Path -LiteralPath $origen)) { throw "Falta abrir-pantalla.ps1 al lado de este script." }

    $dir = Join-Path $env:LOCALAPPDATA 'BurgerHousePantalla'
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
    $lanzador = Join-Path $dir 'abrir-pantalla.ps1'
    Copy-Item -LiteralPath $origen -Destination $lanzador -Force

    $chromeOk = @(
        (Join-Path $env:ProgramFiles 'Google\Chrome\Application\chrome.exe'),
        (Join-Path ${env:ProgramFiles(x86)} 'Google\Chrome\Application\chrome.exe'),
        (Join-Path $env:LOCALAPPDATA 'Google\Chrome\Application\chrome.exe')
    ) | Where-Object { $_ -and (Test-Path -LiteralPath $_) }
    if (-not $chromeOk) { Write-Host 'Aviso: no encontré Google Chrome. El acceso queda creado, pero hay que instalar Chrome.' -ForegroundColor Yellow }

    $powershell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    $argumentos = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$lanzador`" -Url `"$Url`""
    $shell = New-Object -ComObject WScript.Shell
    $destinos = @(
        (Join-Path ([Environment]::GetFolderPath('Startup')) 'Pantalla Burger House.lnk'),
        (Join-Path ([Environment]::GetFolderPath('Desktop')) 'Pantalla Burger House.lnk')
    )
    foreach ($lnk in $destinos) {
        $acceso = $shell.CreateShortcut($lnk)
        $acceso.TargetPath = $powershell
        $acceso.Arguments = $argumentos
        $acceso.WorkingDirectory = $dir
        $acceso.WindowStyle = 7 # minimizada: no se ve la consola
        $acceso.Description = 'Abre la Pantalla de The Burger House a pantalla completa'
        $acceso.Save()
    }

    Write-Host ''
    Write-Host 'Listo: la Pantalla se va a abrir sola cada vez que inicie Windows con este usuario.' -ForegroundColor Green
    Write-Host "  Dirección: $Url"
    Write-Host '  También quedó un acceso "Pantalla Burger House" en el Escritorio para reabrirla.'
    Write-Host '  Para salir de pantalla completa: F11.'

    if (-not $SinAbrir) {
        Write-Host ''
        Write-Host 'Abriendo la Pantalla ahora: iniciá sesión UNA vez con el usuario cocina.' -ForegroundColor Cyan
        Start-Process -FilePath $powershell -ArgumentList $argumentos -WindowStyle Hidden
    }
    exit 0
}
catch {
    Write-Host ''
    Write-Host ("  [ERROR] " + $_.Exception.Message) -ForegroundColor Red
    exit 1
}
