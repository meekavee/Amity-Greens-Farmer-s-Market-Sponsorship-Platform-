@echo off
setlocal

cd /d "%~dp0backend"
if not exist package.json (
  echo Backend package.json was not found.
  pause
  exit /b 1
)

echo Starting the Amity Greens backend...
call npm start
set "EXIT_CODE=%ERRORLEVEL%"

if not "%EXIT_CODE%"=="0" (
  echo The backend stopped with exit code %EXIT_CODE%.
  pause
)

exit /b %EXIT_CODE%
