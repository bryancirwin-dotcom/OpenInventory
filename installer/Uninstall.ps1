<#
.SYNOPSIS
  OpenInventory uninstaller for Windows.

.DESCRIPTION
  Interactive:     powershell -File installer\Uninstall.ps1
  Unattended:      powershell -File installer\Uninstall.ps1 -Yes
  Purge data too:  powershell -File installer\Uninstall.ps1 -Purge [-Yes]

  Stops and removes the containers, removes the locally built image and the
  generated files (.env, docker-compose.installer.yml). Your data directory is
  KEPT unless -Purge is passed. The git checkout is never touched.

.PARAMETER Yes
  No prompts (unattended).
.PARAMETER Purge
  ALSO delete the data directory (all inventory data, including backups).
.PARAMETER DataDir
  Data directory to purge (default: .\data, or the one recorded in the
  generated docker-compose.installer.yml).
.NOTES
  Exit codes: 0 success | 1 error | 4 refused (unsafe path / declined)
#>
[CmdletBinding()]
param(
  [switch]$Yes,
  [switch]$Purge,
  [string]$DataDir = "",
  [switch]$Help
)

$ErrorActionPreference = "Stop"
Set-StrictMode -Version 2
if ($Help) { Get-Help -Detailed $PSCommandPath; exit 0 }

$ScriptDir   = Split-Path -Parent $PSCommandPath
$SourceRoot  = Split-Path -Parent $ScriptDir
$ProjectName = "openinventory"

if ([string]::IsNullOrWhiteSpace($DataDir)) {
  $override = Join-Path $SourceRoot "docker-compose.installer.yml"
  if (Test-Path $override) {
    $line = Get-Content $override | Where-Object { $_ -match '"([^"]+):/data"' } | Select-Object -First 1
    if ($line -and $line -match '"([^"]+):/data"') { $DataDir = $Matches[1].Replace('/','\') }
  }
}
if ([string]::IsNullOrWhiteSpace($DataDir)) { $DataDir = Join-Path $SourceRoot "data" }

Write-Host "OpenInventory uninstaller"
Write-Host "Source/project: $SourceRoot"
Write-Host ""

if ($Purge) {
  Write-Host "This will:"
  Write-Host "  1. Stop and remove the OpenInventory containers"
  Write-Host "  2. Remove the locally built image"
  Write-Host "  3. Delete the generated override and .env"
  Write-Host "  4. PERMANENTLY DELETE the data directory:"
  Write-Host "       $DataDir"
  Write-Host "     (all inventory data, including backups)"
  Write-Host ""
  if (-not $Yes) {
    $answer = Read-Host "Proceed? [y/N]"
    if ($answer -notmatch '^(y|yes)$') { Write-Host "Aborted — nothing was removed."; exit 4 }
  }
} else {
  Write-Host "This will stop and remove the OpenInventory containers, remove the locally"
  Write-Host "built image, and delete the generated override and .env."
  Write-Host ""
  Write-Host "Your DATA ($DataDir) will be KEPT. Use -Purge to delete it."
  Write-Host ""
  if (-not $Yes) {
    $answer = Read-Host "Proceed? [y/N]"
    if ($answer -notmatch '^(y|yes)$') { Write-Host "Aborted — nothing was removed."; exit 4 }
  }
}

Push-Location $SourceRoot
try {
  if ((Get-Command docker -ErrorAction SilentlyContinue) -and (Test-Path ".\docker-compose.yml")) {
    Write-Host "Stopping containers…"
    if (Test-Path ".\docker-compose.installer.yml") {
      docker compose -f docker-compose.yml -f docker-compose.installer.yml --project-name $ProjectName down --rmi local
    } else {
      docker compose -f docker-compose.yml --project-name $ProjectName down --rmi local
    }
  } else {
    Write-Host "Docker not available — skipping container removal. Your data is not touched."
  }

  Remove-Item -Force ".\docker-compose.installer.yml" -ErrorAction SilentlyContinue
  Remove-Item -Force ".\.env" -ErrorAction SilentlyContinue
  Write-Host "Removed generated files: docker-compose.installer.yml, .env (any .env backups were kept)"

  if ($Purge) {
    $driveRoot = [System.IO.Path]::GetPathRoot($DataDir).TrimEnd('\')
    $bad = @($driveRoot, $env:USERPROFILE.TrimEnd('\'), "") -contains $DataDir.TrimEnd('\')
    if ($bad -or $DataDir.TrimEnd('\') -eq "") {
      Write-Host "Refusing to delete '$DataDir' — path looks unsafe. Delete it manually if you really mean to."
      exit 4
    }
    if (Test-Path $DataDir) {
      $looksLikeOI = (Test-Path (Join-Path $DataDir "openinventory.db")) -or (Test-Path (Join-Path $DataDir "backups"))
      if (-not $looksLikeOI) {
        Write-Host "WARNING: $DataDir does not look like an OpenInventory data directory"
        Write-Host "(no openinventory.db, no backups\). Refusing to delete it."
        exit 4
      }
      Write-Host "Deleting $DataDir …"
      Remove-Item -Recurse -Force $DataDir
      Write-Host "Data directory deleted."
    } else {
      Write-Host "Data directory '$DataDir' does not exist — nothing to delete."
    }
  }
} finally {
  Pop-Location
}

Write-Host ""
if ($Purge) {
  Write-Host "OpenInventory was removed completely, including all data."
} else {
  Write-Host "OpenInventory was removed. Your data is still in: $DataDir"
  Write-Host "Delete it manually (or re-run with -Purge) to reclaim the space."
}
exit 0
