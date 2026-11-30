param(
    [Parameter(Position=0)]
    [string]$Port = "46883",

    [Parameter(Position=1)]
    [string]$PairCode,

    # The phone's address from Settings > Developer options > Wireless debugging (or set OMNISCAN_DEVICE_IP).
    [string]$DeviceIp = $env:OMNISCAN_DEVICE_IP,

    [switch]$Release
)

$ErrorActionPreference = "Stop"

$adb = Join-Path $env:LOCALAPPDATA "Android\Sdk\platform-tools\adb.exe"
if (-not (Test-Path $adb)) {
    $onPath = Get-Command adb -ErrorAction SilentlyContinue
    if (-not $onPath) { throw "adb not found: install the Android SDK platform-tools" }
    $adb = $onPath.Source
}
if (-not $DeviceIp) {
    throw "Give the phone's address with -DeviceIp or set OMNISCAN_DEVICE_IP"
}

$apkType = if ($Release) { "release\app-release.apk" } else { "debug\app-debug.apk" }
$apkPath = Join-Path $PSScriptRoot "android\app\build\outputs\apk\$apkType"

if (-not (Test-Path $apkPath)) {
    throw "APK not found at $apkPath"
}

$target = "$($DeviceIp):$Port"
Write-Host "Target Device: $target"

if ($PairCode) {
    Write-Host "Pairing with code $PairCode on port $Port..."
    & $adb pair $target $PairCode
}

Write-Host "Connecting via ADB..."
& $adb connect $target
Start-Sleep -Seconds 1

Write-Host "Connected devices:"
& $adb devices -l

Write-Host "Installing $apkType ($apkPath)..."
& $adb -s $target install -r $apkPath

Write-Host "Launching OmniScan..."
& $adb -s $target shell am start -n com.omniscan.obdpro/.MainActivity
Write-Host "Done!"
