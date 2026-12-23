<#
.SYNOPSIS
  One-step installer for O.S.I.R.I.S on Windows (Docker Desktop based).

.DESCRIPTION
  1. Checks Windows version and (if needed) installs Docker Desktop via winget.
  2. Locates OSIRIS.exe (next to this script, in .\dist, or downloaded from -Url).
  3. Copies it to %LOCALAPPDATA%\OSIRIS and runs it, which builds/starts the
     containers, creates a desktop shortcut and opens the browser.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\install.ps1
  powershell -ExecutionPolicy Bypass -File .\install.ps1 -Url https://intranet/OSIRIS.exe
  powershell -ExecutionPolicy Bypass -File .\install.ps1 -Lan     # also allow other PCs on the network
#>
[CmdletBinding()]
param(
  [string]$ExePath,                 # explicit path to OSIRIS.exe
  [string]$Url,                     # download OSIRIS.exe from here if not found locally
  [switch]$Lan,                     # enable network access + open firewall port (needs admin prompt)
  [switch]$SkipDocker               # do not try to install Docker Desktop
)

$ErrorActionPreference = 'Stop'
$InstallDir = Join-Path $env:LOCALAPPDATA 'OSIRIS'

function Step($m) { Write-Host "==> $m" -ForegroundColor Cyan }
function Fail($m) { Write-Host "ERROR: $m" -ForegroundColor Red; Read-Host 'Press Enter to close'; exit 1 }

# --- 1. Windows check ---------------------------------------------------------
Step 'Checking system'
if ($env:OS -ne 'Windows_NT') { Fail 'This installer is for Windows.' }
if ([Environment]::OSVersion.Version.Build -lt 19041) { Fail 'Windows 10 2004 (build 19041) or newer is required for Docker Desktop (WSL 2).' }
if (-not [Environment]::Is64BitOperatingSystem) { Fail '64-bit Windows is required.' }

# --- 2. Docker Desktop --------------------------------------------------------
function Test-Docker {
  if (Get-Command docker -ErrorAction SilentlyContinue) { return $true }
  return (Test-Path "$env:ProgramFiles\Docker\Docker\resources\bin\docker.exe")
}

if (-not (Test-Docker)) {
  if ($SkipDocker) { Fail 'Docker Desktop is not installed (-SkipDocker was given).' }
  Step 'Docker Desktop not found - installing with winget (admin prompt will appear)'
  if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
    Start-Process 'https://www.docker.com/products/docker-desktop/'
    Fail 'winget is not available. Install Docker Desktop manually (WSL 2 backend), then re-run this script.'
  }
  $cmd = 'winget install -e --id Docker.DockerDesktop --accept-package-agreements --accept-source-agreements --override "install --quiet --accept-license --backend=wsl-2"'
  $p = Start-Process powershell -Verb RunAs -Wait -PassThru -ArgumentList '-NoProfile', '-Command', $cmd
  if (-not (Test-Docker)) {
    Fail 'Docker Desktop installation did not complete. Install it manually, restart Windows if asked, then re-run this script.'
  }
  Write-Host 'Docker Desktop installed. If Windows asks for a restart (WSL 2), restart and re-run this script.' -ForegroundColor Yellow
}

# --- 3. Locate OSIRIS.exe -----------------------------------------------------
Step 'Locating OSIRIS.exe'
$here = if ($PSScriptRoot) { $PSScriptRoot } else { (Get-Location).Path }
if (-not $ExePath) {
  foreach ($c in @((Join-Path $here 'OSIRIS.exe'), (Join-Path $here 'dist\OSIRIS.exe'))) {
    if (Test-Path $c) { $ExePath = $c; break }
  }
}
if (-not $ExePath -and $Url) {
  $ExePath = Join-Path $env:TEMP 'OSIRIS.exe'
  Step "Downloading $Url"
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  Invoke-WebRequest -Uri $Url -OutFile $ExePath -UseBasicParsing
}
if (-not $ExePath -or -not (Test-Path $ExePath)) {
  Fail 'OSIRIS.exe not found. Place it next to this script, or pass -ExePath <file> / -Url <link>.'
}

# --- 4. Install & launch ------------------------------------------------------
Step "Installing to $InstallDir"
New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
$target = Join-Path $InstallDir 'OSIRIS.exe'
if ((Resolve-Path $ExePath).Path -ne $target) {
  Get-Process OSIRIS -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $target } | Stop-Process -Force
  Copy-Item $ExePath $target -Force
}

if ($Lan) {
  Step 'Enabling network access'
  & $target lan on
  $port = ((Get-Content (Join-Path $InstallDir '.env') -ErrorAction SilentlyContinue) -match '^OSIRIS_PORT=') -replace 'OSIRIS_PORT=', ''
  if (-not $port) { $port = '8338' }
  $fw = "netsh advfirewall firewall add rule name=OSIRIS dir=in action=allow protocol=TCP localport=$port"
  Start-Process powershell -Verb RunAs -Wait -ArgumentList '-NoProfile', '-Command', $fw
} else {
  Step 'Starting O.S.I.R.I.S (first run builds the images - a few minutes)'
  & $target start
}

Write-Host "`nDone. Use the OSIRIS shortcut on your desktop, or run: $target help" -ForegroundColor Green
