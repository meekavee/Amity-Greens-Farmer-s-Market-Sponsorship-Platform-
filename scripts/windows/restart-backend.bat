@echo off
setlocal

set "BACKEND_PORT=3000"
if exist "%~dp0..\..\backend\.env" (
  for /f "tokens=1,* delims==" %%A in ('findstr /b /c:"PORT=" "%~dp0..\..\backend\.env"') do set "BACKEND_PORT=%%B"
)

echo Checking for the Amity Greens backend on port %BACKEND_PORT%...
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command ^
  "$processIds = Get-NetTCPConnection -LocalPort %BACKEND_PORT% -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique; " ^
  "foreach ($processId in $processIds) { " ^
  "$process = Get-CimInstance Win32_Process -Filter ('ProcessId = ' + $processId); " ^
  "if ($process.Name -ne 'node.exe' -or $process.CommandLine -notmatch 'src[\\/]+server\.js') { " ^
  "Write-Error ('Port %BACKEND_PORT% belongs to an unexpected process (PID ' + $processId + '); refusing to stop it.'); exit 1 }; " ^
  "Stop-Process -Id $process.ProcessId -Force; Write-Output ('Stopped backend PID ' + $process.ProcessId) }; " ^
  "Start-Sleep -Seconds 2"
if errorlevel 1 (
  echo Could not safely stop the backend.
  pause
  exit /b 1
)

echo Restarting the Amity Greens backend...
call "%~dp0start-backend.bat"
exit /b %ERRORLEVEL%
