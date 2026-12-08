@echo off
chcp 65001 >nul
title He thong Quan tri - Dieu hanh
cd /d "%~dp0.."
where node >nul 2>nul || (echo Chua cai Node.js. Tai tai https://nodejs.org ^(ban 22.13 tro len^) & pause & exit /b 1)
if not exist node_modules\express ( echo Chua cai thu vien, dang chay cai-dat... & call "%~dp0cai-dat.bat" )
if not exist data\logs mkdir data\logs
node server\index.js
pause
