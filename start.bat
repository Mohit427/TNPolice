@echo off
rem Sets up Cyber Patrol the first time, then starts it. Double-click to run.
cd /d "%~dp0"
if not exist .venv\ready (
  echo First run: installing. This takes a few minutes.
  py -3.12 -m venv .venv || py -3 -m venv .venv || goto :fail
  .venv\Scripts\python -m pip install -q -r requirements.txt || goto :fail
  .venv\Scripts\python -m playwright install chromium || goto :fail
  echo ok> .venv\ready
)
.venv\Scripts\python run.py %*
if errorlevel 1 goto :fail
exit /b 0
:fail
echo.
echo Cyber Patrol could not start. Read the message above.
pause
exit /b 1
