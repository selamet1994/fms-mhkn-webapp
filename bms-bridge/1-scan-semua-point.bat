@echo off
title FMS MHKN BMS Bridge - Scan Semua Point EBO
cd /d "%~dp0"
echo ====================================================
echo   FMS MHKN - Scan Semua Point EcoStruxure (Read-Only)
echo ====================================================
python fms_bms_bridge.py --discover
echo.
pause
