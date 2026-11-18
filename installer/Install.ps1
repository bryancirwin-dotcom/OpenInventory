<#
.SYNOPSIS
  OpenInventory one-click installer for Windows. Builds from source — NO registry.

.DESCRIPTION
  Interactive:        powershell -File installer\Install.ps1
  Double-click:       installer\install.bat
  Unattended:         powershell -File installer\Install.ps1 -Yes -Port 8420 -Bind 127.0.0.1 [-NoDemo]
  Upgrade in place:   re-run the same command; your data directory is never wiped.

.PARAMETER Yes
  Unattended mode: accept defaults and pre-authorize installing missing
  dependencies via winget. Nothing is installed silently without you asking
  for it — running with -Yes IS the asking.
.PARAMETER Port
  Port to listen on (default 8410; auto-detects conflicts).
.PARAMETER Bind
  Bind address (default 127.0.0.1; binding to a LAN address requires typing
  'yes' at the warning, or -Yes with an explicit -Bind).
.PARAMETER AdminEmail / AdminPass
  Admin credentials for the future accounts feature (see docs\MANUAL.md).
  Leave -AdminPass out for a randomly generated password, printed ONCE.
.PARAMETER DataDir
  Data directory (default .\data).
.PARAMETER Tz
  Timezone for the container, e.g. America/New_York (default: Etc/UTC —
  Windows timezone IDs are not portable to Linux containers).
.PARAMETER SourceDir / SourceUrl / SourceArchive
  Where to build from. Default: the checkout this installer ships in.
.PARAMETER NoDemo / Shopify / NoShopify / ShopifyShop / ShopifyClientId / ShopifyClientSecret / NoOpen
.EXAMPLE
  powershell -File installer\Install.ps1 -Yes -NoDemo -Port 8420
.NOTES
  Exit codes: 0 success | 1 build/start error | 2 missing/declined deps
  3 port conflict | 4 config/source problem | 5 LAN bind not confirmed
  6 health check failed | 7 demo seed failed
#>
[CmdletBinding()]
param(
  [switch]$Yes,
  [int]$Port = 0,
  [string]$Bind = "",
  [string]$AdminEmail = "",
  [string]$AdminPass = "",
  [string]$DataDir = ".\data",
  [string]$Tz = "",
  [string]$SourceDir = "",
  [string]$SourceUrl = "",
  [string]$SourceArchive = "",
  [switch]$NoDemo,
  [switch]$Shopify,
  [switch]$NoShopify,
  [string]$ShopifyShop = "",
  [string]$ShopifyClientId = "",
  [string]$ShopifyClientSecret = "",
  [switch]$NoOpen,
  [switch]$Help
)

$ErrorActionPreference = "Stop"
Set-StrictMode -Version 2

if ($Help) { Get-Help -Detailed $PSCommandPath; exit 0 }

$ProjectName   = "openinventory"
$HealthTimeout = 150   # seconds
$TotalSteps    = 7
$MinFreeBytes  = 1.5GB
$ScriptDir     = Split-Path -Parent $PSCommandPath
$InplaceRoot   = Split-Path -Parent $ScriptDir
$InstallLog    = Join-Path $ScriptDir "install.log"
$CurrentStep   = "startup"

try { "" | Out-File -FilePath $InstallLog -Encoding utf8 -Force } catch { $InstallLog = "" }

