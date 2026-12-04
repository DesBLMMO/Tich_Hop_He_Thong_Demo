@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo Khởi động Portal (:3000) kết nối sang máy ảo VMware (192.168.174.128)...
npm.cmd run start:portal
pause
