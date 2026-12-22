$ErrorActionPreference = 'Stop'

$marketplaceName = 'followup-pinboard-local'
$pluginSelector = 'followup-pinboard@followup-pinboard-local'
$repoRoot = $PSScriptRoot

function Find-Codex {
    $package = Get-AppxPackage -Name OpenAI.Codex -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($package) {
        $candidate = Join-Path $package.InstallLocation 'app\resources\codex.exe'
        if (Test-Path -LiteralPath $candidate -PathType Leaf) {
            return $candidate
        }
    }

    $command = Get-Command codex.exe -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($command) {
        return $command.Source
    }

    throw 'Codex was not found. Install or update the Windows Codex/ChatGPT app first.'
}

function Invoke-Codex {
    param([Parameter(Mandatory = $true)][string[]]$Arguments)
    $output = & $codex @Arguments 2>&1
    $exitCode = $LASTEXITCODE
    return @{ Code = $exitCode; Output = ($output | Out-String).Trim() }
}

$required = @(
    (Join-Path $repoRoot '.agents\plugins\marketplace.json'),
    (Join-Path $repoRoot 'plugins\followup-pinboard\plugin.json'),
    (Join-Path $repoRoot 'plugins\followup-pinboard\mcp.json'),
    (Join-Path $repoRoot 'plugins\followup-pinboard\run.ps1'),
    (Join-Path $repoRoot 'plugins\followup-pinboard\server.cjs'),
    (Join-Path $repoRoot 'plugins\followup-pinboard\panel.html')
)
foreach ($path in $required) {
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) {
        throw "Plugin file is missing: $path"
    }
}

$codex = Find-Codex
$dataRoot = Join-Path $env:LOCALAPPDATA 'FollowupPinboard'
$installRoot = Join-Path $dataRoot 'marketplace'
New-Item -ItemType Directory -Path $installRoot -Force | Out-Null

Copy-Item -LiteralPath (Join-Path $repoRoot '.agents') -Destination $installRoot -Recurse -Force
Copy-Item -LiteralPath (Join-Path $repoRoot 'plugins') -Destination $installRoot -Recurse -Force
Copy-Item -LiteralPath (Join-Path $repoRoot 'LICENSE') -Destination $installRoot -Force

$listed = Invoke-Codex -Arguments @('plugin', 'marketplace', 'list')
if ($listed.Output -match [regex]::Escape($marketplaceName)) {
    $null = Invoke-Codex -Arguments @('plugin', 'remove', $pluginSelector)
    $null = Invoke-Codex -Arguments @('plugin', 'marketplace', 'remove', $marketplaceName)
}

$added = Invoke-Codex -Arguments @('plugin', 'marketplace', 'add', $installRoot)
if ($added.Code -ne 0) {
    throw "Could not register the plugin marketplace:`n$($added.Output)"
}
$installed = Invoke-Codex -Arguments @(
    'plugin', 'add', $pluginSelector, '--marketplace', $marketplaceName
)
if ($installed.Code -ne 0) {
    throw "Could not install Followup Pinboard:`n$($installed.Output)"
}

Write-Host 'Followup Pinboard is installed.'
Write-Host "Marketplace files: $installRoot"
Write-Host 'Fully quit and reopen Codex/ChatGPT, then open a saved local chat.'
Write-Host 'Pin "Followup Pinboard" from Show tabs or open it from the right sidebar.'
