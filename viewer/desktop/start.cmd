@echo off
setlocal
cd /d "%~dp0"
where git >nul 2>nul || (echo Install Git for Windows first. & pause & exit /b 1)
where py >nul 2>nul || (echo Install Python 3.10 or newer with the Python Launcher first. & pause & exit /b 1)
py -3 -c "import sys; assert sys.version_info >= (3,10)" || (echo Python 3.10 or newer is required. & pause & exit /b 1)
set "LEAGUE_PY=%LOCALAPPDATA%\LeaguePublisher\venv\Scripts\python.exe"
if not exist "%LEAGUE_PY%" py -3 -m venv "%LOCALAPPDATA%\LeaguePublisher\venv"
"%LEAGUE_PY%" -c "from PIL import Image; assert hasattr(Image,'Resampling')" 2>nul || "%LEAGUE_PY%" -m pip install "Pillow>=10"
if errorlevel 1 goto failed
"%LEAGUE_PY%" -X utf8 publish.py
if not errorlevel 1 exit /b 0
:failed
pause
exit /b 1
