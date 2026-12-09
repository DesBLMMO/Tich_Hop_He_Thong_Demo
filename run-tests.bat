@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo Đang chạy 85 kịch bản kiểm thử Newman và xuất báo cáo HTML...
call npm.cmd test
echo.
echo Báo cáo HTML đã lưu tại: reports\newman-report.html
pause
