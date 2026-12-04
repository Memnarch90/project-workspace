@echo off
cd /d "%~dp0"
node portable-control.mjs open
if errorlevel 1 pause
