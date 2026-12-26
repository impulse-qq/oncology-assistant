# Run only on a disposable Windows runner, against our just-built NSIS installer.
param([Parameter(Mandatory)][string]$Installer, [Parameter(Mandatory)][string]$Version)
$ErrorActionPreference = 'Stop'
$root = Join-Path $env:RUNNER_TEMP '肿瘤文献 Oncology Assistant'
$app = Join-Path $root 'oncology-assistant.exe'
$uninstall = Join-Path $root 'uninstall.exe'
if (Test-Path -LiteralPath $root) { throw "Expected a clean install directory" }

# A side-by-side installation must leave the upstream URL and Explorer entries alone.
$scheme = 'HKCU:\Software\Classes\oncology-assistant'
$upstream = @{}
foreach ($key in @(
    'agentero\shell\open\command'
    'Directory\shell\OpenWithAgentero\command'
    'Directory\Background\shell\OpenWithAgentero\command'
)) {
    $path = "HKEY_CURRENT_USER\Software\Classes\$key"
    $upstream[$path] = [Microsoft.Win32.Registry]::GetValue($path, '', $null)
}
function Assert-UpstreamUnchanged {
    foreach ($path in $upstream.Keys) {
        $current = [Microsoft.Win32.Registry]::GetValue($path, '', $null)
        if ($current -cne $upstream[$path]) { throw "Unexpected change to $path" }
    }
}
if (Test-Path -LiteralPath $scheme) { throw "Expected a fresh user profile" }

# /D must be the last argument and must not be quoted, even when it contains spaces.
$setup = Start-Process -FilePath $Installer -ArgumentList '/S', "/D=$root" -PassThru
if (!$setup.WaitForExit(300000) -or $setup.ExitCode -ne 0) {
    throw "NSIS did not complete successfully ($($setup.ExitCode))"
}
if (!(Test-Path $app) -or !(Test-Path $uninstall)) { throw "Incomplete NSIS installation" }
Assert-UpstreamUnchanged
$command = (Get-Item -LiteralPath "$scheme\shell\open\command").GetValue('')
if ($command -ne ('"{0}" "%1"' -f $app)) { throw "Unexpected application URL handler: $command" }
$metadata = (Get-Item -LiteralPath $app).VersionInfo
Write-Host "Installed $($metadata.ProductName) $($metadata.ProductVersion) in $root"
if ($metadata.ProductName -ne 'Oncology Assistant' -or $metadata.ProductVersion -notin @($Version, "$Version.0")) {
    throw "Unexpected Windows product information"
}
$programs = [Environment]::GetFolderPath('Programs')
$entry = @(Get-ChildItem -LiteralPath $programs -Recurse -File -Filter 'Oncology Assistant.lnk')
if ($entry.Count -ne 1) { throw 'Expected one Start menu shortcut for the current user' }
# Keep dumpbin's command line independent of the system code page.
Push-Location -LiteralPath $root
try {
    $headers = dumpbin /nologo /headers oncology-assistant.exe
    if ($LASTEXITCODE -ne 0 -or !($headers -match 'subsystem \(Windows GUI\)')) {
        throw 'The Start menu entry must open a graphical Windows application'
    }
    foreach ($binary in @('.\oncology-assistant.exe', '.\cli\agentero-cli.exe', '.\pdfium\pdfium.dll')) {
        $imports = dumpbin /nologo /dependents $binary
        if ($LASTEXITCODE -ne 0) { throw "Cannot inspect $binary" }
        foreach ($line in $imports) {
            $dll = $line.Trim()
            if ($dll -match '^(MSVCP|VCRUNTIME|CONCRT)\d+.*\.dll$' -and
                !(Test-Path (Join-Path (Split-Path $binary) $dll)) -and
                !(Test-Path (Join-Path $root $dll))) {
                throw "Missing $dll required by $binary"
            }
        }
    }
} finally {
    Pop-Location
}

node scripts/release/check-desktop.mjs $app $root
if ($LASTEXITCODE -ne 0) { throw 'Packaged reader check failed' }

# Limit WebView2 automation to this one clean test launch on the hosted runner.
$listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
$listener.Start()
$port = $listener.LocalEndpoint.Port
$listener.Stop()
# Invoke the actual Start menu link with ShellExecute. WScript.Shell.TargetPath
# can lose characters outside the system code page. Verify the running image.
if (Get-Process -Name oncology-assistant -ErrorAction SilentlyContinue) { throw 'Expected no running desktop' }
$previous = $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS
try {
    $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = "--remote-debugging-address=127.0.0.1 --remote-debugging-port=$port"
    $launch = [Diagnostics.ProcessStartInfo]::new($entry[0].FullName)
    $launch.UseShellExecute = $true
    $null = [Diagnostics.Process]::Start($launch)
} finally {
    $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = $previous
}
$desktop = $null
try {
    $until = [DateTime]::UtcNow.AddSeconds(90)
    do {
        Start-Sleep -Seconds 2
        if (!$desktop) {
            $desktop = Get-Process -Name oncology-assistant -ErrorAction SilentlyContinue |
                Where-Object { $_.Path -eq $app } | Select-Object -First 1
            if (!$desktop) { continue }
            Write-Host "Start menu launched $($desktop.Path)"
        }
        $desktop.Refresh()
        if ($desktop.HasExited) { throw "Desktop exited on startup ($($desktop.ExitCode))" }
        $webview = Get-CimInstance Win32_Process -Filter "ParentProcessId = $($desktop.Id) AND Name = 'msedgewebview2.exe'"
    } until (($desktop -and $desktop.MainWindowHandle -ne 0 -and $webview) -or [DateTime]::UtcNow -gt $until)
    if (!$desktop) { throw "Start menu shortcut failed to launch $app" }
    if (!$webview -or $desktop.MainWindowHandle -eq 0 -or !$desktop.Responding) {
        throw 'No responsive WebView2 desktop window appeared'
    }
    Write-Host "Visible WebView2 window: $($desktop.MainWindowTitle)"
    node scripts/release/check-webview.mjs $port
    if ($LASTEXITCODE -ne 0) { throw 'Welcome screen did not respond to language selection' }
} finally {
    if ($desktop -and !$desktop.HasExited) {
        $null = $desktop.CloseMainWindow()
        if (!$desktop.WaitForExit(15000)) { $desktop.Kill($true); $desktop.WaitForExit() }
    }
}
$profileDir = Join-Path $env:APPDATA 'oncology-assistant'
New-Item -ItemType Directory -Path $profileDir -Force | Out-Null
$marker = Join-Path $profileDir "保留资料 $([guid]::NewGuid()).txt"
Set-Content -LiteralPath $marker -Value 'keep' -NoNewline
$remove = Start-Process -FilePath $uninstall -ArgumentList '/S' -Wait -PassThru
if ($remove.ExitCode -ne 0 -or (Test-Path $app) -or (Test-Path $entry[0].FullName)) {
    throw 'Uninstall failed to remove the desktop or its shortcut'
}
if (Test-Path -LiteralPath $scheme) { throw 'Uninstall left the application URL handler behind' }
if ((Get-Content -LiteralPath $marker -Raw) -cne 'keep') { throw 'Uninstall modified user data' }
Remove-Item -LiteralPath $marker
Assert-UpstreamUnchanged
Write-Host 'NSIS installation, desktop launch, URL handling, profile retention and uninstall passed.'
