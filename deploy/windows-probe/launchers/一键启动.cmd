@echo off
setlocal
chcp 65001 >nul
pushd "%~dp0" || exit /b 1
set "NODE_OPTIONS="
set "NODE_PATH="
set "NODE_USE_ENV_PROXY="
set "DATABASE_URL="
if not exist "runtime\node.exe" goto missing
if not exist "deploy\windows-probe\cli.mjs" goto missing
"runtime\node.exe" "deploy\windows-probe\cli.mjs" start
set "rc=%errorlevel%"
goto finish
:missing
echo TripBook: Extract the entire ZIP to a local folder first.
set "rc=1"
:finish
popd
if not "%rc%"=="0" if not defined TRIPBOOK_PROBE_NO_OPEN pause
exit /b %rc%
