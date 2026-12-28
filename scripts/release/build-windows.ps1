# Run from the workspace root on a clean Windows Actions runner.
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
./scripts/release/enter-msvc.ps1

function Measure-BuildStage([string]$Name, [scriptblock]$Command) {
    Write-Host "::group::$Name"
    $timer = [Diagnostics.Stopwatch]::StartNew()
    try {
        & $Command
        if ($LASTEXITCODE -ne 0) { throw "$Name failed ($LASTEXITCODE)" }
    } finally {
        $seconds = [Math]::Round($timer.Elapsed.TotalSeconds, 1)
        Write-Host "::endgroup::"
        Write-Host "$Name took $seconds s"
        "| $Name | $seconds |" >> $env:GITHUB_STEP_SUMMARY
    }
}

@"
### Windows x64
| Stage | Seconds |
| --- | ---: |
"@ >> $env:GITHUB_STEP_SUMMARY
Measure-BuildStage 'Dictionary' { pnpm dictionary:stage }
Measure-BuildStage 'PDFium' { pnpm pdfium:stage }
Measure-BuildStage 'OCR' { pnpm ocr:stage }
Measure-BuildStage 'ACP adapters' { pnpm adapters:stage }
Measure-BuildStage 'Frontend' { pnpm build }

$config = @('--config', 'scripts/release/windows-build.json')
$cargoOptions = @('--locked', '--timings', '--package', 'agentero', '--package', 'agentero-cli')
if ($env:GITHUB_REF -in @('refs/heads/build/desktop', 'refs/heads/build/windows-fast')) {
    $cargoOptions += @('--config', (Resolve-Path 'scripts/release/windows-preview.toml').Path)
    $config += @('--config', 'scripts/release/windows-preview.json')
}
Measure-BuildStage 'Desktop + CLI' {
    pnpm tauri build --ci --no-bundle @config -- @cargoOptions
}
if ($env:GITHUB_REF -eq 'refs/heads/build/windows-fast') {
    Measure-BuildStage 'Stage Windows files' {
        node scripts/prepare-bundled-cli.mjs --release --stage-only
        node scripts/release/stage-windows-fast.mjs
    }
    Measure-BuildStage 'Check unpacked reader and CLI' {
        node scripts/release/check-desktop.mjs windows-fast/oncology-assistant.exe windows-fast
    }
    return
}
Measure-BuildStage 'Offline NSIS' {
    pnpm tauri bundle --ci --bundles nsis @config
}
