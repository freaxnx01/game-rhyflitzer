#requires -Version 5.1
<#
  #1566: sets up this Windows desktop as GitHub Actions GPU runners for the browser tests of freaxnx01/game-rhyflitzer.
  Run once as administrator (see README.md). Native runner services, no containers: N instances gpu-desktop-1..N under one
  local NON-admin user, each with its own work directory and its own Chromium debug port (9222 + i, GH_CDP_PORT in the
  instance's .env).

  Install : .\install-runner.ps1 -RegistrationToken <token from GitHub> [-Instances 3]
  Pause   : .\install-runner.ps1 -Pause    (stops all instances, e.g. before gaming; a running job fails)
  Resume  : .\install-runner.ps1 -Resume
  Remove  : .\install-runner.ps1 -Remove -RegistrationToken <REMOVAL token> [-DeleteUser]

  The registration token is used once and never stored. The runner user's random password is not printed; only the
  Windows services hold it.
#>
[CmdletBinding(DefaultParameterSetName = 'Install')]
param(
    [Parameter(ParameterSetName = 'Install', Mandatory = $true)]
    [Parameter(ParameterSetName = 'Remove', Mandatory = $true)]
    [string]$RegistrationToken,
    [Parameter(ParameterSetName = 'Install')]
    [ValidateRange(1, 4)]
    [int]$Instances = 3,
    [Parameter(ParameterSetName = 'Install')]
    [Parameter(ParameterSetName = 'Remove')]
    [string]$Repo = 'freaxnx01/game-rhyflitzer',
    [Parameter(ParameterSetName = 'Pause', Mandatory = $true)]
    [switch]$Pause,
    [Parameter(ParameterSetName = 'Resume', Mandatory = $true)]
    [switch]$Resume,
    [Parameter(ParameterSetName = 'Remove', Mandatory = $true)]
    [switch]$Remove,
    [Parameter(ParameterSetName = 'Remove')]
    [switch]$DeleteUser
)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'   # Invoke-WebRequest is much faster without the progress bar on 5.1
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

# #2423: when Windows PowerShell 5.1 is started from PowerShell 7 (elevated via a pwsh-associated "Run with PowerShell"),
# 5.1 inherits pwsh's PSModulePath and tries to load Microsoft.PowerShell.Security from pwsh's install, which fails
# ("ConvertTo-SecureString ... the module could not be loaded"). Reset to the Machine value plus the user's 5.1 modules
# folder before the first Microsoft.PowerShell.Security cmdlet (Set-RunnerUser's ConvertTo-SecureString).
if ($PSVersionTable.PSEdition -eq 'Desktop') {
    $machineModulePath = [Environment]::GetEnvironmentVariable('PSModulePath', 'Machine')
    if (-not $machineModulePath) { $machineModulePath = "$env:windir\System32\WindowsPowerShell\v1.0\Modules" }
    $env:PSModulePath = $machineModulePath + ';' + "$HOME\Documents\WindowsPowerShell\Modules"
}

# Pinned downloads (SHA-256 checked). Keep PlaywrightVersion equal to PLAYWRIGHT_VERSION in .github/workflows/tests.yml.
$RunnerUser = 'ghrunner'
$Root = 'C:\gh-runner'
$BrowsersPath = 'C:\ms-playwright'
$PlaywrightVersion = '1.63.0'
$BasePort = 9222
$RunnerVersion = '2.338.2'
$RunnerUrl = "https://github.com/actions/runner/releases/download/v$RunnerVersion/actions-runner-win-x64-$RunnerVersion.zip"
$RunnerSha256 = 'a1f17aa987fc8158bc7521d284912267a0d01b7c2c4684b33c86783b5e8221cc'
$PythonUrl = 'https://www.python.org/ftp/python/3.12.10/python-3.12.10-amd64.exe'
$PythonSha256 = '67b5635e80ea51072b87941312d00ec8927c4db9ba18938f7ad2d27b328b95fb'
$GitUrl = 'https://github.com/git-for-windows/git/releases/download/v2.56.1.windows.2/Git-2.56.1.2-64-bit.exe'
$GitSha256 = '4666c08263a3d9e2b2631cc27a4b4b4fac67ce9815470b8fe10219dc09bd8b1f'
$NodeUrl = 'https://nodejs.org/dist/v24.23.0/node-v24.23.0-x64.msi'
$NodeSha256 = '5e6c7258bab9ddd24238a9382baefc29367aa08ed95667e5221a0436f30489ad'
$Labels = 'self-hosted,gpu-browser,Windows,gpu-windows'
$ServiceFilter = 'actions.runner.*gpu-desktop-*'
$PythonExe = 'C:\Program Files\Python312\python.exe'
$PipelineRequirements = Join-Path (Split-Path -Parent (Split-Path -Parent $PSScriptRoot)) 'pipeline\requirements.txt'

function Assert-Administrator {
    $principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
    if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
        throw 'Run this script in an elevated (administrator) PowerShell.'
    }
}

