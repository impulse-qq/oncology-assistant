param([Parameter(Mandatory)]$Window)
$ErrorActionPreference = 'Stop'
# Capture only the app's first-run window. Never capture the runner desktop.
Add-Type -AssemblyName System.Drawing
Add-Type -Name PreviewCapture -Namespace Oncology -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern bool PrintWindow(System.IntPtr target, System.IntPtr destination, uint flags);
'@
Start-Sleep -Milliseconds 900
$rect = $Window.Current.BoundingRectangle
$bitmap = [Drawing.Bitmap]::new([int]$rect.Width, [int]$rect.Height)
try {
    $graphics = [Drawing.Graphics]::FromImage($bitmap)
    try {
        $dc = $graphics.GetHdc()
        try {
            if (![Oncology.PreviewCapture]::PrintWindow($Window.Current.NativeWindowHandle, $dc, 2)) {
                throw 'Unable to capture the installed window'
            }
        } finally {
            $graphics.ReleaseHdc($dc)
        }
    } finally {
        $graphics.Dispose()
    }
    $bitmap.Save((Join-Path $env:RUNNER_TEMP 'windows-welcome.png'), [Drawing.Imaging.ImageFormat]::Png)
} finally {
    $bitmap.Dispose()
}
