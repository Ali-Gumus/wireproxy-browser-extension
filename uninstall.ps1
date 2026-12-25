# WireproxyVPN uninstaller: stops wireproxy and removes the browser registrations.
$name    = 'com.wireproxyvpn.host'
$exe     = Join-Path $PSScriptRoot 'host\wireproxy.exe'
$dataDir = Join-Path $env:LOCALAPPDATA 'WireproxyVPN'

Get-Process wireproxy -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe } | Stop-Process -Force

foreach ($browser in 'Microsoft\Edge', 'Google\Chrome', 'BraveSoftware\Brave-Browser') {
    Remove-Item "HKCU:\Software\$browser\NativeMessagingHosts\$name" -Force -ErrorAction SilentlyContinue
}
Write-Host 'Browser registrations removed.' -ForegroundColor Green

if (Test-Path $dataDir) {
    $answer = Read-Host "Also delete your WireGuard config and log in $dataDir? This cannot be undone. Type y or n"
    if ($answer -match '^[yY]') {
        Remove-Item $dataDir -Recurse -Force
        Write-Host 'Data folder deleted.' -ForegroundColor Green
    }
}
Write-Host "Don't forget to remove the extension from the browser's extensions page."
