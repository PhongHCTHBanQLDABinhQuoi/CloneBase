@echo off
rem Sao chep thu muc sao luu sang o mang / o cung ngoai.
rem Cach dung: sao-luu-ra-o-ngoai.bat "\\may-luu-tru\QTDH"   (hoac "E:\SaoLuu\QTDH")
chcp 65001 >nul
cd /d "%~dp0.."
if "%~1"=="" ( echo Thieu duong dan dich. Vi du: sao-luu-ra-o-ngoai.bat "E:\SaoLuu\QTDH" & exit /b 1 )
robocopy "data\backups" "%~1" /E /XO /R:2 /W:5 /NP /LOG+:"data\logs\sao-luu-ngoai.log"
if %ERRORLEVEL% GEQ 8 ( echo Sao chep loi, xem data\logs\sao-luu-ngoai.log & exit /b 1 )
echo Da sao chep ban sao luu sang %~1