function Write-Log([string]$Msg) {
  Write-Host $Msg
  if ($script:InstallLog) { Add-Content -Path $script:InstallLog -Value $Msg -Encoding utf8 }
}
function Invoke-Logged([scriptblock]$Cmd) {
  if ($script:InstallLog -and (Test-Path $script:InstallLog)) { & $Cmd *>> $script:InstallLog } else { & $Cmd }
  return $LASTEXITCODE
}
function Write-LogOnly([string]$Msg) {
  if ($script:InstallLog) { Add-Content -Path $script:InstallLog -Value $Msg -Encoding utf8 }
}
function Set-Step([int]$N, [string]$Title) {
  $script:CurrentStep = "$N"
  Write-Log ""
  Write-Log "[$N/$TotalSteps] $Title"
}
function Stop-WithError([int]$Code, [string]$Message, [int]$TailLines = 25) {
  Write-Log ""
  Write-Log "ERROR (step $script:CurrentStep/$TotalSteps): $Message"
  if ($script:InstallLog -and (Test-Path $script:InstallLog)) {
    Write-Log ""
    Write-Log "--- last $TailLines line(s) of $script:InstallLog ---"
    Get-Content $script:InstallLog -Tail $TailLines | ForEach-Object { Write-Log $_ }
    Write-Log "--- end of log tail ---"
    Write-Log ""
    Write-Log "Full log: $script:InstallLog"
  }
  Write-Log "Your data (if any) was left untouched. Fix the problem and re-run — this installer is safe to re-run."
  exit $Code
}
function Confirm-Action([string]$Question, [string]$Default = "no") {
  if ($Yes) { return ($Default -eq "yes") }
  $suffix = if ($Default -eq "yes") { "[Y/n]" } else { "[y/N]" }
  $answer = Read-Host "$Question $suffix"
  if ($null -eq $answer) { $answer = "" }
  return ($answer -match '^(y|yes)$' -or ($answer -eq "" -and $Default -eq "yes"))
}
function Read-Secret([string]$Question) {
  $secure = Read-Host $Question -AsSecureString
  $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  try { return [Runtime.InteropServices.Marshal]::PtrToStringAuto($ptr) } finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
  }
}
function Get-FreePort {
  foreach ($p in 8410..8420) {
    $inUse = Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue
    if (-not $inUse) { return $p }
  }
  return $null
}
function Test-PortFree([int]$P) {
  return -not [bool](Get-NetTCPConnection -LocalPort $P -State Listen -ErrorAction SilentlyContinue)
}
function Get-LanIp {
  $addr = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
    Where-Object { $_.IPAddress -notlike "127.*" -and $_.PrefixOrigin -ne "WellKnown" } |
    Select-Object -First 1 -ExpandProperty IPAddress
  if ($addr) { return $addr } else { return "0.0.0.0" }
}
function New-AdminPassword {
  $rng = [System.Security.Cryptography.RNGCryptoServiceProvider]::new()
  $bytes = New-Object byte[] 48
  $rng.GetBytes($bytes)
  $chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'
  -join ($bytes | ForEach-Object { $chars[$_ % $chars.Length] })
}
function Get-EnvValue([string]$File, [string]$Key) {
  if (-not (Test-Path $File)) { return "" }
  $line = Get-Content $File | Where-Object { $_ -like "$Key=*" } | Select-Object -First 1
  if ($line) { return $line.Substring($Key.Length + 1) } else { return "" }
}

# ===========================================================================
# [1/7] Check dependencies
# ===========================================================================
Set-Step 1 "Check dependencies"

$missing = @()
$dockerOk = $false; $composeOk = $false
if (Get-Command docker -ErrorAction SilentlyContinue) {
  docker info *> $null
  if ($LASTEXITCODE -eq 0) { $dockerOk = $true } else { $missing += "docker-daemon (Docker Desktop not running?)" }
  docker compose version *> $null
  if ($LASTEXITCODE -eq 0) { $composeOk = $true } else { $missing += "docker-compose-plugin (ships with current Docker Desktop)" }
} else {
  $missing += "docker (install Docker Desktop)"
}

if ($dockerOk) { Write-Log "  docker engine: OK" }
if ($composeOk) { Write-Log "  docker compose plugin: OK" }

