@echo off
setlocal DisableDelayedExpansion
chcp 65001 >nul
pushd "%~dp0" || exit /b 1
where node.exe >nul 2>nul
if errorlevel 1 (
  echo 需要安装 Node.js 20 或更新版。
  pause
  exit /b 1
)
if "%~1"=="" (
  node.exe "%~dp0analyze.cjs" "@ARK"
) else (
  node.exe "%~dp0analyze.cjs" "%~f1"
)
set "studio_code=%errorlevel%"
popd
pause
exit /b %studio_code%
