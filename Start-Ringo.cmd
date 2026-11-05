@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start-preview.ps1"
if errorlevel 1 (
    echo Ringo preview could not start. See the message above.
    pause
    exit /b 1
)
if /I "%~1"=="--no-browser" exit /b 0
start "" "http://127.0.0.1:5181/"
endlocal
