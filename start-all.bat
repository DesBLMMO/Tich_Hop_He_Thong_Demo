@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist ".env" copy ".env.example" ".env" >nul
echo Khởi động Academic API (:3001), Finance API (:3002) và Portal (:3000)...
npm.cmd start
pause
