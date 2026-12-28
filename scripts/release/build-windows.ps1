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
    # Change only local crates. Third-party dependencies retain the release
    # profile so the expensive dependency cache remains reusable.
    $level = if ($env:GITHUB_REF -eq 'refs/heads/build/windows-fast') { 0 } else { 1 }
    $workspace = cargo metadata --locked --no-deps --format-version 1 | ConvertFrom-Json
    foreach ($package in $workspace.packages) {
        $cargoOptions += @('--config', "profile.release.package.$($package.name).opt-level=$level")
    }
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
# Both NSIS configurations emit the same filename. Move each result out of
# Tauri's bundle directory before the next invocation so stale output fails.
New-Item -ItemType Directory -Path installers | Out-Null
function New-WindowsInstaller([string]$Suffix, [string[]]$Options) {
    pnpm tauri bundle --ci --bundles nsis @Options
    if ($LASTEXITCODE -ne 0) { throw 'NSIS packaging failed' }
    $packages = @(Get-ChildItem target/release/bundle/nsis -File -Filter '*-setup.exe')
    if ($packages.Count -ne 1) { throw 'Expected one NSIS installer' }
    $file = "Oncology-Assistant_${env:VERSION}_x64${Suffix}-setup.exe"
    Move-Item -LiteralPath $packages[0].FullName -Destination "installers/$file"
}
Measure-BuildStage 'Offline NSIS' {
    New-WindowsInstaller -Suffix '' -Options $config
}
Measure-BuildStage 'Standard NSIS' {
    New-WindowsInstaller -Suffix '-standard' -Options ($config + @('--config', 'scripts/release/windows-standard.json'))
}
$offline = Get-Item "installers/Oncology-Assistant_${env:VERSION}_x64-setup.exe"
$standard = Get-Item "installers/Oncology-Assistant_${env:VERSION}_x64-standard-setup.exe"
if ($standard.Length -le 0 -or $standard.Length -ge $offline.Length) {
    throw 'Expected the standard installer without WebView2 to be smaller than the offline installer'
}
foreach ($file in @($offline, $standard)) {
    "`n- $($file.Name) — $([Math]::Round($file.Length / 1MB, 1)) MiB" >> $env:GITHUB_STEP_SUMMARY
}
