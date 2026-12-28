# Run only on a disposable Windows runner, against our just-built NSIS installer.
param(
    [Parameter(Mandatory)][string]$Installer,
    [Parameter(Mandatory)][string]$Version,
    [switch]$Reinstall
)
$ErrorActionPreference = 'Stop'
$profileDir = Join-Path $env:APPDATA 'oncology-assistant'
$settings = Join-Path $profileDir 'settings.json'
$arguments = @('/S')
if ($Reinstall) {
    $root = Join-Path $env:RUNNER_TEMP '肿瘤文献 Oncology Assistant'
    # /D must be the last argument and must not be quoted, even with spaces.
    $arguments += "/D=$root"
    if (!(Test-Path -LiteralPath $settings)) { throw 'Missing previous settings' }
} else {
    $root = Join-Path $env:LOCALAPPDATA 'Oncology Assistant'
    if (Test-Path -LiteralPath $settings) { throw 'Expected a fresh desktop profile' }
}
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

Write-Host "Installing $Installer into $root"
$setup = Start-Process -FilePath $Installer -ArgumentList $arguments -PassThru
if (!$setup.WaitForExit(300000)) {
    throw "NSIS installation timed out in $root"
}
if ($setup.ExitCode -ne 0) {
    throw "NSIS did not complete successfully ($($setup.ExitCode))"
}
if (!(Test-Path $app) -or !(Test-Path $uninstall)) { throw "Incomplete NSIS installation in $root" }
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

# ShellExecute the real shortcut. WScript.Shell.TargetPath can lose characters
# outside the system code page, so verify the process path and window instead.
if (Get-Process -Name oncology-assistant -ErrorAction SilentlyContinue) { throw 'Expected no running desktop' }
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
$launch = [Diagnostics.ProcessStartInfo]::new($entry[0].FullName)
$launch.UseShellExecute = $true
$null = [Diagnostics.Process]::Start($launch)
$desktop = $null
$ready = $false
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
        # The single-instance plugin also has a small message window during startup.
        $ready = $desktop.MainWindowTitle -eq 'Oncology Assistant' -and $webview -and $desktop.Responding
    } until ($ready -or [DateTime]::UtcNow -gt $until)
    if (!$desktop) { throw "Start menu shortcut failed to launch $app" }
    if (!$ready) { throw 'No responsive WebView2 desktop window appeared' }
    $window = [Windows.Automation.AutomationElement]::FromHandle($desktop.MainWindowHandle)
    if ($window.Current.IsOffscreen -or $window.Current.BoundingRectangle.Width -lt 700) {
        throw 'Expected a visible desktop window'
    }
    Write-Host "Visible WebView2 window: $($window.Current.Name)"

    # Exercise the installed UI through Windows accessibility, without opening
    # any debugging port or requiring developer tools in a production build.
    function Wait-WelcomeControl([string]$Label) {
        $query = [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::NameProperty, $Label)
        $end = [DateTime]::UtcNow.AddSeconds(20)
        do {
            $element = $window.FindFirst([Windows.Automation.TreeScope]::Descendants, $query)
            if ($element -and !$element.Current.IsOffscreen -and $element.Current.IsEnabled) {
                return $element
            }
            Start-Sleep -Milliseconds 250
        } while ([DateTime]::UtcNow -lt $end)
        throw "Missing visible control: $Label"
    }
    function Select-WelcomeLanguage([string]$Language, [string]$Next) {
        $button = Wait-WelcomeControl $Language
        $button.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
        $null = Wait-WelcomeControl $Next
        Write-Host "Welcome screen switched to $Language ($Next)"
    }
    if ($Reinstall) {
        $null = Wait-WelcomeControl '开始设置'
        Write-Host 'Reinstalled desktop opened in the previously selected language'
    } else {
        Select-WelcomeLanguage '简体中文' '开始设置'
    }
    Select-WelcomeLanguage 'English' 'Start setup'
    Select-WelcomeLanguage '简体中文' '开始设置'
    $null = Wait-WelcomeControl '欢迎使用 Oncology Assistant'
    $saved = $null
    $deadline = [DateTime]::UtcNow.AddSeconds(10)
    do {
        Start-Sleep -Milliseconds 250
        if (Test-Path -LiteralPath $settings) {
            $saved = (Get-Content -Raw -LiteralPath $settings | ConvertFrom-Json).locale
        }
    } until ($saved -eq 'zh-CN' -or [DateTime]::UtcNow -gt $deadline)
    if ($saved -ne 'zh-CN') { throw 'Language preference did not persist' }
    if (!$Reinstall -and $env:GITHUB_REF -eq 'refs/heads/build/desktop') {
        ./scripts/release/capture-welcome.ps1 -Window $window
    }
} finally {
    if ($desktop -and !$desktop.HasExited) {
        $null = $desktop.CloseMainWindow()
        if (!$desktop.WaitForExit(15000)) {
            $desktop.Kill($true)
            $desktop.WaitForExit()
            throw 'The desktop did not close normally'
        }
    }
}
$hash = (Get-FileHash -LiteralPath $settings).Hash
Write-Host "Uninstalling from $root"
$remove = Start-Process -FilePath $uninstall -ArgumentList '/S' -Wait -PassThru
if ($remove.ExitCode -ne 0 -or (Test-Path $app) -or (Test-Path $entry[0].FullName)) {
    throw "Uninstall failed (exit $($remove.ExitCode), app present: $(Test-Path $app), shortcut present: $(Test-Path $entry[0].FullName))"
}
if (Test-Path -LiteralPath $scheme) { throw 'Uninstall left the application URL handler behind' }
if ((Get-FileHash -LiteralPath $settings).Hash -ne $hash) { throw 'Uninstall modified user settings' }
Assert-UpstreamUnchanged
Write-Host 'NSIS installation, desktop launch, URL handling, profile retention and uninstall passed.'
