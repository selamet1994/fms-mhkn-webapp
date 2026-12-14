@echo off
title FMS MHKN BMS Bridge - Tes Kirim Sekali
cd /d "%~dp0"
echo ====================================================
echo   FMS MHKN - Tes Baca EBO ^& Kirim 1x ke Webapp
echo ====================================================
python fms_bms_bridge.py --once
echo.
pause
