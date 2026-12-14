@echo off
cd /d "%~dp0"
echo Sky Tilt server: http://127.0.0.1:8001/plane-game.html
echo Keep this window open while playing.
where py >nul 2>nul
if errorlevel 1 goto usepython
py -m http.server 8001 --bind 127.0.0.1
goto end
:usepython
where python >nul 2>nul
if errorlevel 1 goto missingpython
python -m http.server 8001 --bind 127.0.0.1
goto end
:missingpython
echo Python was not found. Install Python 3, then run this file again.
pause
:end
