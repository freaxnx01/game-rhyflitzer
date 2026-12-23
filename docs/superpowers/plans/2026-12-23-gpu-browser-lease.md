# GPU Browser Lease Implementation Plan (#2458)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** At most one client process uses a shared GPU browser at a time; the next one takes a free fallback or waits, instead of getting Chrome OOM-killed.

**Architecture:** A new module `tests/gpu_lease.py` holds an `flock` per endpoint. `remote_launch` in `tests/gpu_browser.py` takes the lease before it connects and releases it when the browser goes away; `gpu_launch` turns this on for browsers on another machine only. Two tools that connect on their own move onto the shared helpers.

**Tech Stack:** Python 3 standard library (`fcntl`), Playwright 1.63 over CDP, pytest.

**Spec:** `docs/superpowers/specs/2026-12-23-gpu-browser-lease-design.md`

## Global Constraints

- Values: poll every 2 s, status line every 60 s, give up after 540 s, lock directory `~/.cache/rhyflitzer/gpu-leases`.
- Never connect without a lease when leases are on. No environment variable turns the lease off.
- A browser on `127.0.0.1` / `localhost` is never leased: CI behaviour does not change. Do not touch `.github/workflows/`.
- Import `fcntl` inside the function that locks: the Windows CI runners import these modules.
- Never write a real GPU browser address into the repo. Tests use `http://a:1`, `http://b:2`, `http://gpu:9223`.
- Pipeline agents never start a local Chromium (AGENT-NOTES.md, "No SwiftShader"). The PR's `Tests` run is the evidence for the browser test.
- No new package, no game code, no `CHANGELOG.md` entry (nothing changes for the player).

## Review Focus

- The holder is killed (`kill -9`, OOM): the endpoint is free at once. Pinned in Task 1.
- A test fails before `browser.close()`: the lease must not stay until the pytest session ends. Pinned in Task 1.
- The primary is busy and nothing is down: no `PW_CDP_RESTART`, which would kill the other client's page. Pinned in Task 2.
- The primary was busy, is then released and is just restarting: the client still gets the 60 s comeback wait. Pinned in Task 2.
- Two browsers in one test (`tests/test_multiplayer_lobby.py` style): no self-deadlock, both on one endpoint. Pinned in Tasks 1 and 2.

---

### Task 1: The lease

**Files:** `tests/gpu_lease.py`, `tests/test_gpu_lease.py`, `tests/select_tests.py`

**Interfaces:**
- Consumes: nothing.
- Produces: `class Leases(directory: Path)` with attribute `directory` and methods `take(endpoint: str) -> Callable[[], None] | None`, `holds(endpoint: str) -> bool`, `holder(endpoint: str) -> str`, `release_with(browser, release) -> None`; module constant `SHARED: Leases`.

- [ ] **Step 1: Write the failing tests** in `tests/test_gpu_lease.py`

```python
"""#2458: one client process per shared GPU browser. The lease itself is Linux-only (the shared browsers' clients run there)."""
import subprocess
import sys
from pathlib import Path

import pytest

pytest.importorskip("fcntl")
import gpu_lease  # noqa: E402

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
```

- [ ] **Step 2: Run them, expect FAIL** (`No module named 'gpu_lease'`): `python3 -m pytest tests/test_gpu_lease.py -q -k "not realBrowser"`

- [ ] **Step 3: Implement `tests/gpu_lease.py`**

Decisions the tests do not show:
- The module docstring says why: #2458, about 2 GB per full-world page, Chrome capped at 4608 MB.
- The lock file is `<directory>/<host>_<port>.lock` from `urlparse(endpoint)`; create the directory in `take`.
- Open with mode `"a+"`, then `fcntl.flock(f, LOCK_EX | LOCK_NB)`; on `BlockingIOError` close the file and return `None`. Truncate and write the holder line only **after** the lock is held, and flush. Any other `OSError` propagates: no lease must never look like a free browser.
- Never delete the lock file. Deleting it lets two processes lock two different files of the same name.
- Holder line: `pid <pid> since <YYYY-MM-DD HH:MM:SS> in <cwd>: <sys.argv joined by spaces, first 120 characters, newlines as spaces>`. `holder` returns `"unknown"` for a missing or empty file.
- Shares are a count per lock file, guarded by a `threading.Lock`; each `take` returns its own once-only `release`.
- `release_with` needs both events:

