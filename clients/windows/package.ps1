param(
    [Parameter(Mandatory)][ValidatePattern('^[0-9a-fA-F]{40}$')][string]$Thumbprint,
    [Parameter(Mandatory)][version]$Version,
    [uri]$Feed,
    [switch]$Fixture
)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if ($Version.Revision -ne 0) { throw 'Use a four-part MSIX version ending in .0' }
if ($Feed -and ($Feed.Scheme -ne 'https' -or $Feed.UserInfo -or $Feed.Query -or $Feed.Fragment -or !$Feed.AbsolutePath.EndsWith('/'))) {
    throw 'Provide an HTTPS directory URL without credentials, query or fragment.'
}
$kit = Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\bin\*\x64\makeappx.exe" |
    Sort-Object FullName -Descending | Select-Object -First 1 -ExpandProperty DirectoryName
if (!$kit) { throw 'Install the Windows SDK first.' }
$name = if ($Fixture) { 'KanFixture' } else { 'KanPreview' }
$stage = "$PSScriptRoot\out\$name-$Version"
New-Item -ItemType Directory -Path "$stage\Assets" | Out-Null
dotnet publish Kan.csproj -c Release -p:Fixture=$($Fixture.IsPresent) -p:Version=$Version -o $stage
if ($LASTEXITCODE) { throw 'Publish failed' }
Add-Type -AssemblyName System.Drawing
$source = [Drawing.Image]::FromFile("$PSScriptRoot\..\android\icon.png")
try {
    foreach ($asset in @{Store=50; Tile=150; Icon=44}.GetEnumerator()) {
        $image = [Drawing.Bitmap]::new($source, $asset.Value, $asset.Value)
        $image.Save("$stage\Assets\$($asset.Key).png", [Drawing.Imaging.ImageFormat]::Png)
        $image.Dispose()
    }
} finally { $source.Dispose() }
$manifest = [xml](Get-Content -Raw AppxManifest.xml)
$manifest.Package.Identity.Name = "Pwata.$name"
$manifest.Package.Identity.Version = $Version.ToString()
$manifest.Save("$stage\AppxManifest.xml")
$file = "$name-$Version.msix"
& "$kit\makeappx.exe" pack /d $stage /p "out\$file" /o | Select-Object -Last 3
if ($LASTEXITCODE) { throw 'Packaging failed' }
& "$kit\signtool.exe" sign /fd SHA256 /sha1 $Thumbprint "out\$file"
if ($LASTEXITCODE) { throw 'Signing failed' }
& "$kit\signtool.exe" verify /pa "out\$file"
if ($LASTEXITCODE) { throw 'Signature verification failed' }
if ($Feed) {
    $directory = [Security.SecurityElement]::Escape($Feed.AbsoluteUri)
    @"
<AppInstaller xmlns="http://schemas.microsoft.com/appx/appinstaller/2018" Version="$Version" Uri="$directory$name.appinstaller">
  <MainPackage Name="Pwata.$name" Publisher="CN=Kan Test" Version="$Version" ProcessorArchitecture="x64" Uri="$directory$file"/>
  <UpdateSettings>
    <OnLaunch HoursBetweenUpdateChecks="0" ShowPrompt="true" UpdateBlocksActivation="false"/>
    <AutomaticBackgroundTask/>
  </UpdateSettings>
</AppInstaller>
"@ | Set-Content "out\$name.appinstaller" -Encoding UTF8
}
