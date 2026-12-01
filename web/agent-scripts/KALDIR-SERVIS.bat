@echo off
chcp 65001 >nul
title BT Takip Servisini Kaldir

net session >nul 2>&1
if %errorLevel% neq 0 (
    echo [HATA] Bu dosyayi sag tiklayip "Yonetici olarak calistir" ile acin.
    pause
    exit /b 1
)

sc stop "BTTakipAgent" >nul 2>&1
timeout /t 2 /nobreak >nul
sc delete "BTTakipAgent" >nul 2>&1
echo BT Takip Arka Plan Servisi kaldirildi.
pause
