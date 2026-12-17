@echo off
cd /d "%~dp0"
if not exist voice-runtime\package\espeak-ng.data node install-voice.mjs
if errorlevel 1 exit /b 1
node studio-local.mjs
