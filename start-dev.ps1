# Convenience script to start HY Solution 2.0 Backend & Frontend locally.
# Usage: .\start-dev.ps1

$ErrorActionPreference = "Stop"

Write-Host "Starting HY Solution 2.0 Backend (http://127.0.0.1:8000)..." -ForegroundColor Cyan
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location 'c:\HY_Solutions\backend'; .\.venv\Scripts\uvicorn.exe app.main:app --reload --host 127.0.0.1 --port 8000"

Write-Host "Starting HY Solution 2.0 Frontend (http://localhost:5173)..." -ForegroundColor Cyan
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location 'c:\HY_Solutions\frontend'; npm.cmd run dev"
