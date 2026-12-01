@echo off
chcp 65001 >nul
title BT Takip Arka Plan Servisi Kurulumu

net session >nul 2>&1
if %errorLevel% neq 0 (
    echo [HATA] Bu kurulum dosyasini sag tiklayip "Yonetici olarak calistir" secenegi ile acin.
    pause
    exit /b 1
)

set "INSTALL_DIR=C:\ProgramData\Medicom\BT-Takip-Agent"
set "SERVICE_NAME=BTTakipAgent"
set "SRC_DIR=%~dp0"

echo [1/4] Eski servis durduruluyor (varsa)...
sc stop "%SERVICE_NAME%" >nul 2>&1
timeout /t 2 /nobreak >nul
sc delete "%SERVICE_NAME%" >nul 2>&1
timeout /t 1 /nobreak >nul

echo [2/4] Dosyalar %INSTALL_DIR% klasorune kopyalaniyor...
if not exist "%INSTALL_DIR%" mkdir "%INSTALL_DIR%"
copy /Y "%SRC_DIR%Agent.Service.exe" "%INSTALL_DIR%\Agent.Service.exe" >nul
if exist "%SRC_DIR%agent-config.json" (
    copy /Y "%SRC_DIR%agent-config.json" "%INSTALL_DIR%\agent-config.json" >nul
    echo     - agent-config.json kopyalandi.
) else (
    echo     - UYARI: Bu klasorde agent-config.json bulunamadi. Varsayilan ayarlar kullanilacak.
)
if exist "%SRC_DIR%appsettings.json" copy /Y "%SRC_DIR%appsettings.json" "%INSTALL_DIR%\appsettings.json" >nul

echo [3/4] Windows Servisi kaydediliyor (%SERVICE_NAME%)...
sc create "%SERVICE_NAME%" binPath= "\"%INSTALL_DIR%\Agent.Service.exe\"" start= auto DisplayName= "BT Takip Envanter Ajani" >nul
sc description "%SERVICE_NAME%" "Medicom BT Takip arka plan envanter ve telemetri ajani." >nul
sc failure "%SERVICE_NAME%" reset= 86400 actions= restart/5000/restart/10000/restart/30000 >nul

echo [4/4] Servis baslatiliyor...
sc start "%SERVICE_NAME%" >nul

echo.
echo ================================================================
echo  KURULUM TAMAMLANDI!
echo  Ajan artik Windows Servisi olarak arka planda surekli calisir.
echo  Bilgisayar yeniden baslasa da otomatik olarak panele baglanir.
echo ================================================================
pause
