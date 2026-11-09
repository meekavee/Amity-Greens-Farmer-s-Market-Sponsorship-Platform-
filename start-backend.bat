@echo off
setlocal

cd /d "%~dp0backend"
if not exist package.json (
  echo Backend package.json was not found.
  pause
  exit /b 1
)

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 20 or newer is required. Install Node.js, then run this script again.
  pause
  exit /b 1
)

where npm >nul 2>nul
if errorlevel 1 (
  echo npm was not found. Reinstall Node.js with npm, then run this script again.
  pause
  exit /b 1
)

node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 20 ? 0 : 1)"
if errorlevel 1 (
  echo Node.js 20 or newer is required. Update Node.js, then run this script again.
  pause
  exit /b 1
)

if not exist .env (
  if not exist .env.example (
    echo Backend .env.example was not found.
    pause
    exit /b 1
  )
  copy .env.example .env >nul
  if errorlevel 1 (
    echo Could not create backend .env from .env.example.
    pause
    exit /b 1
  )
  echo Created backend .env from .env.example.
  echo Configure its required values, especially JWT_SECRET and the MySQL credentials, then run this script again.
  pause
  exit /b 1
)

call npm ls --depth=0 >nul 2>nul
if errorlevel 1 (
  echo Installing missing backend dependencies...
  call npm install
  if errorlevel 1 (
    echo Backend dependencies could not be installed.
    pause
    exit /b 1
  )
)

echo Starting the Amity Greens backend...
call npm run db:setup
if errorlevel 1 (
  echo Database setup failed. Check that MySQL is running and backend\.env has valid database credentials.
  pause
  exit /b 1
)
call npm start
set "EXIT_CODE=%ERRORLEVEL%"

if not "%EXIT_CODE%"=="0" (
  echo The backend stopped with exit code %EXIT_CODE%.
  pause
)

exit /b %EXIT_CODE%
