@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist "%~dp0Agent.Service.exe" (
    echo ================================================================
    echo [HATA] Agent.Service.exe bulunamadi!
    echo Lutfen once ZIP dosyasina sag tiklayip "Tumunu Ayikla" yapin,
    echo sonra cikan klasorun icindeki KURULUM-SERVIS.bat dosyasini calistirin.
    echo ================================================================
    pause
    exit /b 1
)
if not exist "%~dp0agent-config.json" (
    echo [UYARI] agent-config.json bu klasorde bulunamadi!
    echo ZIP dosyasini tam olarak cikardiginizdan emin olun.
)
"%~dp0Agent.Service.exe" --install
if errorlevel 1 (
    echo.
    echo [HATA] Kurulum hata kodu ile sonlandi: %ERRORLEVEL%
    pause
)