function Get-VerifiedDownload([string]$Url, [string]$Sha256, [string]$Directory) {
    $target = Join-Path $Directory ([IO.Path]::GetFileName($Url))
    Write-Host "Downloading $Url"
    Invoke-WebRequest -UseBasicParsing -Uri $Url -OutFile $target
    $actual = (Get-FileHash -Algorithm SHA256 -Path $target).Hash
    if ($actual -ne $Sha256.ToUpper()) { throw "SHA-256 mismatch for $Url (got $actual)" }
    return $target
}

function Invoke-Native([string]$File, [string[]]$Arguments) {
    & $File @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$File exited with code $LASTEXITCODE" }
}

function New-RandomPassword {
    $bytes = New-Object byte[] 24
    $rng = New-Object Security.Cryptography.RNGCryptoServiceProvider
    $rng.GetBytes($bytes)
    $rng.Dispose()
    return ([Convert]::ToBase64String($bytes) + 'aA1!')
}

function Set-RunnerUser([string]$Password) {
    $secure = ConvertTo-SecureString -String $Password -AsPlainText -Force
    $existing = Get-LocalUser -Name $RunnerUser -ErrorAction SilentlyContinue
    if ($existing) {
        Set-LocalUser -Name $RunnerUser -Password $secure
    } else {
        New-LocalUser -Name $RunnerUser -Password $secure -PasswordNeverExpires -UserMayNotChangePassword `
            -AccountNeverExpires -Description 'GitHub Actions runner (no admin rights)' | Out-Null
        Add-LocalGroupMember -Group 'Users' -Member $RunnerUser
    }
    $admins = Get-LocalGroupMember -Group 'Administrators' -ErrorAction SilentlyContinue | Where-Object { $_.Name -like "*\$RunnerUser" }
    if ($admins) { throw "$RunnerUser is an administrator; remove it from the Administrators group first." }
}

function Install-Tool([string]$Name, [string]$Url, [string]$Sha256, [string]$Directory, [string[]]$InstallerArguments, [bool]$Msi) {
    $file = Get-VerifiedDownload $Url $Sha256 $Directory
    Write-Host "Installing $Name"
    if ($Msi) {
        $process = Start-Process -FilePath 'msiexec.exe' -ArgumentList (@('/i', "`"$file`"", '/qn', '/norestart') + $InstallerArguments) -Wait -PassThru
    } else {
        $process = Start-Process -FilePath $file -ArgumentList $InstallerArguments -Wait -PassThru
    }
    if ($process.ExitCode -ne 0 -and $process.ExitCode -ne 3010) { throw "$Name installer exited with $($process.ExitCode)" }
}

