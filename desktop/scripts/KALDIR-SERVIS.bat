@echo off
chcp 65001 >nul
title BT Takip Servisini Kaldir

net session >nul 2>&1
if %errorLevel% neq 0 (
    echo Yonetici izni isteniyor...
    powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
    exit /b 0
)

sc stop "BTTakipAgent" >nul 2>&1
timeout /t 3 /nobreak >nul
sc delete "BTTakipAgent" >nul 2>&1
if exist "C:\ProgramData\Medicom\BT-Takip-Agent" rmdir /S /Q "C:\ProgramData\Medicom\BT-Takip-Agent"
echo BT Takip Arka Plan Servisi ve kurulum klasoru tamamen kaldirildi.
pause
