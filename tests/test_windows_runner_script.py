"""#2423: install-runner.ps1 does not hang or fail when re-run on a Windows desktop that already has runner instances.
Pure-Python (no browser): reads the script and asserts on its structure. Run only this file:

    pytest tests/test_windows_runner_script.py
"""
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "tools" / "windows-runner" / "install-runner.ps1"


def _read():
    return SCRIPT.read_text(encoding="utf-8")


def _function_body(text, name):
    start = text.index("function " + name)
    next_fn = text.find("\nfunction ", start + 1)
    if next_fn == -1:
        rest = text[start:]
        end_marker = "\nAssert-Administrator"
        end = rest.find(end_marker)
        return rest if end == -1 else rest[:end]
    return text[start:next_fn]


def test_install_instance_does_not_call_remove_instance():
    body = _function_body(_read(), "Install-Instance")
    assert "Remove-Instance" not in body, "Install-Instance must not call Remove-Instance (re-install stops the service + sc.exe delete, not config.cmd remove)"


def test_install_instance_does_not_run_config_remove():
    body = _function_body(_read(), "Install-Instance").lower()
    assert not ("config.cmd" in body and " remove" in body), \
        "Install-Instance must not run 'config.cmd remove' (it hangs on a hidden token prompt)"


def test_no_config_remove_piped_to_out_null():
    offenders = [l for l in _read().splitlines()
                 if "config.cmd" in l and "remove" in l and "| Out-Null" in l]
    assert not offenders, "A 'config.cmd remove' line must not pipe to '| Out-Null' (hides the interactive token prompt): " + str(offenders)


def test_psmodulepath_guard_present():
    text = _read()
    assert "PSEdition" in text and "PSModulePath" in text, "5.1 module-path guard (PSEdition/PSModulePath reset) is missing"


def test_invoke_install_stops_services_before_pip():
    body = _function_body(_read(), "Invoke-Install")
    stop_pos = body.find("Stop-Service")
    if stop_pos == -1:
        stop_pos = body.find("Set-AllInstances")
    pip_pos = body.find("Install-PlaywrightAndRequirements")
    assert stop_pos != -1 and pip_pos != -1, "Invoke-Install must stop existing runner services and call the pip step"
    assert stop_pos < pip_pos, "Invoke-Install must stop running services before the pip step (a running job holds node.exe)"

def test_service_removal_is_verified_and_reported():
    body = _function_body(_read(), "Remove-RunnerService")
    delete_pos = body.find("sc.exe delete")
    assert delete_pos != -1, "Remove-RunnerService must delete the service with sc.exe"
    assert "Get-Service" in body[delete_pos:], "Remove-RunnerService must check that the service is really gone"
    assert "Write-Warning" in body, "a service that could not be removed must be reported, not swallowed"


def test_instance_dir_is_kept_when_service_removal_fails():
    for name in ("Reset-Instance", "Remove-Instance"):
        body = _function_body(_read(), name)
        assert "Remove-RunnerService" in body, name + " must remove the service through Remove-RunnerService"
        assert "if (-not (Remove-RunnerService" in body, name + " must stop before Remove-Item when the service could not be removed"
