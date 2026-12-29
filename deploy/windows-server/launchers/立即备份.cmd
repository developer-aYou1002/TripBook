@echo off
setlocal
chcp 65001 >nul
pushd "%~dp0" || exit /b 1
set "NODE_OPTIONS="
set "NODE_PATH="
set "NODE_USE_ENV_PROXY="
set "DATABASE_URL="
set "NODE_EXTRA_CA_CERTS="
set "NODE_TLS_REJECT_UNAUTHORIZED="
set "PGPASSWORD="
set "PGSERVICE="
if not exist "runtime\node.exe" goto missing
if not exist "deploy\windows-server\cli.mjs" goto missing
"runtime\node.exe" "deploy\windows-server\cli.mjs" backup
set "rc=%errorlevel%"
goto finish
:missing
echo TripBook: Extract the entire ZIP to a local folder first.
set "rc=1"
:finish
popd
if "%rc%"=="0" if not defined TRIPBOOK_NO_OPEN pause
if not "%rc%"=="0" if not defined TRIPBOOK_NO_OPEN pause
exit /b %rc%
