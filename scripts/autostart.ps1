$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$port = 18745
if ($env:XM_WEB_PORT) { $port = [int]$env:XM_WEB_PORT }
$origin = "http://127.0.0.1:$port"
$headers = @{ Origin=$origin; 'X-Xiaoman'='1' }
function Get-Manager {
  try {
    return Invoke-RestMethod ($origin + '/api') -Method Post -Headers $headers -ContentType 'application/json' -Body '{"action":"status"}' -TimeoutSec 3
  } catch { return $null }
}
$manager = Get-Manager
if (!$manager) {
  $node = Join-Path $root 'runtime\node.exe'
  if (!(Test-Path $node)) {
    $found = Get-Command node -ErrorAction SilentlyContinue
    if ($found) { $node = $found.Source } else { $node = $null }
  }
  if (!$node) { exit 1 }
  Start-Process -FilePath $node -ArgumentList @('src/web/server.js','--open') -WorkingDirectory $root
  for ($i=0; $i -lt 45 -and !$manager; $i++) {
    Start-Sleep -Seconds 2
    $manager = Get-Manager
  }
}
if (!$manager) { exit 1 }
if ($manager.running -or $manager.scanning) { exit 0 }
if (!$manager.stopped) { exit 0 }
if ($manager.count -gt 0 -and $manager.key) {
  $workers = @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like '*src*start.js run*' })
  if ($workers.Count -gt 0) { exit 0 }
  $json = @{ action='start' } | ConvertTo-Json -Compress
  Invoke-RestMethod ($origin + '/api') -Method Post -Headers $headers -ContentType 'application/json' -Body $json -TimeoutSec 8 | Out-Null
}
