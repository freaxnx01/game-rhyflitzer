#requires -Version 5.1
<#
  #1566: start (or restart) the GPU Chromium of one Windows runner instance on its own CDP port. The Windows twin of the
  Linux step's gpu-chrome.sh in tests.yml; the tests' hook (PW_CDP_RESTART) runs it again when a connect hangs.
  Only the chrome.exe started with this port's --remote-debugging-port is stopped, never another instance's.
#>
param(
    [int]$Port = 9222,
    [int]$WaitSeconds = 30
)
$ErrorActionPreference = 'Stop'

function Stop-ChromeOnPort([int]$DebugPort) {
    $flag = "--remote-debugging-port=$DebugPort"
    $victims = Get-CimInstance Win32_Process -Filter "Name = 'chrome.exe'" |
        Where-Object { $_.CommandLine -and $_.CommandLine.Contains($flag) -and -not $_.CommandLine.Contains($flag + '0') }
    foreach ($p in $victims) { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue }
    if ($victims) { Start-Sleep -Seconds 2 }
}

function Find-Chrome {
    $root = $env:PLAYWRIGHT_BROWSERS_PATH
    if (-not $root) { $root = Join-Path $env:LOCALAPPDATA 'ms-playwright' }
    $exe = Get-ChildItem -Path (Join-Path $root 'chromium-*') -Recurse -Filter chrome.exe -ErrorAction SilentlyContinue |
        Where-Object { $_.DirectoryName -like '*chrome-win*' } | Sort-Object FullName -Descending | Select-Object -First 1
    if (-not $exe) { throw "No Playwright chrome.exe under $root" }
    return $exe.FullName
}

function Wait-ForDebugPort([int]$DebugPort, [int]$Seconds) {
    $deadline = (Get-Date).AddSeconds($Seconds)
    while ((Get-Date) -lt $deadline) {
        try {
            $r = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:$DebugPort/json/version" -TimeoutSec 2
            if ($r.StatusCode -eq 200) { return $true }
        } catch { Start-Sleep -Milliseconds 500 }
    }
    return $false
}

Stop-ChromeOnPort $Port
$temp = $env:RUNNER_TEMP
if (-not $temp) { $temp = $env:TEMP }
$profile = Join-Path $temp ("chrome-$Port-" + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $profile -Force | Out-Null
$arguments = @(
    '--headless=new', "--remote-debugging-port=$Port", "--user-data-dir=`"$profile`"", '--no-first-run',
    '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11', '--mute-audio'
)
Start-Process -FilePath (Find-Chrome) -ArgumentList $arguments -WindowStyle Hidden | Out-Null
if (-not (Wait-ForDebugPort $Port $WaitSeconds)) { throw "Chromium did not open its debug port $Port" }
Write-Host "Chromium listens on http://127.0.0.1:$Port"
