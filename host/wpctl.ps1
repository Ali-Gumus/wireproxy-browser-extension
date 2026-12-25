# WireproxyVPN native messaging host.
# The browser extension calls this script to start/stop wireproxy, manage the config and read the log.
# Protocol: read a 4-byte length + JSON message from stdin, write the reply to stdout in the same format.
# Note: nothing other than protocol messages may be written to stdout.

$ErrorActionPreference = 'Stop'
$exe      = Join-Path $PSScriptRoot 'wireproxy.exe'
$dataDir  = Join-Path $env:LOCALAPPDATA 'WireproxyVPN'
$userConf = Join-Path $dataDir 'wireguard.conf'   # WireGuard config uploaded by the user
$genConf  = Join-Path $dataDir 'wireproxy.conf'   # same config with the [Socks5] section, used by wireproxy
$logFile  = Join-Path $dataDir 'wireproxy.log'
$utf8     = New-Object Text.UTF8Encoding $false

$stdin  = [Console]::OpenStandardInput()
$stdout = [Console]::OpenStandardOutput()

function Read-Message {
    $lenBuf = New-Object byte[] 4
    $n = 0
    while ($n -lt 4) { $r = $stdin.Read($lenBuf, $n, 4 - $n); if ($r -le 0) { return $null }; $n += $r }
    $len = [BitConverter]::ToInt32($lenBuf, 0)
    $buf = New-Object byte[] $len
    $n = 0
    while ($n -lt $len) { $r = $stdin.Read($buf, $n, $len - $n); if ($r -le 0) { break }; $n += $r }
    return ([Text.Encoding]::UTF8.GetString($buf) | ConvertFrom-Json)
}

function Send-Message($obj) {
    $bytes = [Text.Encoding]::UTF8.GetBytes(($obj | ConvertTo-Json -Compress -Depth 4))
    $stdout.Write([BitConverter]::GetBytes($bytes.Length), 0, 4)
    $stdout.Write($bytes, 0, $bytes.Length)
    $stdout.Flush()
}

function Get-OurProcess {
    Get-Process wireproxy -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe }
}

function Get-ValidPort($p) {
    $port = 0
    if (-not [int]::TryParse("$p", [ref]$port) -or $port -lt 1024 -or $port -gt 65535) {
        throw "Invalid port: $p. It must be between 1024 and 65535."
    }
    return $port
}

function Test-Listening([int]$port) {
    [bool](Get-NetTCPConnection -LocalAddress 127.0.0.1 -LocalPort $port -State Listen -ErrorAction SilentlyContinue)
}

function Write-Log([string]$line) {
    if (-not (Test-Path $dataDir)) { New-Item -ItemType Directory -Force $dataDir | Out-Null }
    try {
        # The log file is held open by wireproxy while it runs, so open it with shared access.
        $fs = New-Object IO.FileStream($logFile, [IO.FileMode]::Append, [IO.FileAccess]::Write, [IO.FileShare]::ReadWrite)
        $bytes = $utf8.GetBytes("[$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')] $line`r`n")
        $fs.Write($bytes, 0, $bytes.Length)
        $fs.Close()
    } catch { }
}

function Read-LogTail([int]$lines) {
    if (-not (Test-Path $logFile)) { return '' }
    $fs = New-Object IO.FileStream($logFile, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::ReadWrite)
    try {
        $reader = New-Object IO.StreamReader($fs, $utf8)
        $all = $reader.ReadToEnd() -split "`r?`n"
    } finally { $fs.Close() }
    $start = [Math]::Max(0, $all.Count - $lines)
    return ($all[$start..($all.Count - 1)] -join "`n").TrimEnd()
}

# Keeps only the [Interface] and [Peer] sections of the user's config and appends a [Socks5] section.
function New-ProxyConfig([string]$text, [int]$port) {
    $out = New-Object Collections.Generic.List[string]
    $keep = $false
    foreach ($line in ($text -split "`r?`n")) {
        if ($line -match '^\s*\[(.+?)\]\s*$') { $keep = $matches[1].Trim() -in @('Interface', 'Peer') }
        if ($keep) { $out.Add($line.TrimEnd()) }
    }
    while ($out.Count -gt 0 -and $out[$out.Count - 1] -eq '') { $out.RemoveAt($out.Count - 1) }
    $out.Add(''); $out.Add('[Socks5]'); $out.Add("BindAddress = 127.0.0.1:$port")
    return ($out -join "`r`n") + "`r`n"
}

function Test-ProxyConfig([string]$path) {
    $output = & $exe -n -c $path 2>&1 | Out-String
    return @{ ok = ($LASTEXITCODE -eq 0); output = $output.Trim() }
}

function Assert-Ready {
    if (-not (Test-Path $exe)) { throw "wireproxy.exe not found: $exe" }
    if (-not (Test-Path $userConf)) { throw "No WireGuard config uploaded yet. Upload one on the settings page." }
}