function Install-Prerequisites([string]$Download) {
    if (-not (Test-Path -LiteralPath $PythonExe)) {
        Install-Tool 'Python 3.12' $PythonUrl $PythonSha256 $Download @('/quiet', 'InstallAllUsers=1', 'PrependPath=1', 'Include_test=0') $false
    }
    if (-not (Test-Path -LiteralPath 'C:\Program Files\Git\bin\bash.exe')) {
        Install-Tool 'Git for Windows' $GitUrl $GitSha256 $Download @('/VERYSILENT', '/NORESTART', '/NOCANCEL', '/SP-') $false
    }
    if (-not (Test-Path -LiteralPath 'C:\Program Files\nodejs\node.exe')) {
        Install-Tool 'Node.js 24' $NodeUrl $NodeSha256 $Download @() $true
    }
}

function Install-PlaywrightAndRequirements {
    if (-not (Test-Path -LiteralPath $PipelineRequirements)) { throw "Not found: $PipelineRequirements (run the script from a checkout of the repo)" }
    New-Item -ItemType Directory -Path $BrowsersPath -Force | Out-Null
    [Environment]::SetEnvironmentVariable('PLAYWRIGHT_BROWSERS_PATH', $BrowsersPath, 'Machine')
    $env:PLAYWRIGHT_BROWSERS_PATH = $BrowsersPath
    Invoke-Native $PythonExe @('-m', 'pip', 'install', '--upgrade', 'pip')
    # tzdata: Windows has no IANA time zone database, and conftest.py needs ZoneInfo('Europe/Zurich')
    Invoke-Native $PythonExe @('-m', 'pip', 'install', '-r', $PipelineRequirements, 'pytest', 'pillow', 'tzdata', "playwright==$PlaywrightVersion")
    Invoke-Native $PythonExe @('-m', 'playwright', 'install', 'chromium')
    # the machine-wide cache is read-only for the runner user: a job cannot replace the browser for the next one. Inheritance
    # is removed: a new folder on C:\ inherits Modify for Authenticated Users, which includes the runner user
    Invoke-Native 'icacls.exe' @($BrowsersPath, '/inheritance:r', '/grant:r', '*S-1-5-18:(OI)(CI)F', '*S-1-5-32-544:(OI)(CI)F', '*S-1-5-32-545:(OI)(CI)RX', '/Q') | Out-Null
}

function Protect-Directory([string]$Path, [string]$UserRight) {
    New-Item -ItemType Directory -Path $Path -Force | Out-Null
    # no inheritance: only SYSTEM, the administrators and the runner user see the runner files (they hold the runner credentials)
    # icacls' summary line must not reach the pipeline: it would become part of Install-Hooks' return value (the hook path)
    Invoke-Native 'icacls.exe' @($Path, '/inheritance:r', '/grant:r', '*S-1-5-18:(OI)(CI)F', '*S-1-5-32-544:(OI)(CI)F', "$RunnerUser`:(OI)(CI)$UserRight", '/Q') | Out-Null
}

function Get-RunnerSuffix { return ($Repo -replace '/', '-') }

function Install-Hooks {
    $hooks = Join-Path $Root 'hooks'
    Protect-Directory $hooks 'RX'    # read-only for the runner user: a job cannot rewrite its own cleanup hook
    Copy-Item -Path (Join-Path $PSScriptRoot 'job-started.ps1') -Destination (Join-Path $hooks 'job-started.ps1') -Force
    Copy-Item -Path (Join-Path $PSScriptRoot 'gpu-chrome.ps1') -Destination (Join-Path $hooks 'gpu-chrome.ps1') -Force
    return (Join-Path $hooks 'job-started.ps1')
}

function Reset-Instance([int]$Index) {
    # #2423: re-install without config.cmd remove (which hangs on a hidden token prompt when no --token is given).
    # Stop the service, sc.exe delete it, stop leftover runner processes, delete the dir. --replace takes over the
    # GitHub entry by name.
    $dir = Join-Path $Root "$Index"
    $name = "gpu-desktop-$Index"
    $svc = "actions.runner.$(Get-RunnerSuffix).$name"
    if (-not (Remove-RunnerService $svc)) { throw "Could not remove service $svc; $dir is left in place. Stop the job or reboot, then re-run." }
    Stop-RunnerProcesses $dir
    if (Test-Path -LiteralPath $dir) { Remove-Item -LiteralPath $dir -Recurse -Force -ErrorAction SilentlyContinue }
}

