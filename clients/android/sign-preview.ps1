# Sign only the Kan preview with this PC's existing Android debug key.
param([Parameter(Mandatory)][string]$UnsignedApk, [Parameter(Mandatory)][string]$OutputApk)
$ErrorActionPreference = "Stop"
$tools = Get-ChildItem "$env:ANDROID_HOME/build-tools" -Directory |
  Where-Object { $_.Name -match '^\d+\.\d+\.\d+$' } |
  Sort-Object { [version]$_.Name } -Descending | Select-Object -First 1
$signer = Get-ChildItem "$env:ANDROID_HOME/build-tools" -Directory |
  Where-Object { $_.Name -match '^\d+\.\d+\.\d+$' -and (Test-Path (Join-Path $_.FullName "apksigner.bat")) } |
  Sort-Object { [version]$_.Name } -Descending | Select-Object -First 1
if (!$signer -or !$tools) { throw "Install Android build tools with aapt and apksigner" }
$keystore = Join-Path $env:USERPROFILE ".android/debug.keystore"
if (!(Test-Path -LiteralPath $keystore)) { throw "Existing Android test key required" }
if (Test-Path -LiteralPath $OutputApk) { throw "Choose a new output name" }
$badging = & "$tools/aapt.exe" dump badging $UnsignedApk
if ($LASTEXITCODE -ne 0 -or !($badging -match "^package: name='com[.]pwata[.]kan[.]preview'") -or
    !($badging -match "^targetSdkVersion:'36'") -or ($badging -match '^application-debuggable')) {
  throw "Unexpected preview package, SDK or debug mode"
}
& "$signer/apksigner.bat" sign --ks $keystore --ks-key-alias androiddebugkey --ks-pass pass:android --out $OutputApk $UnsignedApk
if ($LASTEXITCODE -ne 0) { throw "Signing failed" }
& "$signer/apksigner.bat" verify --verbose --print-certs $OutputApk
if ($LASTEXITCODE -ne 0) { throw "Invalid APK signature" }
Get-FileHash -Algorithm SHA256 -LiteralPath $OutputApk
