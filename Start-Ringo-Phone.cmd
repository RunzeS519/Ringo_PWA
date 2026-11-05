@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start-preview.ps1" -Lan -Port 5182
if errorlevel 1 (
    echo Phone preview could not start. See the message above.
    pause
    exit /b 1
)
echo Connect your phone to the same Wi-Fi and open the Phone preview address above.
pause
endlocal
