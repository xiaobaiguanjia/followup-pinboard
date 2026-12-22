$ErrorActionPreference = 'Stop'

function Find-BundledNode {
    if ($env:FOLLOWUP_PINBOARD_NODE -and (Test-Path -LiteralPath $env:FOLLOWUP_PINBOARD_NODE -PathType Leaf)) {
        return $env:FOLLOWUP_PINBOARD_NODE
    }

    $package = Get-AppxPackage -Name OpenAI.Codex -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($package) {
        $candidate = Join-Path $package.InstallLocation 'app\resources\cua_node\bin\node.exe'
        if (Test-Path -LiteralPath $candidate -PathType Leaf) {
            return $candidate
        }
    }

    $command = Get-Command node.exe -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($command) {
        return $command.Source
    }

    throw 'Node.js was not found. Install or update the Windows Codex/ChatGPT app first.'
}

$node = Find-BundledNode
& $node (Join-Path $PSScriptRoot 'server.cjs')
exit $LASTEXITCODE
