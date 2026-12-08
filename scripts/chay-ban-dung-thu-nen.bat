@echo off
rem Bat BAN DUNG THU chay nen, tu khoi dong lai khi dung. Mo http://localhost:8080 sau khoang 10 giay.
start "" /min powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0chay-ban-dung-thu-nen.ps1"
echo Da bat ban dung thu chay nen: http://localhost:8080
echo Dung han: chay scripts\dung-ban-dung-thu.ps1
timeout /t 5 >nul