```python
def release_with(self, browser, release):
    """Release when the browser disconnects (close, crash) or when Playwright stops. A failing test leaves sync_playwright()
    without closing its browser, and then `disconnected` never fires: only the connection's own close event does."""
    browser.on("disconnected", lambda *_: release())
    browser._impl_obj._connection.on("close", lambda *_: release())
```

- [ ] **Step 4: Run again, expect PASS**: the command from Step 2. The two `realBrowser` cases run on the PR's GPU shards.

- [ ] **Step 5:** add `f"{TESTS}/gpu_lease.py"` to `TOOLING` in `tests/select_tests.py`, next to `gpu_browser.py`. Run `python3 -m pytest tests/test_select_tests.py -q`, expect PASS.

- [ ] **Step 6: Commit** `test(infra): add a lease per shared GPU browser (#2458)`

### Task 2: Lease at connect, spill over, wait

**Files:** `tests/gpu_browser.py`, `tests/test_gpu_browser.py`

**Interfaces:**
- Consumes: `gpu_lease.SHARED` and the `Leases` methods from Task 1.
- Produces: `remote_launch(endpoint, original, restart=None, probe=reachable, run=run_shell, sleep=time.sleep, fallbacks=(), leases=None)`; `leased_endpoint(env, probe=reachable, sleep=time.sleep, leases=gpu_lease.SHARED)`, a context manager yielding the endpoint `str`; `class GpuBrowserBusy(RuntimeError)`; constants `LEASE_POLL_S = 2`, `LEASE_NOTE_S = 60`, `LEASE_WAIT_S = 540`.

- [ ] **Step 1: Write the failing tests**, appended to `tests/test_gpu_browser.py` (`_PerEndpointType` exists there)

