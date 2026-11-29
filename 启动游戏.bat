@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
title AI 学习游戏平台

echo.
echo  ============================================
echo    AI 学习游戏平台 · 一键启动
echo    飞机大战 / 知识展厅 / 题库工坊 / 联机跑酷 / 超级AI
echo  ============================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo  [错误] 没有找到 Node.js。
  echo  请先安装 Node.js 20 或更高版本：https://nodejs.org/
  echo  安装完成后重新双击本文件。
  pause
  exit /b 1
)

node -e "process.exit(parseInt(process.versions.node,10)<20?1:0)"
if errorlevel 1 (
  echo  [错误] Node.js 版本过低，需要 20 或更高版本。
  echo  当前版本：
  node -v
  pause
  exit /b 1
)

if not exist node_modules (
  echo  首次运行：正在安装依赖，请稍候……
  call npm install
  if errorlevel 1 (
    echo.
    echo  [错误] 依赖安装失败，请检查网络后重试。
    pause
    exit /b 1
  )
)

if not exist dist\plane\index.html goto :build
if not exist dist\plane\mediapipe\hands.js goto :build
if not exist dist\island\index.html goto :build
goto :built

:build
  echo  正在构建在线版与离线版，请稍候……
  call npm run build
  if errorlevel 1 (
    echo.
    echo  [错误] 构建失败，请把上面的报错发给老师。
    pause
    exit /b 1
  )

:built
echo.
echo  正在启动服务，浏览器打开下面地址即可：
echo    本机：      http://localhost:3000/
echo    联机跑酷：  http://localhost:3000/runner/
echo    超级AI：    http://localhost:3000/island/
echo.
echo  手机与老师电脑连同一个 Wi-Fi 后，使用服务启动时
echo  打印的局域网地址（或扫描二维码）进入跑酷。
echo  关闭服务：在本窗口按 Ctrl + C。
echo.

call npm start
pause