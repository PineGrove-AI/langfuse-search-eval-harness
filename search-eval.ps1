# Run the search evaluation CLI in a one-off container: .\search-eval.ps1 <command> [options]
# Rebuilds the image first, so changes to harness/ always take effect.
Set-Location $PSScriptRoot
docker compose run --rm --build --quiet-build harness @args
exit $LASTEXITCODE