```python
# ---------- #2458: one client process per shared GPU browser ----------

class _FakeLeases:
    """`busy` endpoints belong to another process."""
    def __init__(self, busy=(), held=()):
        self.busy, self.held, self.taken, self.released, self.bound = set(busy), set(held), [], [], []

    def take(self, endpoint):
        if endpoint in self.busy:
            return None
        self.taken.append(endpoint)
        return lambda: self.released.append(endpoint)

    def holds(self, endpoint):
        return endpoint in self.held

    def holder(self, endpoint):
        return f"pid 7 on {endpoint}"

    def release_with(self, browser, release):
        self.bound.append(browser)


def _leased_launch(leases, up=("http://a:1", "http://b:2"), restart=None, calls=None, sleep=lambda s: None, probe=None):
    return gpu_browser.remote_launch("http://a:1", original=None, restart=restart, fallbacks=["http://b:2"], leases=leases,
                                     probe=probe or (lambda e: e in up), run=lambda c: calls.append(c), sleep=sleep)


def test_lease_freePrimary_isLeasedUntilTheBrowserGoes():
    leases = _FakeLeases()
    assert _leased_launch(leases)(_PerEndpointType()) == "browser at http://a:1"
    assert leases.taken == ["http://a:1"] and leases.released == [] and leases.bound == ["browser at http://a:1"]


def test_lease_busyPrimary_spillsWithoutTouchingIt(capsys):
    calls, probed, chromium = [], [], _PerEndpointType()
    launch = _leased_launch(_FakeLeases(busy={"http://a:1"}), restart="restart-chrome", calls=calls,
                            probe=lambda e: probed.append(e) or True)
    assert launch(chromium) == "browser at http://b:2"
    assert calls == [] and "http://a:1" not in probed and chromium.tried == ["http://b:2"]
    out = capsys.readouterr().out
    assert "busy" in out and "pid 7 on http://a:1" in out and "is down" not in out


def test_lease_busyPrimary_staysFirstForTheNextTest():
    leases, chromium = _FakeLeases(busy={"http://a:1"}), _PerEndpointType()
    launch = _leased_launch(leases)
    launch(chromium)
    leases.busy.clear()
    assert launch(chromium) == "browser at http://a:1"


def test_lease_allBusy_waitsForTheFirstFreeBrowser():
    leases, waits = _FakeLeases(busy={"http://a:1", "http://b:2"}), []

    def sleep(seconds):
        waits.append(seconds)
        if len(waits) == 3:
            leases.busy.discard("http://b:2")
    assert _leased_launch(leases, sleep=sleep)(_PerEndpointType()) == "browser at http://b:2"
    assert waits == [gpu_browser.LEASE_POLL_S] * 3


def test_lease_allBusyTooLong_failsNamingTheHolders_andNeverConnects():
    chromium, waits = _PerEndpointType(), []
    with pytest.raises(gpu_browser.GpuBrowserBusy) as caught:
        _leased_launch(_FakeLeases(busy={"http://a:1", "http://b:2"}), sleep=waits.append)(chromium)
    assert "pid 7 on http://a:1" in str(caught.value) and "pid 7 on http://b:2" in str(caught.value)
    assert chromium.tried == [] and sum(waits) == gpu_browser.LEASE_WAIT_S


def test_lease_failedConnect_isReleasedBeforeTheFallback():
    leases = _FakeLeases()
    assert _leased_launch(leases)(_PerEndpointType(down={"http://a:1"})) == "browser at http://b:2"
    assert leases.taken == ["http://a:1", "http://b:2"] and leases.released == ["http://a:1"]


def test_lease_primaryDownAndFallbackBusy_waitsForTheFallback():
    leases = _FakeLeases(busy={"http://b:2"})
    launch = _leased_launch(leases, up={"http://b:2"}, sleep=lambda s: s == gpu_browser.LEASE_POLL_S and leases.busy.clear())
    assert launch(_PerEndpointType(up={"http://b:2"})) == "browser at http://b:2"


def test_lease_primaryRestartingWhenReleased_isStillWaitedFor():
    """The holder's page got Chrome OOM-killed: the primary is free but not back yet."""
    leases, state = _FakeLeases(busy={"http://a:1", "http://b:2"}), {"up": False}

    def sleep(seconds):
        if seconds == gpu_browser.LEASE_POLL_S:
            leases.busy.discard("http://a:1")
        else:
            state["up"] = True               # the comeback wait sleeps 1 s at a time
    assert _leased_launch(leases, sleep=sleep, probe=lambda e: state["up"])(_PerEndpointType()) == "browser at http://a:1"


def test_lease_secondBrowserOfAProcess_joinsTheFirst():
    leases = _FakeLeases(held={"http://b:2"})
    assert _leased_launch(leases)(_PerEndpointType()) == "browser at http://b:2"


ENV_AB = {"PW_CDP_ENDPOINT": "http://a:1", "PW_CDP_FALLBACKS": "http://b:2"}


def test_leased_endpoint_busyPrimary_yieldsTheFallback_andReleasesAfterTheBlock():
    leases = _FakeLeases(busy={"http://a:1"})
    with gpu_browser.leased_endpoint(ENV_AB, probe=lambda e: True, leases=leases) as endpoint:
        assert endpoint == "http://b:2" and leases.released == []
    assert leases.released == ["http://b:2"]


def test_leased_endpoint_errorInTheBlock_stillReleases():
    leases = _FakeLeases()
    with pytest.raises(ValueError):
        with gpu_browser.leased_endpoint(ENV_AB, probe=lambda e: True, leases=leases):
            raise ValueError
    assert leases.released == ["http://a:1"]


@pytest.mark.parametrize("env, reason", [({}, "PW_CDP_ENDPOINT is not set"), (ENV_AB, "no listed browser is reachable")])
def test_leased_endpoint_noBrowser_exits(env, reason):
    with pytest.raises(SystemExit) as stop:
        with gpu_browser.leased_endpoint(env, probe=lambda e: False, leases=_FakeLeases()):
            pytest.fail("entered without a browser")
    assert "no GPU browser" in str(stop.value) and reason in str(stop.value)


def test_leased_endpoint_localBrowser_takesNoLease():
    leases = _FakeLeases(busy={"http://127.0.0.1:9222"})
    with gpu_browser.leased_endpoint({"PW_CDP_ENDPOINT": "http://127.0.0.1:9222"}, probe=lambda e: True, leases=leases) as endpoint:
        assert endpoint == "http://127.0.0.1:9222" and leases.taken == []


def test_gpu_launch_localBrowser_isNotLeased(monkeypatch):
    options = _launch_options(monkeypatch, {"PW_CDP_ENDPOINT": "http://127.0.0.1:9222"}, "http://127.0.0.1:9222")
    assert options["leases"] is None
```

