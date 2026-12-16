Set-Location (Join-Path $PSScriptRoot '..')
node src/start.js @args
exit $LASTEXITCODE
