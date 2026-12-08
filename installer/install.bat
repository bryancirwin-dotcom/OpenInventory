@echo off
rem OpenInventory - double-click wrapper around Install.ps1
rem Asks PowerShell to run the installer with no console window policies
setlocal enableextensions

set "PS7=%ProgramFiles%\PowerShell\7\pwsh.exe"
if exist "%PS7%" (
  set "PS=%PS7%"
) else (
  set "PS=powershell.exe"
)

"%PS%" -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0Install.ps1" %*
set "RC=%ERRORLEVEL%"
if %RC% neq 0 (
  echo.
  echo Installation failed with exit code %RC%.
  echo See installer\install.log for the full log.
  echo.
  pause
  exit /b %RC%
)
exit /b 0
