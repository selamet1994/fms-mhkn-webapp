@echo off
title FMS MHKN BMS Bridge - Pasang Autostart Windows
cd /d "%~dp0"
echo ====================================================
echo   Memasang Windows Task Scheduler: FMS_MHKN_BMS_Bridge
echo   (Otomatis berjalan di background setiap PC menyala)
echo ====================================================
for /f "delims=" %%i in ('where pythonw 2^>nul') do set PYTHONW=%%i
if "%PYTHONW%"=="" (
  for /f "delims=" %%i in ('where python 2^>nul') do set PYTHONW=%%i
)
if "%PYTHONW%"=="" (
  echo [ERROR] Python tidak ditemukan. Install Python 3 dulu dari python.org.
  pause
  exit /b 1
)
set SCRIPT=%~dp0fms_bms_bridge.py
schtasks /create /tn "FMS_MHKN_BMS_Bridge" /tr "\"%PYTHONW%\" \"%SCRIPT%\"" /sc onlogon /rl limited /f
if %errorlevel%==0 (
  echo.
  echo [SUKSES] Autostart berhasil dipasang!
  echo Untuk memulai sekarang tanpa restart PC:
  schtasks /run /tn "FMS_MHKN_BMS_Bridge"
) else (
  echo [GAGAL] Coba klik kanan file ini lalu pilih "Run as administrator".
)
echo.
pause
