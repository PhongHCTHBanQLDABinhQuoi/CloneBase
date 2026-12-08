@echo off
chcp 65001 >nul
title BAN DUNG THU - He thong Quan tri - Dieu hanh
cd /d "%~dp0.."
rem Ban dung thu: du lieu rieng trong thu muc data-demo, chi mo tren chinh may nay (127.0.0.1)
set DATA_DIR=%~dp0..\data-demo
set HOST=127.0.0.1
set PORT=8080
echo Ban dung thu: http://localhost:8080
node server\index.js
pause