$drive = [System.IO.DriveInfo]::new((Get-Location).Drive.Name + ":\")
$freeBytes = $drive.AvailableFreeSpace
if ($freeBytes -ge $MinFreeBytes) {
  Write-Log ("  disk space: {0:N0} MB free — OK" -f ($freeBytes / 1MB))
} else {
  Write-Log ("  disk space: only {0:N0} MB free — need at least {1:N0} MB" -f ($freeBytes / 1MB), ($MinFreeBytes / 1MB))
  $missing += "disk-space"
}

$haveCurl = $null -ne (Get-Command curl.exe -ErrorAction SilentlyContinue)
$havePm  = $null -ne (Get-Command Invoke-RestMethod -ErrorAction SilentlyContinue)
if ($haveCurl) { Write-Log "  health-check tool: curl.exe — OK" } elseif ($havePm) { Write-Log "  health-check tool: Invoke-RestMethod — OK" } else { $missing += "rest-client" }

if ($SourceUrl -and -not (Get-Command git -ErrorAction SilentlyContinue)) { $missing += "git" }
if ($SourceArchive -and -not (Get-Command tar.exe -ErrorAction SilentlyContinue) -and -not (Get-Command Expand-Archive -ErrorAction SilentlyContinue)) { $missing += "tar" }

if ($missing.Count -gt 0) {
  Write-Log ""
  Write-Log ("Missing or broken prerequisites: " + ($missing -join ", "))
  if ($missing -contains "disk-space") {
    Stop-WithError 2 "Free up disk space (need ~1.5 GB) and re-run." 10
  }
  $winget = Get-Command winget -ErrorAction SilentlyContinue
  $offerable = $missing | Where-Object { $_ -match '^(docker|git|tar|rest-client)' }
  if ($offerable -and $winget) {
    if ($Yes -or (Confirm-Action "Install missing dependencies now via winget (Docker Desktop / Git)?" "no")) {
      Write-Log "Installing missing dependencies via winget…"
      if ($missing -match '^docker') {
        winget install --id Docker.DockerDesktop -e --accept-package-agreements --accept-source-agreements
        Write-Log "  Docker Desktop installed. If prompted, finish its setup wizard, then re-run this installer."
      }
      if ($missing -contains "git") { winget install --id Git.Git -e --accept-package-agreements --accept-source-agreements }
      docker info *> $null
      if ($LASTEXITCODE -ne 0) {
        Stop-WithError 2 "Docker is still not reachable. Start Docker Desktop (or finish its first-run setup), then re-run." 15
      }
    } else {
      Stop-WithError 2 "Dependency installation declined. Install the missing prerequisites and re-run." 10
    }
  } else {
    Write-Log "Automatic install is not possible here (winget not found, or nothing installable remains)."
    Write-Log "Install the missing prerequisites manually:"
    Write-Log "  • Docker Desktop: https://www.docker.com/products/docker-desktop/"
    if ($missing -contains "git") { Write-Log "  • Git for Windows: https://git-scm.com/download/win" }
    Stop-WithError 2 "Prerequisites not met." 10
  }
}
Write-Log "Dependencies OK."

# ===========================================================================
# [2/7] First-run configuration
# ===========================================================================
Set-Step 2 "First-run configuration"

$Mode = "fresh"
$inplaceEnv = Join-Path $InplaceRoot ".env"
$inplaceDb  = Join-Path $InplaceRoot "data\openinventory.db"
$inplaceOvr = Join-Path $InplaceRoot "docker-compose.installer.yml"
if ((Test-Path $inplaceEnv) -or (Test-Path $inplaceDb) -or (Test-Path $inplaceOvr)) {
  $Mode = "upgrade"
  Write-Log "  Existing installation detected — this run will UPGRADE in place. Your data is preserved."
}

# ---- port ----
if ($Port -ne 0) {
  if ($Port -lt 1 -or $Port -gt 65535) { Stop-WithError 4 "-Port out of range: $Port" 5 }
  if (-not (Test-PortFree $Port)) { Stop-WithError 3 "Port $Port is already in use. Choose another with -Port N." 10 }
} else {
  if (Test-PortFree 8410) {
    $Port = 8410
    Write-Log "  Port: 8410 (default, free)"
  } else {
    Write-Log "  Port 8410 is already in use — auto-detecting a free port…"
    $Port = Get-FreePort
    if ($null -eq $Port) { Stop-WithError 3 "No free port found in the 8410–8420 range." 10 }
    Write-Log "  Port: using $Port instead of 8410"
  }
}

# ---- bind address ----
if ([string]::IsNullOrWhiteSpace($Bind)) {
  if ($Yes) { $Bind = "127.0.0.1" } else { $Bind = (Read-Host "Bind address [127.0.0.1] (use 0.0.0.0 to serve your whole LAN — not recommended without auth)") ; if ([string]::IsNullOrWhiteSpace($Bind)) { $Bind = "127.0.0.1" } }
}
switch -Wildcard ($Bind) {
  "127.*" { } "localhost" { } "::1" { }
  default {
    Write-Log ""
    Write-Log "  WARNING: binding to '$Bind' exposes OpenInventory to everyone who can"
    Write-Log "  reach this machine on the network. OpenInventory has NO login screen."
    Write-Log "  Anyone on the network will be able to view and edit your inventory."
    if (-not ($Yes)) {
      $confirm = Read-Host "  Type yes to bind to $Bind anyway"
      if ($confirm -ne "yes") { Stop-WithError 5 "LAN binding not confirmed — re-run to use 127.0.0.1." 10 }
    } else {
      Write-Log "  -Yes with explicit -Bind: proceeding (you asked for it)."
    }
  }
}

# ---- admin credentials ----
$existingPass = ""
if ($Mode -eq "upgrade") { $existingPass = Get-EnvValue $inplaceEnv "OI_ADMIN_PASSWORD" }
$passGenerated = $false
if (-not [string]::IsNullOrEmpty($AdminPass)) {
  $passGenerated = $false
} elseif (-not [string]::IsNullOrEmpty($existingPass)) {
  $AdminPass = $existingPass
  Write-Log "  Admin password: keeping the one from your existing .env (not re-displayed)."
} else {
  if ($Yes) {
    $AdminPass = New-AdminPassword
  } else {
    $tmp = Read-Host "Admin password [leave blank to generate a random one]"
    $AdminPass = $tmp
    if ([string]::IsNullOrWhiteSpace($AdminPass)) { $AdminPass = New-AdminPassword }
  }
  $passGenerated = $true
}
if ([string]::IsNullOrWhiteSpace($AdminEmail)) {
  if ($Yes) { $AdminEmail = "admin@localhost" } else { $tmp = Read-Host "Admin email [admin@localhost]"; $AdminEmail = $(if ([string]::IsNullOrWhiteSpace($tmp)) { "admin@localhost" } else { $tmp }) }
}
if ($AdminEmail -notmatch '@') { Stop-WithError 4 "Admin email must contain @ (got '$AdminEmail')" 5 }

# ---- data directory ----
if ([System.IO.Path]::IsPathRooted($DataDir)) { $DataAbs = $DataDir } else { $DataAbs = Join-Path $InplaceRoot $DataDir }
if (Test-Path $DataAbs) {
  if (-not (Test-Path $DataAbs -PathType Container)) { Stop-WithError 4 "$DataAbs exists and is not a directory." 5 }
  $probe = Join-Path $DataAbs ".write-test"
  try { [IO.File]::WriteAllText($probe, "ok"); Remove-Item $probe -Force -ErrorAction Stop } catch {
    Stop-WithError 4 "Data directory $DataAbs is not writable." 5
  }
} else {
  $parent = Split-Path -Parent $DataAbs
  if ($parent -and -not (Test-Path $parent)) { Stop-WithError 4 "Parent directory of $DataAbs does not exist." 5 }
}
Write-Log "  Data directory: $DataAbs"

# ---- timezone ----
if ([string]::IsNullOrWhiteSpace($Tz)) {
  if ($env:TZ) { $Tz = $env:TZ } else { $Tz = "Etc/UTC" }
  Write-Log "  Timezone: $Tz (Windows timezone IDs are not portable to Linux containers; set -Tz America/New_York etc. if you want local time)"
} else {
  Write-Log "  Timezone: $Tz"
}

# ---- shopify ----
$configureShopify = $Shopify.IsPresent
if (-not $configureShopify -and -not $NoShopify.IsPresent -and -not $Yes) {
  $configureShopify = Confirm-Action "Configure your Shopify connection now? (you can also do this later in Settings)" "no"
}
if ($configureShopify) {
  if ([string]::IsNullOrWhiteSpace($ShopifyShop)) { $ShopifyShop = Read-Host "Shopify shop (e.g. your-store.myshopify.com)" }
  if ([string]::IsNullOrWhiteSpace($ShopifyClientId)) { $ShopifyClientId = Read-Host "Shopify Client ID" }
  if ([string]::IsNullOrWhiteSpace($ShopifyClientSecret)) {
    if ($Yes) { Stop-WithError 4 "-Shopify requires -ShopifyClientSecret in unattended mode." 5 }
    $ShopifyClientSecret = Read-Secret "Shopify Client Secret (hidden input)"
  }
  if ([string]::IsNullOrWhiteSpace($ShopifyShop) -or [string]::IsNullOrWhiteSpace($ShopifyClientId)) {
    Write-Log "  Shop or Client ID left blank — saving empty values; configure later in Settings."
  }
}

$demoWord = if ($NoDemo.IsPresent) { "no" } else { "yes (DEMO- prefixed: 5 vendors, ~40 products, 2 warehouses, PO history)" }
Write-Log ""
Write-Log "  ── Review your choices ─────────────────────────────"
Write-Log "  Port:            $Port"
Write-Log "  Bind address:    $Bind"
Write-Log "  Admin email:     $AdminEmail"
Write-Log ($(if ($passGenerated) { "  Admin password:  (will be generated randomly and shown ONCE below)" } else { "  Admin password:  (set)" }))
Write-Log "  Data directory:  $DataAbs"
Write-Log "  Timezone:        $Tz"
Write-Log ($(if ($configureShopify) { "  Shopify:         configure now ($ShopifyShop)" } else { "  Shopify:         skip — configure later in Settings" }))
Write-Log "  Demo data:       $demoWord"
Write-Log "  ─────────────────────────────────────────────────────"
if (-not $Yes) {
  if (-not (Confirm-Action "Proceed with these settings?" "yes")) { Stop-WithError 4 "Aborted by user." 5 }
}

# ===========================================================================
# [3/7] Obtain source (build from source only — no container registry)
# ===========================================================================
Set-Step 3 "Obtain source"

$SourceRoot = ""
$ArchiveMode = $false
if (-not [string]::IsNullOrWhiteSpace($SourceDir)) {
  $SourceRoot = $SourceDir
  Write-Log "  Using source from -SourceDir: $SourceRoot"
} elseif ((Test-Path (Join-Path $InplaceRoot "Dockerfile")) -and (Test-Path (Join-Path $InplaceRoot "docker-compose.yml")) -and (Test-Path (Join-Path $InplaceRoot "backend\app\main.py"))) {
  $SourceRoot = $InplaceRoot
  Write-Log "  Using the checkout this installer ships in: $SourceRoot"
} elseif (-not [string]::IsNullOrWhiteSpace($SourceUrl)) {
  $SourceRoot = Join-Path (Get-Location) "openinventory"
  if (Test-Path $SourceRoot) { Stop-WithError 4 "Target '$SourceRoot' already exists — move it away or pass -SourceDir." 5 }
  if (-not (Get-Command git -ErrorAction SilentlyContinue)) { Stop-WithError 2 "git is required for -SourceUrl. Install git and re-run." 10 }
  Write-Log "  Cloning $SourceUrl (depth 1)…"
  $rc = Invoke-Logged { git clone --depth 1 $SourceUrl $SourceRoot }
  if ($rc -ne 0) { Stop-WithError 1 "git clone failed — check the URL and your network." 25 }
} elseif (-not [string]::IsNullOrWhiteSpace($SourceArchive)) {
  $SourceRoot = Join-Path (Get-Location) "openinventory"
  if (-not (Test-Path $SourceArchive)) { Stop-WithError 4 "Source archive not found: $SourceArchive" 5 }
  if (Test-Path $SourceRoot) { Stop-WithError 4 "Target '$SourceRoot' already exists — move it away or pass -SourceDir." 5 }
  New-Item -ItemType Directory -Path $SourceRoot -Force | Out-Null
  Write-Log "  Unpacking $SourceArchive…"
  try {
    if ($SourceArchive -match '\.zip$') {
      Expand-Archive -Path $SourceArchive -DestinationPath $SourceRoot -Force
    } else {
      tar.exe -xf $SourceArchive -C $SourceRoot
      if ($LASTEXITCODE -ne 0) { throw "tar.exe exited with code $LASTEXITCODE" }
    }
  } catch {
    Stop-WithError 4 "Could not unpack $SourceArchive — expected a .tar/.tar.gz/.tgz or .zip source archive. $_" 10
  }
  $ArchiveMode = $true
} else {
  Write-Log ""
  Write-Log "No source available."
  Write-Log ""
  Write-Log "This installer builds OpenInventory from source. No public git remote is"
  Write-Log "configured yet. Options:"
  Write-Log "  - Download a source archive and re-run with:"
  Write-Log "      Install.ps1 -SourceArchive C:\path\to\openinventory.tar.gz"
  Write-Log "  - Or clone a published repository with:"
  Write-Log "      Install.ps1 -SourceUrl https://<your-host>/openinventory.git"
  Write-Log "  - Or point at an existing checkout with:"
  Write-Log "      Install.ps1 -SourceDir C:\path\to\openinventory"
  Stop-WithError 4 "No source configured." 5
}

# Flatten single-folder archives (e.g. repo-x.y.z\ from GitHub tarballs)
if ($ArchiveMode -and -not (Test-Path (Join-Path $SourceRoot "docker-compose.yml"))) {
  $nested = Get-ChildItem -Path $SourceRoot -Directory | Where-Object { $_.Name -notmatch '^\.' }
  if ($nested.Count -eq 1 -and (Test-Path (Join-Path $nested.FullName "docker-compose.yml"))) {
    Write-Log "  Flattening nested source folder '$($nested.Name)'…"
    $tmp = "$SourceRoot.flat.$PID"
    Move-Item $nested.FullName $tmp
    Remove-Item $SourceRoot -Recurse -Force
    Move-Item $tmp $SourceRoot
  }
}

foreach ($must in @("Dockerfile", "docker-compose.yml", "backend\app\main.py")) {
  if (-not (Test-Path (Join-Path $SourceRoot $must))) {
    Stop-WithError 4 "'$SourceRoot' does not look like the OpenInventory source (missing $must)." 10
  }
}
$SourceRoot = (Resolve-Path $SourceRoot).Path
Write-Log ""
Write-LogOnly "=== Install.ps1 run $(Get-Date -Format u) (mode: $Mode) ==="
Write-Log "  Source: $SourceRoot"

# ===========================================================================
# [4/7] Build and start the containers (nothing pulled from a registry)
# ===========================================================================
Set-Step 4 "Build and start containers"

Push-Location $SourceRoot
try {
  New-Item -ItemType Directory -Path $DataAbs -Force | Out-Null

  # .env — back up, never silently overwrite
  $envFile = Join-Path $SourceRoot ".env"
  if (Test-Path $envFile) {
    $backup = ".env.bak-$(Get-Date -Format yyyyMMdd-HHmmss)"
    Copy-Item $envFile (Join-Path $SourceRoot $backup)
    Write-Log "  Existing .env backed up to $backup"
  }
  @(
    "# Generated by Install.ps1 on $(Get-Date -Format o). Do not commit."
    "TZ=$Tz"
    "OI_ADMIN_EMAIL=$AdminEmail"
    "OI_ADMIN_PASSWORD=$AdminPass"
    "SMTP_HOST="
    "SMTP_PORT=587"
    "SMTP_USER="
    "SMTP_PASSWORD="
    "SMTP_FROM="
    "SMTP_FROM_NAME=OpenInventory"
    "SHOPIFY_SHOP=$ShopifyShop"
    "SHOPIFY_CLIENT_ID=$ShopifyClientId"
    "SHOPIFY_CLIENT_SECRET=$ShopifyClientSecret"
  ) | Set-Content -Path $envFile -Encoding ascii
  Write-Log "  Wrote .env"
  Write-Log "  NOTE: SMTP and Shopify settings can be entered later in Settings → Email / Shopify."

  # compose override — port binding + bind-mounted data dir
  @(
    "# Generated by Install.ps1 — local overrides, not for committing"
    "services:"
    "  openinventory:"
    "    ports:"
    "      - `"$($Bind):$($Port):8410`""
    "    volumes:"
    "      - `"$($DataAbs.Replace('\','/')):/data`""
  ) | Set-Content -Path (Join-Path $SourceRoot "docker-compose.installer.yml") -Encoding ascii
  Write-Log "  Wrote docker-compose.installer.yml (port $Bind`:$Port → container 8410, data → $DataAbs)"

  Write-Log "  Building from source (this can take a few minutes)…"
  $rc = Invoke-Logged { docker compose -f docker-compose.yml -f docker-compose.installer.yml --project-name $ProjectName up -d --build }
  if ($rc -ne 0) {
    Stop-WithError 1 "docker compose build/start failed. Your data directory was not touched." 40
  }
  Write-Log "  Containers started."

# ===========================================================================
# [5/7] Seed DEMO data only (never real inventory)
# ===========================================================================
  Set-Step 5 "Seed demo data"

  if (-not $NoDemo.IsPresent) {
    Write-Log "  Loading the DEMO- set (5 vendors, ~40 products, 2 warehouses, DEMO purchase-order history)…"
    $rc = Invoke-Logged { docker compose -f docker-compose.yml -f docker-compose.installer.yml --project-name $ProjectName exec -T openinventory python -m app.seed_demo }
    if ($rc -ne 0) {
      Stop-WithError 7 "Demo seed failed — app container is running but demo data could not be loaded. Retry: docker compose -f docker-compose.yml -f docker-compose.installer.yml --project-name $ProjectName exec -T openinventory python -m app.seed_demo" 30
    }
    Write-Log "  Demo data loaded (idempotent — re-runs do nothing)."
  } else {
    Write-Log "  Skipped (-NoDemo). Your instance starts empty."
  }

# ===========================================================================
# [6/7] Health gate
# ===========================================================================
  Set-Step 6 "Health check"

  $Base = "http://127.0.0.1:$Port"
  $deadline = (Get-Date).AddSeconds($HealthTimeout)
  $code = ""
  while ((Get-Date) -lt $deadline) {
    try {
      if ($haveCurl) { $code = (curl.exe -fsS --max-time 5 -o NUL -w "%{http_code}" "$Base/api/health" 2>$null) }
      else { $code = (Invoke-RestMethod -Uri "$Base/api/health" -TimeoutSec 5 | Out-Null; "200") }
    } catch { $code = "" }
    if ("$code" -eq "200") { break }
    Start-Sleep -Seconds 2
  }
  if ("$code" -ne "200") {
    Write-Log ""
    Write-Log "Health check never returned HTTP 200. Recent container logs:"
    Invoke-Logged { docker compose -f docker-compose.yml -f docker-compose.installer.yml --project-name $ProjectName logs --tail 50 openinventory } | Out-Null
    Stop-WithError 6 "OpenInventory did not become healthy within ${HealthTimeout}s." 55
  }
  Write-Log "  $Base/api/health → HTTP 200."

# ===========================================================================
# [7/7] Summary
# ===========================================================================
  Set-Step 7 "Done"

  if ($Bind -eq "127.0.0.1" -or $Bind -eq "localhost") { $Url = "http://localhost:$Port" }
  elseif ($Bind -eq "0.0.0.0") { $Url = "http://$(Get-LanIp):$Port" }
  else { $Url = "http://${Bind}:$Port" }

  Write-Log ""
  Write-Log "  ╭──────────────────────────────────────────────────────╮"
  Write-Log "  │            OpenInventory is ready                    │"
  Write-Log "  ╰──────────────────────────────────────────────────────╯"
  Write-Log ""
  Write-Log "  URL:            $Url"
  Write-Log "  Admin email:    $AdminEmail"
  if ($passGenerated) {
    Write-Log "  Admin password: $AdminPass   ← shown ONCE, save it now"
  } else {
    Write-Log "  Admin password: (unchanged)"
  }
  Write-Log "  Data:           $DataAbs\openinventory.db"
  Write-Log "  Compose files:  docker-compose.yml + docker-compose.installer.yml (project: $ProjectName)"
  Write-Log "  Mode:           $(if ($Mode -eq 'upgrade') { 'upgraded in place — your data was preserved' } else { 'fresh install' })"
  Write-Log ""
  Write-Log "  Notes"
  Write-Log "  • OpenInventory has no login screen. The bind address above decides who can"
  Write-Log "    reach it. Keep 127.0.0.1 unless you know what you are doing."
  Write-Log "  • SMTP + Shopify settings: open $Url → Settings in the sidebar."
  Write-Log "  • Update:     git pull (or re-download a source archive), then re-run this installer."
  Write-Log "                Your .\data directory is never wiped."
  Write-Log "  • Demo purge: docker compose -f docker-compose.yml -f docker-compose.installer.yml exec -T openinventory python -m app.seed_demo --purge"
  Write-Log "  • Uninstall:  installer\Uninstall.ps1          (keeps your data)"
  Write-Log "                installer\Uninstall.ps1 -Purge  (deletes containers, image AND data)"
  Write-Log "  • Install log: $InstallLog"
  Write-Log ""

  if (-not $NoOpen.IsPresent) {
    try { Start-Process $Url } catch { Write-Log "(No desktop browser detected — open $Url manually.)" }
  }
} finally {
  Pop-Location
}
exit 0
