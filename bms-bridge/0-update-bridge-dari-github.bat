@echo off
title FMS MHKN BMS Bridge - Update dari GitHub
cd /d "%~dp0"
echo ============================================================
echo   FMS MHKN - Update Bridge BMS dari GitHub (sekali klik)
echo   Mengunduh fms_bms_bridge.py terbaru, scan ulang semua
echo   sistem (Chiller, Elektrikal, AHU/FCU, MEP, dll),
echo   tes kirim 1x, lalu menjalankan bridge lagi.
echo   config.json TIDAK diubah.
echo ============================================================
echo.

if not exist "config.json" (
  echo [ERROR] config.json tidak ditemukan di folder ini.
  echo Letakkan file ini di folder bridge yang sama dengan config.json,
  echo lalu jalankan lagi.
  pause
  exit /b 1
)

where python >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Python tidak ditemukan. Install Python 3 dulu dari python.org.
  pause
  exit /b 1
)

echo PENTING: tutup dulu jendela "3-jalankan-bridge" kalau sedang terbuka.
echo Bridge autostart akan dihentikan sementara oleh file ini.
pause

echo.
echo [1/6] Menghentikan bridge autostart bila berjalan...
schtasks /end /tn "FMS_MHKN_BMS_Bridge" >nul 2>&1

echo [2/6] Mengunduh fms_bms_bridge.py terbaru dari GitHub...
set "URL=https://raw.githubusercontent.com/selamet1994/fms-mhkn-webapp/main/bms-bridge/fms_bms_bridge.py"
powershell -NoProfile -Command "[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; Invoke-WebRequest -Uri '%URL%' -OutFile 'fms_bms_bridge.py.baru' -UseBasicParsing"
if errorlevel 1 (
  echo [INFO] PowerShell gagal, mencoba curl...
  curl.exe -L --fail -o "fms_bms_bridge.py.baru" "%URL%"
)
if not exist "fms_bms_bridge.py.baru" goto unduh_gagal

echo [3/6] Memeriksa file hasil unduhan...
findstr /c:"select_balanced" "fms_bms_bridge.py.baru" >nul
if errorlevel 1 goto unduh_gagal
python -m py_compile "fms_bms_bridge.py.baru"
if errorlevel 1 goto unduh_gagal
echo       File valid dan berisi seleksi seimbang antar sistem.

echo [4/6] Backup versi lama lalu pasang versi baru...
for /f %%i in ('powershell -NoProfile -Command "Get-Date -Format yyyyMMdd-HHmm"') do set "STAMP=%%i"
if exist "fms_bms_bridge.py" copy /y "fms_bms_bridge.py" "fms_bms_bridge.py.bak-%STAMP%" >nul
if exist "bms_points.json" copy /y "bms_points.json" "bms_points.json.bak-%STAMP%" >nul
move /y "fms_bms_bridge.py.baru" "fms_bms_bridge.py" >nul
echo       Backup tersimpan dengan akhiran .bak-%STAMP%

echo.
echo [5/6] Scan ulang semua point EBO (semua sistem, bukan hanya PM2200)...
echo ------------------------------------------------------------
python fms_bms_bridge.py --discover
if errorlevel 1 goto scan_gagal
echo ------------------------------------------------------------

echo.
echo [6/6] Tes kirim 1x ke webapp...
echo ------------------------------------------------------------
python fms_bms_bridge.py --once
echo ------------------------------------------------------------
echo Perhatikan rincian jumlah point per sistem di atas:
echo harus muncul Chiller, Elektrikal, AHU/FCU, MEP, dll.
echo Kalau hanya Elektrikal/PM2200, kirimkan log ini ke Muse.

echo.
schtasks /query /tn "FMS_MHKN_BMS_Bridge" >nul 2>&1
if errorlevel 1 (
  echo [SELESAI] Bridge belum dipasang autostart.
  echo Jalankan 3-jalankan-bridge.bat untuk memulai live sync,
  echo atau 4-pasang-autostart-windows.bat agar otomatis tiap PC menyala.
) else (
  schtasks /run /tn "FMS_MHKN_BMS_Bridge"
  echo [SELESAI] Bridge autostart sudah dijalankan lagi.
)
echo Buka Live BMS di webapp, tampilan Status Peralatan harus
echo terpisah per Chiller, Elektrikal, AHU/FCU, dan MEP.
pause
exit /b 0

:unduh_gagal
echo.
echo [GAGAL] Unduhan dari GitHub tidak valid. File lama TIDAK diubah.
echo Cek koneksi internet PC ini, lalu jalankan file ini lagi.
if exist "fms_bms_bridge.py.baru" del "fms_bms_bridge.py.baru"
schtasks /run /tn "FMS_MHKN_BMS_Bridge" >nul 2>&1
pause
exit /b 1

:scan_gagal
echo.
echo [GAGAL] Scan point gagal. Versi baru sudah terpasang,
echo backup lama ada dengan akhiran .bak-%STAMP%
echo Kirimkan log di atas ke Muse untuk dibantu cek config.json-nya.
pause
exit /b 1
