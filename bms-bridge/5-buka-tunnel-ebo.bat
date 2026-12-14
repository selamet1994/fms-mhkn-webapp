@echo off
title FMS MHKN - Tunnel Aman EBO 2.0 WebStation (Cloudflare)
cd /d "%~dp0"
echo ====================================================================
echo   FMS MHKN - Cloudflare Tunnel untuk EBO 2.0 WebStation
echo ====================================================================
echo.

where cloudflared >nul 2>&1
if errorlevel 1 (
    echo [INFO] cloudflared belum terpasang di PC ini.
    echo Jalankan perintah berikut di Command Prompt ^(Administrator^):
    echo.
    echo   winget install --id Cloudflare.cloudflared
    echo.
    echo Setelah selesai install, tutup jendela ini lalu buka lagi file ini.
    pause
    exit /b 1
)

if exist "cf_tunnel_token.txt" (
    set /p CF_TOKEN=<cf_tunnel_token.txt
    echo [OK] Menjalankan Named Tunnel permanen dari cf_tunnel_token.txt...
    cloudflared tunnel run --token %CF_TOKEN%
    pause
    exit /b 0
)

echo [MODE CEPAT / TES] Membuka tunnel sementara ke EBO WebStation lokal (http://127.0.0.1:80)...
echo Salin link https://xxxx.trycloudflare.com yang muncul di bawah, lalu tempel di:
echo   Admin Ops -^> Integrasi BMS -^> Link EBO 2.0 WebStation
echo.
echo CATATAN KEAMANAN:
echo - Untuk pemakaian permanen, buat Named Tunnel + Cloudflare Access ^(OTP Email^)
echo   di https://one.dash.cloudflare.com lalu simpan tokennya ke file cf_tunnel_token.txt
echo   di folder ini agar link tidak berubah-ubah dan terlindungi login email.
echo.
cloudflared tunnel --url http://127.0.0.1:80
pause
