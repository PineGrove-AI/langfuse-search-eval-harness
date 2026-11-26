# Run the test harness CLI in a one-off container: .\search-test.ps1 <command> [options]
# Rebuilds the image first, so changes to harness/ always take effect.
Set-Location $PSScriptRoot
docker compose run --rm --build --quiet-build harness @args
exit $LASTEXITCODE
