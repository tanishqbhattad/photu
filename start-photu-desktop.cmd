@echo off
setlocal
cd /d "%~dp0"
echo Starting Photu Desktop...
echo Portable data will be stored in: %~dp0data
node desktop-server.mjs
