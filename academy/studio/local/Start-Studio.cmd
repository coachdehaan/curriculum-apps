@echo off
cd /d "%~dp0"
python Studio.py
if errorlevel 1 pause
