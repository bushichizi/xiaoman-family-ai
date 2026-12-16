Set-Location (Join-Path $PSScriptRoot '..')
node src/family/manage.js @args
exit $LASTEXITCODE
