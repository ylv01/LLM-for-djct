$ErrorActionPreference = 'Stop'
$projectRoot = $PSScriptRoot
$stateFile = Join-Path $projectRoot '.cache/runtime.json'
if (-not (Test-Path -LiteralPath $stateFile)) { Write-Output 'No local runtime record found.'; exit }
$state = Get-Content -LiteralPath $stateFile -Raw | ConvertFrom-Json
$expectedEntry = [System.IO.Path]::GetFullPath((Join-Path $projectRoot 'scripts/start-local.mjs'))
$running = Get-CimInstance Win32_Process -Filter "ProcessId = $($state.pid)" -ErrorAction SilentlyContinue
if (-not $running) { Write-Output 'The local service is already stopped.'; exit }
if ($running.Name -ne 'node.exe' -or $running.CommandLine -notlike "*$expectedEntry*") { throw 'Process identity mismatch. Nothing was stopped.' }
& taskkill.exe /PID $state.pid /T /F | Out-Null
Write-Output 'New AI platform local services stopped.'
