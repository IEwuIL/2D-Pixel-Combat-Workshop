@echo off
chcp 65001 >nul
title FFRS 2D 战斗演出工坊
echo =========================================
echo   FFRS 2D 战斗演出工坊 (本地离线服务)
echo =========================================
echo.
if not exist node_modules (
  echo [1/2] 首次运行，正在安装本地依赖...
  call npm install
)
echo [2/2] 正在启动工坊服务：http://localhost:3000
start "" http://localhost:3000
call npm run dev
pause
