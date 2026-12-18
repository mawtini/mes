<#
  Makes the Kettler MES start automatically with Windows (no one needs to log in),
  the same way ApexWMS does.

  Run in PowerShell AS ADMINISTRATOR:

      powershell -ExecutionPolicy Bypass -File C:\MES\deploy\windows\install-mes-service.ps1

  What it does:
    1. writes run-mes-service.bat, which starts the MES and restarts it if it ever stops
       (for example if PostgreSQL is not ready yet right after the PC boots)
    2. creates a Task Scheduler job "Kettler MES Service" that runs it at start-up as SYSTEM
    3. opens TCP port 3100 in the Windows firewall, only for devices on the local network
    4. starts it and checks that http://localhost:3100 answers

  Running it again is safe (use it after updating the MES).
  To remove the service:  ... install-mes-service.ps1 -Uninstall
#>
param(
    [int]$Port = 3100,
    [switch]$Uninstall
)

$ErrorActionPreference = "Stop"
$taskName = "Kettler MES Service"
$ruleName = "Kettler MES Service"

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
    throw "Please run this as Administrator (right-click Windows PowerShell > Run as administrator)."
}

$here = Split-Path -Parent $MyInvocation.MyCommand.Path      # ...\MES\deploy\windows
$mesDir = (Resolve-Path (Join-Path $here "..\..")).Path        # ...\MES
$runner = Join-Path $here "run-mes-service.bat"
$logDir = Join-Path $mesDir "logs"
$logFile = Join-Path $logDir "mes-service.log"

function Stop-MesService {
    $task = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
    if ($task) { Stop-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue }
    # Stop the restart loop first, then the MES itself.
    Get-CimInstance Win32_Process -Filter "Name = 'cmd.exe'" |
        Where-Object { $_.CommandLine -like "*run-mes-service.bat*" } |
        ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" |
        Where-Object { $_.CommandLine -like "*--mes-service*" } |
        ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    Start-Sleep -Seconds 2
}

if ($Uninstall) {
    Stop-MesService
    Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue
    Remove-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue
    Write-Host "Kettler MES service removed. The MES files and database were not touched." -ForegroundColor Green
    return
}

# ---- Checks ----
$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCmd) { throw "Node.js was not found. Install it from https://nodejs.org first." }
$node = $nodeCmd.Source
if (-not (Test-Path (Join-Path $mesDir ".env"))) { throw "C:\MES\.env is missing. Create it first (Part 5 of the guide)." }
if (-not (Test-Path (Join-Path $mesDir "node_modules\tsx"))) { throw "Packages are not installed. In C:\MES run: npm install" }
if (-not (Test-Path (Join-Path $mesDir "dist\index.html"))) { throw "The screens are not built. In C:\MES run: npm run build" }

# Stop an older copy of the service (when re-installing after an update).
Stop-MesService

$inUse = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
if ($inUse) {
    throw "Port $Port is already in use. If the MES is running in a Command Prompt window (npm start), press Ctrl+C there first, then run this again."
}

# ---- 1. Runner with automatic restart ----
New-Item -ItemType Directory -Force $logDir | Out-Null
$bat = @"
@echo off
rem Kettler MES service runner - created by install-mes-service.ps1. Restarts the MES if it stops.
cd /d "$mesDir"
set NODE_ENV=production
:loop
echo [%date% %time%] Starting Kettler MES>> "$logFile"
"$node" --import tsx server.ts --mes-service >> "$logFile" 2>&1
echo [%date% %time%] Kettler MES stopped (code %errorlevel%), restarting in 10 seconds>> "$logFile"
ping -n 11 127.0.0.1 > nul
goto loop
"@
Set-Content -Path $runner -Value $bat -Encoding ASCII

# ---- 2. Start-up task ----
Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue
$action = New-ScheduledTaskAction -Execute "cmd.exe" -Argument "/c `"$runner`"" -WorkingDirectory $mesDir
$trigger = New-ScheduledTaskTrigger -AtStartup
$principal = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest
$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 `
    -RestartInterval (New-TimeSpan -Minutes 1) -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings | Out-Null

# ---- 3. Firewall ----
# All network types (the company Wi-Fi is marked Public), but only for devices on the
# same local network (e.g. 192.168.0.x) - nobody outside it can reach the MES.
Remove-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue
New-NetFirewallRule -DisplayName $ruleName -Direction Inbound -Protocol TCP -LocalPort $Port -Action Allow `
    -Profile Domain,Private,Public -RemoteAddress LocalSubnet | Out-Null

# ---- 4. Start and check ----
Start-ScheduledTask -TaskName $taskName
Write-Host "Starting the MES..." -NoNewline
$ok = $false
for ($i = 0; $i -lt 30; $i++) {
    Start-Sleep -Seconds 2
    Write-Host "." -NoNewline
    try {
        $r = Invoke-WebRequest -Uri "http://localhost:$Port/" -UseBasicParsing -TimeoutSec 3
        if ($r.StatusCode -eq 200) { $ok = $true; break }
    } catch { }
}
Write-Host ""
Write-Host ""
if ($ok) {
    Write-Host "Kettler MES service installed and running." -ForegroundColor Green
} else {
    Write-Host "The service was installed but the MES did not answer within 60 seconds." -ForegroundColor Yellow
    Write-Host "Look at the end of the log file below for the reason." -ForegroundColor Yellow
}
Write-Host "  Task:    $taskName  (Task Scheduler, starts with Windows)"
Write-Host "  Log:     $logFile"
Write-Host "  Address: http://localhost:$Port  (on this PC)"
