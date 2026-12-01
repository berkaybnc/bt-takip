@echo off
chcp 65001 >nul
title BT Takip Arka Plan Servisi Kurulumu

net session >nul 2>&1
if %errorLevel% neq 0 (
    echo Yonetici izni isteniyor...
    powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
    exit /b 0
)

set "INSTALL_DIR=C:\ProgramData\Medicom\BT-Takip-Agent"
set "SERVICE_NAME=BTTakipAgent"
set "SRC_DIR=%~dp0"

if not exist "%SRC_DIR%Agent.Service.exe" (
    echo.
    echo [HATA] Agent.Service.exe bulunamadi!
    echo Lutfen once indirdiginiz ZIP dosyasina sag tiklayip "Tumunu Ayikla" ile
    echo bir klasore cikartin, ardindan o klasordeki KURULUM-SERVIS.bat dosyasini calistirin.
    echo.
    pause
    exit /b 1
)

echo [1/4] Eski servis durduruluyor (varsa)...
sc stop "%SERVICE_NAME%" >nul 2>&1
timeout /t 2 /nobreak >nul
sc delete "%SERVICE_NAME%" >nul 2>&1
timeout /t 1 /nobreak >nul

echo [2/4] Dosyalar %INSTALL_DIR% klasorune kopyalaniyor...
if not exist "%INSTALL_DIR%" mkdir "%INSTALL_DIR%"
copy /Y "%SRC_DIR%Agent.Service.exe" "%INSTALL_DIR%\Agent.Service.exe"
if %errorLevel% neq 0 (
    echo [HATA] Agent.Service.exe kopyalanamadi! Antivirus veya dosya kilidi olabilir.
    pause
    exit /b 1
)
if exist "%SRC_DIR%agent-config.json" (
    copy /Y "%SRC_DIR%agent-config.json" "%INSTALL_DIR%\agent-config.json" >nul
    echo     - agent-config.json kopyalandi.
) else (
    echo     - UYARI: Bu klasorde agent-config.json bulunamadi. Varsayilan ayarlar kullanilacak.
)
if exist "%SRC_DIR%appsettings.json" copy /Y "%SRC_DIR%appsettings.json" "%INSTALL_DIR%\appsettings.json" >nul

echo [3/4] Windows Servisi kaydediliyor (%SERVICE_NAME%)...
sc create "%SERVICE_NAME%" binPath= "\"%INSTALL_DIR%\Agent.Service.exe\"" start= auto DisplayName= "BT Takip Envanter Ajani"
if %errorLevel% neq 0 (
    echo [HATA] Windows Servisi olusturulamadi!
    pause
    exit /b 1
)
sc description "%SERVICE_NAME%" "Medicom BT Takip arka plan envanter ve telemetri ajani." >nul
sc failure "%SERVICE_NAME%" reset= 86400 actions= restart/5000/restart/10000/restart/30000 >nul

echo [4/4] Servis baslatiliyor...
sc start "%SERVICE_NAME%"
if %errorLevel% neq 0 (
    echo [HATA] Servis baslatilamadi! Windows Olay Goruntuleyici (Event Viewer) kontrol edin.
    pause
    exit /b 1
)
timeout /t 4 /nobreak >nul
sc query "%SERVICE_NAME%" | findstr /I "STATE"
if exist "%INSTALL_DIR%\agent.log" (
    echo.
    echo --- Ajan Baglanti Gunlugu (%INSTALL_DIR%\agent.log) ---
    powershell -NoProfile -Command "Get-Content -Path '%INSTALL_DIR%\agent.log' -Tail 8"
    echo ---------------------------------------------------------
)

echo.
echo ================================================================
echo  KURULUM TAMAMLANDI!
echo  Ajan artik Windows Servisi olarak arka planda surekli calisir.
echo  Bilgisayar yeniden baslasa da otomatik olarak panele baglanir.
echo ================================================================
pause