function Remove-RunnerService([string]$ServiceName) {
    # Returns $true when the service is gone afterwards; a failure is reported, never swallowed (the caller keeps the folder then).
    $service = Get-Service -Name $ServiceName -ErrorAction SilentlyContinue
    if (-not $service) { return $true }
    Write-Host "Removing service $ServiceName"
    try { Stop-Service -InputObject $service -Force -ErrorAction Stop } catch { Write-Warning "Stopping $ServiceName failed: $($_.Exception.Message)" }
    $output = & sc.exe delete $ServiceName 2>&1
    if (Get-Service -Name $ServiceName -ErrorAction SilentlyContinue) {
        Write-Warning "Service $ServiceName is still registered after sc.exe delete: $output"
        return $false
    }
    Write-Host "Removed service $ServiceName"
    return $true
}

function Stop-RunnerProcesses([string]$Dir) {
    Get-Process -Name 'Runner.Listener','Runner.Worker' -ErrorAction SilentlyContinue | Where-Object {
        $p = $null; try { $p = $_.Path } catch { }
        $p -and $p -like "$Dir\*"
    } | Stop-Process -Force -ErrorAction SilentlyContinue
}

function Install-Instance([int]$Index, [string]$Zip, [string]$Password, [string]$Hook) {
    $dir = Join-Path $Root "$Index"
    $name = "gpu-desktop-$Index"
    $port = $BasePort + $Index
    Write-Host "Setting up runner $name (Chromium debug port $port)"
    if (Test-Path -LiteralPath (Join-Path $dir '.runner')) { Reset-Instance $Index }
    Protect-Directory $dir 'M'
    Expand-Archive -Path $Zip -DestinationPath $dir -Force
    Push-Location $dir
    try {
        Invoke-Native (Join-Path $dir 'config.cmd') @('--unattended', '--url', "https://github.com/$Repo", '--token', $RegistrationToken,
            '--name', $name, '--labels', $Labels, '--work', '_work', '--replace', '--runasservice',
            '--windowslogonaccount', ".\$RunnerUser", '--windowslogonpassword', $Password)
    } finally { Pop-Location }
    # The service inherits the machine PATH, where only C:\Windows\System32\bash.exe (WSL) exists, so `shell: bash` in tests.yml failed
    # with "no installed distributions". The runner sets every .env line as a variable at start (Runner.Listener LoadAndSetEnv), so
    # PATH there puts Git Bash first. It is a snapshot of the machine PATH: re-run the script after installing software the jobs need.
    $jobPath = 'C:\Program Files\Git\bin;' + [Environment]::GetEnvironmentVariable('Path', 'Machine')
    $envFile = Join-Path $dir '.env'
    $lines = @("GH_CDP_PORT=$port", "GH_RUNNER_WORK=$dir\_work", "ACTIONS_RUNNER_HOOK_JOB_STARTED=$Hook", "PATH=$jobPath")
    [IO.File]::AppendAllText($envFile, ([string]::Join("`r`n", $lines) + "`r`n"))
    Get-Service -Name "actions.runner.$(Get-RunnerSuffix).$name" | Restart-Service
}

function Remove-Instance([int]$Index, [string]$Token) {
    $dir = Join-Path $Root "$Index"
    if (-not (Test-Path -LiteralPath $dir)) { return }
    Write-Host "Removing runner gpu-desktop-$Index"
    $name = "gpu-desktop-$Index"
    $svc = "actions.runner.$(Get-RunnerSuffix).$name"
    if ($Token) {
        if (Test-Path -LiteralPath (Join-Path $dir '.runner')) {
            Push-Location $dir
            try {
                & (Join-Path $dir 'config.cmd') remove --token $Token
            } finally { Pop-Location }
        }
    } else {
        if (-not (Remove-RunnerService $svc)) { Write-Warning "Keeping $dir because $svc could not be removed."; return }
        Write-Host "No remove token: service and folder deleted; remove gpu-desktop-$Index in the GitHub UI (Settings, Actions, Runners)."
    }
    Stop-RunnerProcesses $dir
    Remove-Item -LiteralPath $dir -Recurse -Force -ErrorAction SilentlyContinue
}

