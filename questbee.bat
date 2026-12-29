@echo off
rem Questbee on Windows. In this folder:  questbee <command>     (PowerShell: .\questbee <command>)
rem First time? Double-click install.bat instead.
setlocal
cd /d "%~dp0"

set "PY="
py -3 -c "import sys" >nul 2>&1 && set "PY=py -3"
if defined PY goto run
python -c "import sys; sys.exit(sys.version_info[0] != 3)" >nul 2>&1 && set "PY=python"
if defined PY goto run

rem No Python on this computer: use a private copy, kept inside this folder.
set "UV_UNMANAGED_INSTALL=%~dp0.tools"
set "UV_PYTHON_INSTALL_DIR=%~dp0.tools\python"
set "UV_NO_CACHE=1"
if exist "%~dp0.tools\uv.exe" goto private
echo Getting a private copy of Python (once)...
powershell -NoProfile -ExecutionPolicy Bypass -Command "[Net.ServicePointManager]::SecurityProtocol='Tls12'; irm https://astral.sh/uv/install.ps1 | iex" >nul
if exist "%~dp0.tools\uv.exe" goto private
echo Could not download Python. Check your internet connection, or install it
echo from https://www.python.org/downloads/ and run this again.
exit /b 1
:private
set PY=".tools\uv.exe" run --quiet --no-project --managed-python --python 3.12

rem One line on purpose: an update replaces this file while it runs.
:run
%PY% questbee.py %* & call exit /b %%errorlevel%%
