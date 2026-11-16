#requires -Version 5.1
<#
.SYNOPSIS
Builds the Logseq harbor images and packages the skill and extension.

.DESCRIPTION
Builds localhost/logseq-sync, localhost/logseq-web and localhost/logseq-mcp from the logseq
checkout (HARBOR_LOGSEQ_SRC, default: the 'logseq' folder next to this repo). Then rebuilds
skills/logseq-harbor.zip from skills/logseq-harbor and runs the extension's build to write
extensions/logseq-harbor-connect/logseq-harbor-connect.mcpb.

HARBOR_RUNTIME (default: podman) and HARBOR_RUNTIME_ARGS select the container CLI, as in harbor.ps1.
Run harbor.ps1 up afterwards to start the stack.
#>
$ErrorActionPreference = 'Stop'

$root = $PSScriptRoot
$logseqSrc = if ($env:HARBOR_LOGSEQ_SRC) { $env:HARBOR_LOGSEQ_SRC } else { Join-Path (Split-Path $root -Parent) 'logseq' }
$runtime = if ($env:HARBOR_RUNTIME) { $env:HARBOR_RUNTIME } else { 'podman' }
$runtimeArgs = if ($env:HARBOR_RUNTIME_ARGS) { @($env:HARBOR_RUNTIME_ARGS -split ' ' | Where-Object { $_ }) } else { @() }

function Invoke-Rt {
    & $runtime @runtimeArgs @args
    if ($LASTEXITCODE -ne 0) { throw "$runtime $($args -join ' ') failed (exit $LASTEXITCODE)" }
}

function Build-SkillZip {
    Add-Type -AssemblyName System.IO.Compression
    Add-Type -AssemblyName System.IO.Compression.FileSystem

    $skillDir = Join-Path $root 'skills\logseq-harbor'
    $zipPath = Join-Path $root 'skills\logseq-harbor.zip'
    $tempPath = "$zipPath.tmp"
    if (Test-Path -LiteralPath $tempPath) { Remove-Item -LiteralPath $tempPath }

    $archive = [System.IO.Compression.ZipFile]::Open($tempPath, 'Create')
    try {
        foreach ($file in Get-ChildItem -LiteralPath $skillDir -Recurse -File) {
            $entryName = $file.FullName.Substring($skillDir.Length).TrimStart('\', '/') -replace '\\', '/'
            [void][System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $file.FullName, $entryName, 'Optimal')
        }
    } finally {
        $archive.Dispose()
    }
    Move-Item -LiteralPath $tempPath -Destination $zipPath -Force
    Write-Host "Created $zipPath"
}

if (-not (Test-Path -LiteralPath $logseqSrc)) {
    throw "logseq source not found at $logseqSrc (set HARBOR_LOGSEQ_SRC)"
}

$builds = @(
    @{ Image = 'localhost/logseq-sync:latest'; Context = Join-Path $root 'sync' },
    @{ Image = 'localhost/logseq-web:latest'; Context = Join-Path $root 'web' },
    @{ Image = 'localhost/logseq-mcp:latest'; Context = Join-Path $root 'mcp' }
)
foreach ($build in $builds) {
    Invoke-Rt build --network host --build-context "logseq=$logseqSrc" -t $build.Image $build.Context
}

Build-SkillZip

& (Join-Path $root 'extensions\logseq-harbor-connect\build.ps1')
if ($LASTEXITCODE -ne 0) { throw "extension build failed (exit $LASTEXITCODE)" }
