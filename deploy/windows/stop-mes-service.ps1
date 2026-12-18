<#
  Stops the Kettler MES service (for example before updating the MES).
  Run in PowerShell AS ADMINISTRATOR:

      powershell -ExecutionPolicy Bypass -File C:\MES\deploy\windows\stop-mes-service.ps1

  Start it again with:   Start-ScheduledTask -TaskName "Kettler MES Service"
  (or restart the PC).
#>
$ErrorActionPreference = "Stop"
$taskName = "Kettler MES Service"

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
    throw "Please run this as Administrator (right-click Windows PowerShell > Run as administrator)."
}

Stop-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
Get-CimInstance Win32_Process -Filter "Name = 'cmd.exe'" |
    Where-Object { $_.CommandLine -like "*run-mes-service.bat*" } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" |
    Where-Object { $_.CommandLine -like "*--mes-service*" } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

Write-Host "Kettler MES stopped." -ForegroundColor Green
