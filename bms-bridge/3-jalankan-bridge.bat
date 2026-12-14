@echo off
title FMS MHKN BMS Bridge - Live Sync (Read-Only)
cd /d "%~dp0"
echo ====================================================
echo   FMS MHKN - Live BMS Sync (100%% Read-Only)
echo   Biarkan jendela ini terbuka atau pasang autostart
echo ====================================================
python fms_bms_bridge.py
echo.
pause