- [ ] **Step 2: Extend the contract of the two existing `gpu_launch` tests.** This is a deliberate change of what they pin, not a test bent to pass: `test_gpu_launch_restarts_the_primary_and_keeps_the_fallbacks` and `test_gpu_launch_never_restarts_a_fallback` compare every option, so both expected dicts gain `"leases": gpu_lease.SHARED` (add `import gpu_lease`). No other existing test changes.

- [ ] **Step 3: Run, expect FAIL**: `python3 -m pytest tests/test_gpu_browser.py -q` (unknown argument `leases`, no `leased_endpoint`).

- [ ] **Step 4: Implement in `tests/gpu_browser.py`**

- `leases=None` keeps today's behaviour exactly; every existing test must pass unchanged apart from Step 2.
- One launch makes passes over the targets. A pass visits the targets this process `holds` first, then `order`. Per target: `take` first; `None` means busy, go on without a probe. After a successful connect call `leases.release_with(browser, release)`. If the connect raises anything (`BaseException`, so Ctrl-C too), call `release()` before going on or re-raising.
- `connect_with_recovery` applies to the primary under today's condition (it is `endpoint` and first in `order`), and only for the first attempt that reaches it in this launch. A busy pass does not use it up. Later attempts use `connect_once`.
- Only a target that connected after `order[0]` **failed** moves to the front and prints today's "is down" line. After a busy `order[0]` the order stays, and the line is `GPU browser: <endpoint> is busy (<holder>), using <target>`.
- End of a pass without a browser: nothing busy means today's errors; something busy means `sleep(LEASE_POLL_S)` and another pass. Count the slept seconds, not the clock. Print a waiting line with the holders at the first wait and every `LEASE_NOTE_S`. After `LEASE_WAIT_S` slept seconds raise `GpuBrowserBusy` with the holder of every busy endpoint and the hint that a finished run frees it.
- Put the wait loop into one helper that `remote_launch` and `leased_endpoint` both use; keep functions at 20 lines or less.
- `gpu_launch` passes `leases=gpu_lease.SHARED if is_remote(endpoint) else None`.
- `leased_endpoint`: primary, then fallbacks; a target counts when `take` succeeds and `probe` answers, otherwise release and go on. No restart, no comeback wait. Failures use `_no_gpu_message` in a `SystemExit`; the reason when none answers contains `no listed browser is reachable`. It ignores leases for an endpoint that is not `is_remote`.
- Add a "Lease (#2458)" paragraph to the module docstring: who holds what, for how long, and why busy is not down.

- [ ] **Step 5: Run, expect PASS**: `python3 -m pytest tests/test_gpu_browser.py tests/test_gpu_lease.py -q -k "not realBrowser"`

- [ ] **Step 6: Commit** `test(infra): spill to a free GPU browser or wait when one is in use (#2458)`

### Task 3: Tools use the lease, and a guard keeps it so

**Files:** `poc/webgpu-zuerich/tools/patrol_shots.py`, `tools/load_peak.py`, `tests/test_scripts_gpu_browser.py`

**Interfaces:**
- Consumes: `gpu_browser.connect(chromium, endpoint, env)` (exists), `gpu_browser.leased_endpoint(env)` from Task 2.
- Produces: nothing for later tasks.

- [ ] **Step 1: Write the failing test** in `tests/test_scripts_gpu_browser.py`

```python
def test_no_tool_connects_past_the_lease():
    """#2458: a raw connect_over_cdp puts a second full-world page on a busy GPU browser and gets Chrome OOM-killed."""
    allowed = {"scripts/gpu_browser_check.py",   # a health check must work on a busy browser
               "tools/load_peak.py"}             # async API, inside gpu_browser.leased_endpoint
    files = [path for folder in ("scripts", "tools", "poc") for path in sorted((ROOT / folder).rglob("*.py"))]
    raw = {path.relative_to(ROOT).as_posix() for path in files if "connect_over_cdp(" in path.read_text(encoding="utf-8")}
    assert raw - allowed == set(), "use gpu_browser.connect or gpu_browser.leased_endpoint (tests/gpu_browser.py)"
    assert "gpu_browser.leased_endpoint(" in (ROOT / "tools/load_peak.py").read_text(encoding="utf-8")
```