function Start-Wireproxy([int]$port) {
    if (Get-OurProcess) { return }
    Assert-Ready
    if (-not (Test-Path $dataDir)) { New-Item -ItemType Directory -Force $dataDir | Out-Null }
    [IO.File]::WriteAllText($genConf, (New-ProxyConfig ([IO.File]::ReadAllText($userConf)) $port), $utf8)
    $test = Test-ProxyConfig $genConf
    if (-not $test.ok) { throw "Invalid config:`n$($test.output)" }

    if ((Test-Path $logFile) -and (Get-Item $logFile).Length -gt 1MB) { Remove-Item $logFile -Force }
    Write-Log "=== starting wireproxy on 127.0.0.1:$port ==="

    # Started through WMI so wireproxy survives the browser closing and runs without a window.
    $cmd = "cmd.exe /d /s /c `"`"$exe`" -c `"$genConf`" >> `"$logFile`" 2>&1`""
    $si = New-CimInstance -ClassName Win32_ProcessStartup -ClientOnly -Property @{ ShowWindow = [uint16]0 }
    $null = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{
        CommandLine = $cmd; CurrentDirectory = $dataDir; ProcessStartupInformation = $si
    }
    for ($i = 0; $i -lt 30 -and -not (Test-Listening $port); $i++) { Start-Sleep -Milliseconds 200 }
    if (-not (Test-Listening $port)) {
        if (Get-OurProcess) { throw "wireproxy is running but not listening on port $port. Check the log." }
        throw "wireproxy failed to start. Check the log."
    }
}

function Stop-Wireproxy {
    $procs = Get-OurProcess
    if ($procs) {
        $procs | Stop-Process -Force
        for ($i = 0; $i -lt 20 -and (Get-OurProcess); $i++) { Start-Sleep -Milliseconds 100 }
        Write-Log "=== wireproxy stopped ==="
    }
}

function Get-TunnelIp([int]$port) {
    $ip = & curl.exe -s -m 8 --socks5-hostname "127.0.0.1:$port" https://api.ipify.org 2>$null
    if ($LASTEXITCODE -eq 0 -and $ip) { return "$ip".Trim() }
    return $null
}

function Get-State([int]$port) {
    return @{
        ok        = $true
        running   = [bool](Get-OurProcess)
        listening = ($port -gt 0 -and (Test-Listening $port))
        hasExe    = (Test-Path $exe)
        hasConfig = (Test-Path $userConf)
    }
}

try {
    $msg = Read-Message
    if ($null -eq $msg) { exit 0 }
    $port = 0
    if ($msg.port) { $port = Get-ValidPort $msg.port }

    switch ($msg.cmd) {
        'status'  { Send-Message (Get-State $port) }
        'check'   {
            $s = Get-State $port
            if ($s.listening) {
                $s.ip = Get-TunnelIp $port
                if (-not $s.ip) { Write-Log "Health check: proxy is not responding" }
            }
            Send-Message $s
        }
        'start'   { Start-Wireproxy $port; Send-Message (Get-State $port) }
        'stop'    { Stop-Wireproxy; Send-Message (Get-State $port) }
        'restart' { Stop-Wireproxy; Start-Wireproxy $port; Send-Message (Get-State $port) }
        'getConfig' {
            $text = ''
            if (Test-Path $userConf) { $text = [IO.File]::ReadAllText($userConf) }
            Send-Message @{ ok = $true; conf = $text; generated = $(if ($text) { New-ProxyConfig $text $port } else { '' }) }
        }
        'setConfig' {
            $text = "$($msg.conf)"
            if ($text -notmatch '(?m)^\s*\[Interface\]' -or $text -notmatch '(?m)^\s*\[Peer\]') {
                throw "This does not look like a WireGuard config: it must contain [Interface] and [Peer] sections."
            }
            if (-not (Test-Path $exe)) { throw "wireproxy.exe not found: $exe" }
            if (-not (Test-Path $dataDir)) { New-Item -ItemType Directory -Force $dataDir | Out-Null }
            $tmp = Join-Path $dataDir 'test.conf'
            [IO.File]::WriteAllText($tmp, (New-ProxyConfig $text $port), $utf8)
            $test = Test-ProxyConfig $tmp
            Remove-Item $tmp -Force
            if (-not $test.ok) { throw "Invalid config:`n$($test.output)" }
            [IO.File]::WriteAllText($userConf, $text, $utf8)
            Write-Log "WireGuard config updated"
            Send-Message @{ ok = $true; generated = (New-ProxyConfig $text $port) }
        }
        'log' {
            $lines = 300
            if ($msg.lines) { $lines = [int]$msg.lines }
            Send-Message @{ ok = $true; log = (Read-LogTail $lines) }
        }
        'clearLog' {
            if (Get-OurProcess) { throw "The log cannot be cleared while the VPN is running. Turn the VPN off first." }
            if (Test-Path $logFile) {
                $fs = New-Object IO.FileStream($logFile, [IO.FileMode]::Open, [IO.FileAccess]::Write, [IO.FileShare]::ReadWrite)
                $fs.SetLength(0); $fs.Close()
            }
            Send-Message @{ ok = $true }
        }
        default { throw "Unknown command: $($msg.cmd)" }
    }
}
catch {
    Send-Message @{ ok = $false; error = "$($_.Exception.Message)" }
}
