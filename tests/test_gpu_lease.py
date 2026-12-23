"""#2458: one client process per shared GPU browser. The lease itself is Linux-only (the shared browsers' clients run
there) -- skipped per test, not with a module-level importorskip: the CI shards request every test as an explicit node
id, and a module that skips during collection leaves those ids without a collector (a red shard)."""
import importlib.util
import subprocess
import sys
from pathlib import Path

import gpu_lease
import pytest

pytestmark = pytest.mark.skipif(importlib.util.find_spec("fcntl") is None,
                               reason="the lease is an flock: Linux only, where the shared browsers' clients run")

URL = "http://gpu:9223"


def test_take_second_client_isRefusedUntilTheRelease(tmp_path):
    mine, other = gpu_lease.Leases(tmp_path), gpu_lease.Leases(tmp_path)
    release = mine.take(URL)
    assert mine.holds(URL) and not other.holds(URL)
    assert other.take(URL) is None
    release()
    assert not mine.holds(URL)
    assert other.take(URL) is not None


def test_take_trailingSlash_isTheSameBrowser(tmp_path):
    release = gpu_lease.Leases(tmp_path).take(URL + "/")
    assert gpu_lease.Leases(tmp_path).take(URL) is None
    release()


def test_take_otherEndpoint_isIndependent(tmp_path):
    release = gpu_lease.Leases(tmp_path).take("http://a:1")
    assert gpu_lease.Leases(tmp_path).take("http://b:2") is not None
    release()


def test_take_twiceInOneProcess_isSharedUntilTheLastRelease(tmp_path):
    mine, other = gpu_lease.Leases(tmp_path), gpu_lease.Leases(tmp_path)
    first, second = mine.take(URL), mine.take(URL)
    first()
    first()                                  # idempotent: must not drop the second share
    assert other.take(URL) is None
    second()
    assert other.take(URL) is not None


def test_holder_namesTheProcess(tmp_path):
    mine, other = gpu_lease.Leases(tmp_path), gpu_lease.Leases(tmp_path)
    assert other.holder(URL) == "unknown"
    release = mine.take(URL)
    import os
    assert f"pid {os.getpid()}" in other.holder(URL) and os.getcwd() in other.holder(URL)
    assert "\n" not in other.holder(URL)
    release()


def test_take_killedHolder_isFreeAtOnce(tmp_path):
    code = ("import sys, time, pathlib; sys.path.insert(0, sys.argv[1]); import gpu_lease; "
            "r = gpu_lease.Leases(pathlib.Path(sys.argv[2])).take(sys.argv[3]); print('held', flush=True); time.sleep(60)")
    child = subprocess.Popen([sys.executable, "-c", code, str(Path(__file__).parent), str(tmp_path), URL],
                             stdout=subprocess.PIPE, text=True)
    try:
        assert child.stdout.readline().strip() == "held"
        assert gpu_lease.Leases(tmp_path).take(URL) is None
    finally:
        child.kill()
        child.wait()
    assert gpu_lease.Leases(tmp_path).take(URL) is not None


def test_shared_livesInTheUsersCache_notInTheTempDirectory():
    assert gpu_lease.SHARED.directory == Path.home() / ".cache" / "rhyflitzer" / "gpu-leases"


@pytest.mark.parametrize("closes", [True, False], ids=["browser_close", "playwright_exit_without_close"])
def test_release_with_realBrowser_freesTheLease(closes, tmp_path):
    """CI's own browser is never leased, so this is the only run there of the real release events."""
    from playwright.sync_api import sync_playwright
    mine, other = gpu_lease.Leases(tmp_path), gpu_lease.Leases(tmp_path)
    with sync_playwright() as p:
        browser = p.chromium.launch()
        mine.release_with(browser, mine.take(URL))
        browser.new_page().goto("about:blank")
        assert other.take(URL) is None
        if closes:
            browser.close()
            assert not mine.holds(URL)
    assert not mine.holds(URL)
    assert other.take(URL) is not None
