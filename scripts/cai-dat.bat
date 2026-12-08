@echo off
chcp 65001 >nul
cd /d "%~dp0.."
where node >nul 2>nul || (echo Chua cai Node.js. Tai tai https://nodejs.org ^(ban 22.13 tro len^) & pause & exit /b 1)
node -e "const [a,b]=process.versions.node.split('.').map(Number); if(a<22||(a===22&&b<13)){console.error('Can Node.js 22.13 tro len, hien tai: '+process.versions.node);process.exit(1)}" || (pause & exit /b 1)
call npm install --omit=dev --no-audit --no-fund
echo.
echo Da cai dat xong. Chay scripts\khoi-dong.bat de khoi dong he thong.
