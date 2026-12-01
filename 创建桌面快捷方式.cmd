@echo off
setlocal DisableDelayedExpansion
chcp 65001 >nul
cd /d "%~dp0" || exit /b 1
set "SOURCE_LAUNCH="
set "RAILWATCH_ENTRY=%~f0"
set "RAILWATCH_EXE=%~dp0RailWatch 12306.exe"
if not exist "%RAILWATCH_EXE%" set "RAILWATCH_EXE=%~dp0release\win-unpacked\RailWatch 12306.exe"
if exist "%RAILWATCH_EXE%" goto ready
if not exist "node_modules\electron\dist\electron.exe" goto missing
if not exist ".venv\Scripts\python.exe" goto missing
if not exist "dist-electron\main.js" goto missing
if not exist "dist\index.html" goto missing
set "RAILWATCH_EXE=%~dp0node_modules\electron\dist\electron.exe"
set "RAILWATCH_PYTHON=%~dp0.venv\Scripts\python.exe"
set "ELECTRON_RUN_AS_NODE="
set "SOURCE_LAUNCH=1"
:ready
if /i "%~1"=="--launch" goto launch
powershell.exe -NoProfile -Command "$sh = New-Object -ComObject WScript.Shell; $lnk = $sh.CreateShortcut((Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) '12306 智能抢票.lnk')); $lnk.TargetPath = $env:RAILWATCH_ENTRY; $lnk.Arguments = '--launch'; $lnk.WorkingDirectory = (Get-Location).Path; $lnk.WindowStyle = 7; $icon = Join-Path (Get-Location).Path 'assets\images\icon.ico'; if (!(Test-Path -LiteralPath $icon)) { $icon = $env:RAILWATCH_EXE }; $lnk.IconLocation = $icon + ',0'; $lnk.Save()"
if errorlevel 1 goto failed
echo 已创建桌面入口「12306 智能抢票」。
exit /b 0
:launch
if defined SOURCE_LAUNCH (
  start "" "%RAILWATCH_EXE%" .
) else (
  start "" "%RAILWATCH_EXE%"
)
exit /b %errorlevel%
:missing
echo 未找到可运行的程序。请先安装 Windows 安装包；使用源码时，请先安装依赖并完成构建。
pause
exit /b 1
:failed
echo 桌面入口创建失败，请确认桌面目录可写。
pause
exit /b 1
