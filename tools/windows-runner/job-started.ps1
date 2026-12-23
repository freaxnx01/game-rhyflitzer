#requires -Version 5.1
<#
  #1566: ACTIONS_RUNNER_HOOK_JOB_STARTED of one runner instance. Empties that instance's work directory and stops the
  chrome.exe of its own debug port (GH_CDP_PORT) and nothing else. Both values come from the instance's .env.
#>
$ErrorActionPreference = 'Continue'
$port = [int]$env:GH_CDP_PORT
$work = $env:GH_RUNNER_WORK

if ($port -gt 0) {
    $flag = "--remote-debugging-port=$port"
    Get-CimInstance Win32_Process -Filter "Name = 'chrome.exe' OR Name = 'chrome-headless-shell.exe'" |
        Where-Object { $_.CommandLine -and $_.CommandLine.Contains($flag) -and -not $_.CommandLine.Contains($flag + '0') } |
        ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
}

# a work dir must be one of the runner instances' own, never a bare drive or a profile
if ($work -and (Test-Path -LiteralPath $work) -and $work -match '^[A-Za-z]:\\gh-runner\\\d+\\_work$') {
    # The runner downloads this job's actions into _actions (and tools into _tool) BEFORE the hook runs; deleting them
    # fails every step that uses an action ("Can't find 'action.yml'"). Keep the runner's own folders.
    $keep = @('_temp', '_actions', '_tool', '_PipelineMapping')
    Get-ChildItem -LiteralPath $work -Force |
        Where-Object { $keep -notcontains $_.Name } |
        Remove-Item -Recurse -Force -ErrorAction SilentlyContinue
    $temp = Join-Path $work '_temp'
    if (Test-Path -LiteralPath $temp) {
        # only the old Chromium profiles: the runner has already put this job's own files into _temp
        Get-ChildItem -LiteralPath $temp -Force -Filter 'chrome-*' | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue
    }
}
exit 0
