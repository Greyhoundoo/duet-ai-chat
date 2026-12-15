@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

rem Prefer the standard Windows Python launcher (py -3) and verify that the
rem interpreter actually starts; otherwise fall back to python from PATH.
set "PY_CMD="
py -3 -c "import sys; sys.exit(0 if sys.version_info >= (3, 8) else 1)" >nul 2>nul
if not errorlevel 1 set "PY_CMD=py -3"
if not defined PY_CMD (
  python -c "import sys; sys.exit(0 if sys.version_info >= (3, 8) else 1)" >nul 2>nul
  if not errorlevel 1 set "PY_CMD=python"
)
if not defined PY_CMD (
  echo.
  echo Python 3.8+ not found. Install Python from python.org and run start-duet.bat again.
  echo.
  pause
  endlocal
  exit /b 1
)

if "%~1"=="" goto run_open
%PY_CMD% server.py %*
goto after_run

:run_open
%PY_CMD% server.py --open

:after_run
set "RC=%ERRORLEVEL%"
if not "%RC%"=="0" pause
endlocal & exit /b %RC%
