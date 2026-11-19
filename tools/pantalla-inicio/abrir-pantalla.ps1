<#
.SYNOPSIS
    Abre la Pantalla de The Burger House en Chrome a pantalla completa (se sale con F11).

.DESCRIPTION
    Lo ejecuta el acceso directo del Inicio automático de Windows (lo crea instalar.ps1).
    1. Espera a que el servidor responda (hasta -EsperaMax segundos), para no mostrar "Sin conexión" si la red tarda.
    2. Marca el perfil como cerrado bien, así Chrome no muestra "¿Restaurar páginas?" después de un corte de luz.
    3. Abre Chrome con un perfil propio (la sesión del usuario cocina queda guardada ahí) en pantalla completa.

.EXAMPLE
    .\abrir-pantalla.ps1
    .\abrir-pantalla.ps1 -Url https://theburgerhouse828.com.ar/pantalla
#>
[CmdletBinding()]
param(
    [string]$Url = 'https://theburgerhouse828.com.ar/pantalla',
    [int]$EsperaMax = 120,
    [string]$Perfil = (Join-Path $env:LOCALAPPDATA 'BurgerHousePantalla\chrome-perfil')
)

$ErrorActionPreference = 'Stop'

function Find-Chrome {
    $candidatos = @(
        (Join-Path $env:ProgramFiles 'Google\Chrome\Application\chrome.exe'),
        (Join-Path ${env:ProgramFiles(x86)} 'Google\Chrome\Application\chrome.exe'),
        (Join-Path $env:LOCALAPPDATA 'Google\Chrome\Application\chrome.exe')
    )
    foreach ($c in $candidatos) { if ($c -and (Test-Path -LiteralPath $c)) { return $c } }
    $reg = Get-ItemProperty -Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe' -ErrorAction SilentlyContinue
    if ($reg -and $reg.'(default)' -and (Test-Path -LiteralPath $reg.'(default)')) { return $reg.'(default)' }
    return $null
}

# Cualquier respuesta HTTP (aunque sea un error o una redirección) significa que el servidor está arriba.
function Test-Servidor([string]$destino) {
    try {
        Invoke-WebRequest -Uri $destino -UseBasicParsing -TimeoutSec 5 -ErrorAction Stop | Out-Null
        return $true
    } catch {
        return ($null -ne $_.Exception.Response)
    }
}

# Después de un apagado brusco Chrome ofrece "Restaurar páginas": se marca la última salida como normal.
function Reset-SalidaChrome([string]$dirPerfil) {
    $prefs = Join-Path $dirPerfil 'Default\Preferences'
    if (-not (Test-Path -LiteralPath $prefs)) { return }
    try {
        $texto = [System.IO.File]::ReadAllText($prefs)
        $nuevo = $texto -replace '"exit_type"\s*:\s*"[^"]*"', '"exit_type":"Normal"' -replace '"exited_cleanly"\s*:\s*false', '"exited_cleanly":true'
        if ($nuevo -ne $texto) { [System.IO.File]::WriteAllText($prefs, $nuevo) }
    } catch {
        # Si Chrome tiene el archivo abierto no pasa nada: solo puede aparecer el aviso.
    }
}

$chrome = Find-Chrome
if (-not $chrome) {
    Write-Host 'No se encontró Google Chrome en esta PC. Instalalo y volvé a probar.' -ForegroundColor Red
    exit 2
}

$hasta = (Get-Date).AddSeconds($EsperaMax)
while (-not (Test-Servidor $Url) -and (Get-Date) -lt $hasta) { Start-Sleep -Seconds 3 }
# Si el servidor sigue sin responder igual se abre: la Pantalla se reconecta sola cuando vuelve la red.

New-Item -ItemType Directory -Force -Path $Perfil | Out-Null
Reset-SalidaChrome $Perfil

$argumentos = @(
    "--user-data-dir=`"$Perfil`"",
    '--start-fullscreen',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-session-crashed-bubble',
    '--hide-crash-restore-bubble',
    '--autoplay-policy=no-user-gesture-required',
    '--new-window',
    $Url
)
Start-Process -FilePath $chrome -ArgumentList $argumentos
exit 0
