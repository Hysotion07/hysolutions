# Launch HY Solutions 2.1 locally from any checkout folder.
# Run from the repository root: .\start-dev.ps1
$ErrorActionPreference = 'Stop'
$backend = Join-Path $PSScriptRoot 'backend'
$frontend = Join-Path $PSScriptRoot 'frontend'
$envFile = Join-Path $backend '.env'
if (!(Test-Path (Join-Path $backend '.venv\Scripts\python.exe'))) { throw 'Create the backend .venv and install requirements-dev.txt first (see README.md).' }
if (!(Test-Path $envFile)) { throw 'Create backend/.env from .env.example using a separate development database and sandbox services.' }
if (!(Test-Path (Join-Path $frontend 'node_modules'))) { throw 'Run npm.cmd ci in frontend first (see README.md).' }
# Avoid running the local preview against production credentials or sending real emails/payments.
$config = @{}
Get-Content -LiteralPath $envFile | ForEach-Object {
    if ($_ -match '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$') {
        $config[$Matches[1]] = $Matches[2].Trim('"', "'")
    }
}
if ($config['APP_ENV'] -ne 'development' -or $config['CASHFREE_ENV'] -ne 'sandbox' -or $config['EMAIL_PROVIDER'] -ne 'console') {
    throw 'For local preview set APP_ENV=development, CASHFREE_ENV=sandbox and EMAIL_PROVIDER=console. Use a separate development database.'
}
if ($config['ENABLE_EMAIL_SCHEDULER_LOOP'] -ne 'false') { throw 'Set ENABLE_EMAIL_SCHEDULER_LOOP=false for local development.' }
if ($config['DATABASE_BACKEND'] -notin @('firestore','mongodb')) { throw 'Set DATABASE_BACKEND explicitly to firestore or mongodb and use a development database.' }
if ($config['DATABASE_BACKEND'] -eq 'firestore' -and (!$config['FIREBASE_PROJECT_ID'] -or $config['FIREBASE_PROJECT_ID'] -eq 'hysolutions07-a9b17')) {
    throw 'Set FIREBASE_PROJECT_ID to a separate development project before launching locally.'
}
Write-Host 'Starting HY Solutions 2.1 API on http://127.0.0.1:8000' -ForegroundColor Cyan
Start-Process powershell -WorkingDirectory $backend -ArgumentList '-NoExit','-Command','& .\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000'
Write-Host 'Starting HY Solutions 2.1 frontend on http://localhost:5173' -ForegroundColor Cyan
Start-Process powershell -WorkingDirectory $frontend -ArgumentList '-NoExit','-Command','npm.cmd run dev'