function Set-AllInstances([bool]$Running) {
    $services = Get-Service -Name $ServiceFilter -ErrorAction SilentlyContinue
    if (-not $services) { throw 'No gpu-desktop runner services found.' }
    foreach ($service in $services) {
        if ($Running) { Start-Service -InputObject $service } else { Stop-Service -InputObject $service -Force }
        Write-Host "$($service.Name): $(if ($Running) { 'started' } else { 'stopped' })"
    }
}

function Invoke-Install {
    $download = Join-Path ([IO.Path]::GetTempPath()) ('runner-setup-' + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $download | Out-Null
    try {
        # #2423: stop running instances before touching shared files. pip cannot replace Playwright while a job holds
        # node.exe (the Playwright driver), and Set-RunnerUser resets the runner user's password (a still-running service
        # would not come back). A job in flight is aborted and will be re-run by the next dispatch.
        $existing = Get-Service -Name $ServiceFilter -ErrorAction SilentlyContinue
        if ($existing) {
            foreach ($service in $existing) { Stop-Service -InputObject $service -Force -ErrorAction SilentlyContinue }
            Write-Host "Stopped existing runner services; a job in flight is aborted and will be re-run."
        }
        # node.exe is Playwright's driver (Python site-packages) or a job's own; chrome.exe comes from the browser cache or a job
        $processDirs = @{ 'node' = @('C:\Program Files\Python312\*', "$Root\*"); 'chrome' = @("$BrowsersPath\*", "$Root\*") }
        foreach ($procName in $processDirs.Keys) {
            Get-Process -Name $procName -ErrorAction SilentlyContinue | Where-Object {
                $p = $null; try { $p = $_.Path } catch { }
                $patterns = $processDirs[$procName]
                $p -and @($patterns | Where-Object { $p -like $_ }).Count -gt 0
            } | Stop-Process -Force -ErrorAction SilentlyContinue
        }
        $password = New-RandomPassword
        Set-RunnerUser $password
        Install-Prerequisites $download
        Install-PlaywrightAndRequirements
        Protect-Directory $Root 'RX'
        $hook = Install-Hooks
        $zip = Get-VerifiedDownload $RunnerUrl $RunnerSha256 $download
        for ($i = 1; $i -le $Instances; $i++) { Install-Instance $i $zip $password $hook }
    } finally {
        Remove-Item -LiteralPath $download -Recurse -Force -ErrorAction SilentlyContinue
        $password = $null
    }
    Write-Host "Done: $Instances runner(s) gpu-desktop-1..$Instances registered for $Repo. Check Settings, Actions, Runners."
}

function Invoke-Remove {
    foreach ($service in (Get-Service -Name $ServiceFilter -ErrorAction SilentlyContinue)) { Stop-Service -InputObject $service -Force }
    $dirs = Get-ChildItem -LiteralPath $Root -Directory -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '^\d+$' }
    foreach ($d in $dirs) { Remove-Instance ([int]$d.Name) $RegistrationToken }
    Remove-Item -LiteralPath (Join-Path $Root 'hooks') -Recurse -Force -ErrorAction SilentlyContinue
    if ($DeleteUser) { Remove-LocalUser -Name $RunnerUser -ErrorAction SilentlyContinue }
    Write-Host 'Removed. Python, Git, Node and C:\ms-playwright stay installed; delete them yourself if unwanted.'
}

Assert-Administrator
if ($Pause) { Set-AllInstances $false }
elseif ($Resume) { Set-AllInstances $true }
elseif ($Remove) { Invoke-Remove }
else { Invoke-Install }
