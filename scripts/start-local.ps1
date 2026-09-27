param([switch]$DatabaseOnly)
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path $PSScriptRoot -Parent
$localDir = Join-Path $projectRoot '.local'
$pgBin = $env:HANDSLAB_PG_BIN
if (!$pgBin) {
    $pgCommand = Get-Command initdb.exe -ErrorAction SilentlyContinue
    if ($pgCommand) { $pgBin = Split-Path $pgCommand.Source }
    else { $pgBin = Get-ChildItem 'C:\Program Files\PostgreSQL\*\bin' -Directory -ErrorAction SilentlyContinue | Sort-Object FullName -Descending | Select-Object -First 1 -ExpandProperty FullName }
}
if (!$pgBin) { throw 'Install PostgreSQL or set HANDSLAB_PG_BIN to its bin directory.' }
$python = Join-Path $projectRoot 'backend\.venv\Scripts\python.exe'
if (!(Test-Path $python)) { throw 'Create backend/.venv and install backend/requirements.txt first.' }
New-Item -ItemType Directory -Force $localDir | Out-Null
$configPath = Join-Path $localDir 'database.json'
if (!(Test-Path $configPath)) {
    @{password=[guid]::NewGuid().ToString('N'); port=55432} | ConvertTo-Json | Set-Content $configPath -Encoding ascii
}
$config = Get-Content $configPath -Raw | ConvertFrom-Json
$dataDir = Join-Path $localDir 'postgres'
if (!(Test-Path (Join-Path $dataDir 'PG_VERSION'))) {
    $passwordFile = Join-Path $localDir 'init-password.txt'
    Set-Content $passwordFile $config.password -Encoding ascii
    try {
        & "$pgBin\initdb.exe" -D $dataDir -U handslab --auth=scram-sha-256 --encoding=UTF8 --locale=C --pwfile=$passwordFile
        if ($LASTEXITCODE) { throw 'PostgreSQL initialization failed.' }
    } finally { Remove-Item -LiteralPath $passwordFile -ErrorAction SilentlyContinue }
}
& "$pgBin\pg_ctl.exe" -D $dataDir status *> $null
if ($LASTEXITCODE) {
    & "$pgBin\pg_ctl.exe" -D $dataDir -l (Join-Path $localDir 'postgres.log') -o "-h 127.0.0.1 -p $($config.port)" -w start
    if ($LASTEXITCODE) { throw 'Could not start the project database. Check .local/postgres.log.' }
}
$env:PGPASSWORD = $config.password
try {
    foreach ($databaseName in @('handslab', 'handslab_test')) {
        $exists = & "$pgBin\psql.exe" -h 127.0.0.1 -p $config.port -U handslab -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='$databaseName'"
        if ($LASTEXITCODE) { throw 'Cannot connect to the project database.' }
        if ($exists -ne '1') {
            & "$pgBin\createdb.exe" -h 127.0.0.1 -p $config.port -U handslab $databaseName
            if ($LASTEXITCODE) { throw 'Database creation failed.' }
        }
    }
} finally { Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue }
$env:DATABASE_URL = "postgresql+psycopg://handslab:$($config.password)@127.0.0.1:$($config.port)/handslab"
$backendDir = Join-Path $projectRoot 'backend'
Push-Location $backendDir
try {
    & $python -m alembic upgrade head
    if ($LASTEXITCODE) { throw 'Database migration failed.' }
    & $python -m app.seed
    if ($LASTEXITCODE) { throw 'Catalog initialization failed.' }
} finally { Pop-Location }
if ($DatabaseOnly) { return }
function Wait-ServiceReady($url) {
    for ($i=0; $i -lt 40; $i++) {
        try { return Invoke-RestMethod $url -TimeoutSec 2 } catch { Start-Sleep -Milliseconds 500 }
    }
    throw "Service did not start: $url. See logs in .local."
}
if (!(Get-NetTCPConnection -State Listen -LocalPort 8000 -ErrorAction SilentlyContinue)) {
    Start-Process -FilePath $python -ArgumentList '-m','uvicorn','app.main:app','--host','127.0.0.1','--port','8000' -WorkingDirectory $backendDir -WindowStyle Hidden -RedirectStandardOutput (Join-Path $localDir 'api.log') -RedirectStandardError (Join-Path $localDir 'api-error.log')
}
$health = Wait-ServiceReady 'http://127.0.0.1:8000/health'
if ($health.status -ne 'ok') { throw 'Unexpected API on port 8000.' }
if (!(Test-Path (Join-Path $projectRoot 'node_modules'))) {
    Push-Location $projectRoot
    try { & npm.cmd ci; if ($LASTEXITCODE) { throw 'npm ci failed.' } } finally { Pop-Location }
}
if (!(Get-NetTCPConnection -State Listen -LocalPort 5173 -ErrorAction SilentlyContinue)) {
    Start-Process -FilePath (Get-Command node.exe).Source -ArgumentList 'node_modules/vite/bin/vite.js','--strictPort' -WorkingDirectory $projectRoot -WindowStyle Hidden -RedirectStandardOutput (Join-Path $localDir 'vite.log') -RedirectStandardError (Join-Path $localDir 'vite-error.log')
}
$catalog = Wait-ServiceReady 'http://127.0.0.1:5173/api/experiments'
if (!$catalog.Count) { throw 'Frontend proxy returned an empty catalog.' }
Write-Host 'HandsLab ready: http://127.0.0.1:5173'
Write-Host 'Project PostgreSQL: 127.0.0.1:55432; data and logs: .local/'
