$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path $PSScriptRoot -Parent
& "$PSScriptRoot\start-local.ps1" -DatabaseOnly
$config = Get-Content (Join-Path $projectRoot '.local/database.json') -Raw | ConvertFrom-Json
$env:DATABASE_URL = "postgresql+psycopg://handslab:$($config.password)@127.0.0.1:$($config.port)/handslab_test"
$env:TEST_DATABASE_URL = $env:DATABASE_URL
Push-Location (Join-Path $projectRoot 'backend')
try {
    & '.venv/Scripts/python.exe' -m alembic upgrade head
    if ($LASTEXITCODE) { throw 'Test database migration failed.' }
    & '.venv/Scripts/python.exe' -m pytest -q
    if ($LASTEXITCODE) { throw 'API tests failed.' }
    & '.venv/Scripts/python.exe' -m alembic check
    if ($LASTEXITCODE) { throw 'Database schema differs from models.' }
} finally { Pop-Location }
