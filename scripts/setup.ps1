$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')
node -e "const [a,b]=process.versions.node.split('.').map(Number); if(a<22 || (a===22 && b<16))process.exit(1)"
if ($LASTEXITCODE) { throw 'Node.js >=22.16 required' }
npm.cmd ci --ignore-scripts --no-audit --no-fund
if ($LASTEXITCODE) { throw 'npm ci failed' }
if (!(Test-Path .env)) { Copy-Item .env.example .env }
node src/start.js check
exit $LASTEXITCODE
