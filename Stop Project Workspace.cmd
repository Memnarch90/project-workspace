@echo off
cd /d "%~dp0"
node portable-control.mjs stop
if errorlevel 1 pause