- [ ] **Step 2: Run, expect FAIL** naming `patrol_shots.py`: `python3 -m pytest tests/test_scripts_gpu_browser.py -q -k lease`

- [ ] **Step 3: Implement**
- `patrol_shots.open_browser(p, endpoint)`: with an endpoint, return `gpu_browser.connect(p.chromium, endpoint, os.environ)`; the `Refused` branch stays. `cutting_ends_shots.py` imports this function and needs no change.
- `tools/load_peak.py`: `run(query)` becomes `run(query, endpoint)` and loses its endpoint check; `main` calls it inside `with gpu_browser.leased_endpoint(os.environ) as endpoint:`. The wait then happens before the event loop starts. Unset `PW_CDP_ENDPOINT` still exits with a message (from `leased_endpoint`).

- [ ] **Step 4: Run, expect PASS**: `python3 -m pytest tests/test_scripts_gpu_browser.py tests/test_poc_backends.py -q`, and `env -u PW_CDP_ENDPOINT python3 tools/load_peak.py` exits non-zero with "no GPU browser (PW_CDP_ENDPOINT is not set)".

- [ ] **Step 5: Commit** `test(infra): route the raw CDP tools through the GPU browser lease (#2458)`

### Task 4: Tell the agents

**Files:** `AGENT-NOTES.md`

- [ ] **Step 1:** In the GPU browser section (the list with `PW_CDP_ENDPOINT` and `PW_CDP_RESTART`), replace the bullet "Not measured yet (… two sessions sharing it)" with "Not measured yet (maintainer, homelab only): the full suite on the GPU browser." and add these bullets:

```markdown
- **One client per GPU browser (#2458).** A full-world page takes about 2 GB and Chrome is capped at 4608 MB, so two of them
  get it OOM-killed. `tests/gpu_browser.py` leases the browser per process (a file lock in `~/.cache/rhyflitzer/gpu-leases`,
  freed when the browser closes or the process dies). When it is busy, the next client takes a free `PW_CDP_FALLBACKS`
  browser, or waits up to 9 minutes and then fails with `GpuBrowserBusy`, which names the holder. That is a queue, not a
  defect: wait for that run or stop it, never connect past it. CI is not leased (each job has its own Chromium).
- **Throwaway harnesses (scouts, probes) use the same helper**, never a raw `connect_over_cdp`, and open one full-world page at a time:
  `endpoint = gpu_browser.require_endpoint(os.environ)`, then `browser = gpu_browser.connect(p.chromium, endpoint, os.environ)`,
  and `browser.close()` as soon as the page work is done. With the async API:
  `with gpu_browser.leased_endpoint(os.environ) as endpoint:` around the whole run.
- A run that must stay on the primary's hardware (`tests/test_r1_look.py`, the fps checks) sets `PW_CDP_FALLBACKS=` (empty):
  it then waits for the primary instead of moving to another GPU.
```

- [ ] **Step 2:** In the bullet "Local GPU browsers (`tests/gpu_browser.py`)" add after "stays first for the session": "A browser that is only busy is skipped for that one launch (#2458)."

- [ ] **Step 3: Verify**: `grep -c "2458" AGENT-NOTES.md` prints at least `2`, and `git diff main -- AGENT-NOTES.md` adds no IP address.

- [ ] **Step 4: Commit** `docs(agent-notes): describe the GPU browser lease (#2458)`

### Task 5: Verify

**Files:** none (verification only)

- [ ] **Step 1:** `python3 -m pytest tests/test_gpu_lease.py tests/test_gpu_browser.py tests/test_gpu_browser_check.py tests/test_scripts_gpu_browser.py tests/test_select_tests.py -q -k "not realBrowser"`: PASS.
- [ ] **Step 2:** Push and open the PR. In its `Tests` run both `test_release_with_realBrowser_freesTheLease` cases must be **passed** on a Linux shard (they are skipped on Windows). If they landed on Windows, say in the PR body that a maintainer has to dispatch them with `pool=linux`.
- [ ] **Step 3:** Put this post-merge check for the maintainer into the PR body: on agent-dev start two full-world runs at the same time (`python3 -m pytest tests/test_attract.py -q -s -k <one full_world test>`). The second prints "is busy" and uses a fallback, and Chrome on the primary is not restarted.
