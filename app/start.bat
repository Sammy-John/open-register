@echo off
setlocal

REM Go to this script's directory
cd /d "%~dp0"

REM Start Node server in a new window (so this .bat can close)
start "Open Register" cmd /c node server.js

endlocal
