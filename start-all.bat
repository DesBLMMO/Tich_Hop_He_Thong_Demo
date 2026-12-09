@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist ".env" copy ".env.example" ".env" >nul
set ACADEMIC_URL=http://localhost:3001
set FINANCE_URL=http://localhost:3002
echo Khởi động Academic API (:3001), Finance API (:3002) và Portal (:3000) trên localhost...
npm.cmd start
pause
