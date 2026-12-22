$ErrorActionPreference = 'Stop'

$package = Get-AppxPackage -Name OpenAI.Codex -ErrorAction SilentlyContinue | Select-Object -First 1
if ($package) {
    $codex = Join-Path $package.InstallLocation 'app\resources\codex.exe'
} else {
    $command = Get-Command codex.exe -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($command) { $codex = $command.Source }
}

if (-not $codex -or -not (Test-Path -LiteralPath $codex -PathType Leaf)) {
    throw 'Codex was not found.'
}

& $codex plugin remove 'followup-pinboard@followup-pinboard-local'
& $codex plugin marketplace remove 'followup-pinboard-local'

Write-Host 'The Followup Pinboard plugin was removed.'
Write-Host "The card database is kept at: $(Join-Path $env:LOCALAPPDATA 'FollowupPinboard')"
