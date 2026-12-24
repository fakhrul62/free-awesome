@echo off
setlocal
cd /d "%~dp0"

where python >nul 2>nul
if errorlevel 1 (
  echo Python was not found. Install Python from python.org, then try again.
  pause
  exit /b 1
)

echo Keep this window open while you use the icon picker.
python serve.py --open
if errorlevel 1 pause
endlocal
