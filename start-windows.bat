@echo off
echo ===================================================
echo   SuperMart Operations Manager Console (Localhost)
echo ===================================================
if not exist "node_modules" (
  echo Installing dependencies...
  call npm install
)
echo Starting server on http://localhost:8080 ...
start "" "http://localhost:8080"
call npm start
pause
