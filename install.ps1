# WireproxyVPN installer: registers the native host with Edge, Chrome and Brave.
# Run this again if you move the package folder.

$ErrorActionPreference = 'Stop'
$name    = 'com.wireproxyvpn.host'
$extId   = 'akokgckmjfkdhbaojcbbiejcgbogeoed'
$hostDir = Join-Path $PSScriptRoot 'host'
$exe     = Join-Path $hostDir 'wireproxy.exe'
$dataDir = Join-Path $env:LOCALAPPDATA 'WireproxyVPN'

Write-Host ''
Write-Host 'WireproxyVPN setup' -ForegroundColor Cyan
Write-Host '------------------'

Get-ChildItem $PSScriptRoot -Recurse -File | Unblock-File

if (-not (Test-Path $exe)) {
    Write-Host ''
    Write-Host "WARNING: $exe not found." -ForegroundColor Yellow
    Write-Host 'Download the Windows amd64 build of wireproxy.exe from the Releases page of the official wireproxy' -ForegroundColor Yellow
    Write-Host 'project on GitHub and put it in the host folder. Setup will continue anyway.' -ForegroundColor Yellow
}

New-Item -ItemType Directory -Force $dataDir | Out-Null
$manifestPath = Join-Path $dataDir "$name.json"
$manifest = [ordered]@{
    name            = $name
    description     = 'WireproxyVPN native host'
    path            = (Join-Path $hostDir 'wpctl.bat')
    type            = 'stdio'
    allowed_origins = @("chrome-extension://$extId/")
}
[IO.File]::WriteAllText($manifestPath, ($manifest | ConvertTo-Json), (New-Object Text.UTF8Encoding $false))

foreach ($browser in 'Microsoft\Edge', 'Google\Chrome', 'BraveSoftware\Brave-Browser') {
    $key = "HKCU:\Software\$browser\NativeMessagingHosts\$name"
    New-Item -Path $key -Force | Out-Null
    Set-Item -Path $key -Value $manifestPath
}

Write-Host ''
Write-Host 'Native host registered.' -ForegroundColor Green
Write-Host ''
Write-Host 'Now load the extension:'
Write-Host '  1. Open edge://extensions or chrome://extensions'
Write-Host '  2. Turn on Developer mode'
Write-Host "  3. Click 'Load unpacked' and select $(Join-Path $PSScriptRoot 'extension')"
Write-Host '  4. To use it in private windows, enable "Allow in InPrivate" / "Allow in Incognito" on the Details page'
Write-Host '  5. Upload your WireGuard .conf file on the settings page that opens'
Write-Host ''
