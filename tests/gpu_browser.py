"""#324: the opt-in GPU browser (#304). With PW_CDP_ENDPOINT set and reachable, the tests' chromium.launch() connects to that
remote Chromium over CDP and the test servers listen on the LAN; unset or unreachable, nothing changes. conftest.py wires it.

Fallbacks: PW_CDP_FALLBACKS is an optional comma-separated list of further CDP endpoints (a second GPU browser). The primary
PW_CDP_ENDPOINT is tried first, with the restart/wait logic below; if it is down, each fallback is tried once, and the first that
answers is used (and stays first for the rest of the session). When PW_CDP_FALLBACKS is set and no listed browser answers, the run
fails with NoGpuBrowser: it never falls back to a local SwiftShader launch. CI does not set it, so CI behaves as before.
Local sessions get the variable from direnv; the endpoints themselves never go into the repo.

No SwiftShader: without a GPU browser (unset or unreachable) a local Chromium would render WebGL in software -- slow and
unrealistic. conftest.py then blocks every local chromium.launch() with SoftwareGlBlocked, always: there is no opt-out. Browser tests run
on the GPU browser (PW_CDP_ENDPOINT) or on the PR's Tests workflow (GPU runners).

Lease (#2458): one client process per shared GPU browser. A full-world page is about 2 GB and the shared browsers' Chrome is
capped at 4608 MB, so a second client's pages get it OOM-killed -- and every open page dies each time. Every connect takes a
per-endpoint lease (tests/gpu_lease.py) and holds it until the browser goes away or the process dies; the next client then
takes the next free PW_CDP_FALLBACKS browser, or waits (poll every 2 s, a status line a minute, GpuBrowserBusy after
540 s). A busy browser is not a down one: it is never restarted (that would kill the holder's pages) and stays first
choice for the next launch; only a target that connected after a failed primary moves to the front. A browser on
127.0.0.1 (CI's own Chromium) is never leased, so CI behaves as before."""
import socket
import subprocess
import sys
import time
import urllib.request
from contextlib import contextmanager
from urllib.parse import urlparse

import gpu_lease
from playwright.sync_api import Error as PlaywrightError

ENV = "PW_CDP_ENDPOINT"
RESTART_ENV = "PW_CDP_RESTART"   # #746: a shell command that restarts the browser (CI sets it; the GPU browser's systemd restarts itself)
CONNECT_TIMEOUT_MS = 30000       # #746: Playwright's 180 s let one hung browser run every later test of a shard into its 30 min
FALLBACKS_ENV = "PW_CDP_FALLBACKS"   # comma-separated further endpoints, tried once each after PW_CDP_ENDPOINT
COMEBACK_S = 60                  # how long to wait for a browser that is restarting
LEASE_POLL_S = 2                 # #2458: poll a busy GPU browser this often
LEASE_NOTE_S = 60                # a status line naming the holders every this many waited seconds
LEASE_WAIT_S = 540               # give up after this many slept seconds (an agent's foreground command dies at 600 s)


def endpoint_from(env):
    value = (env.get(ENV) or "").strip()
    return value or None


def restart_from(env):
    value = (env.get(RESTART_ENV) or "").strip()
    return value or None


def fallbacks_from(env):
    parts = (env.get(FALLBACKS_ENV) or "").split(",")
    return [part.strip() for part in parts if part.strip()]


def local_launch_reason(env, warning):
    """Why the tests would fall back to a local (software) Chromium: the unreachable-endpoint warning, or no endpoint."""
    return warning or f"{ENV} is not set"


class SoftwareGlBlocked(RuntimeError):
    """A local Chromium would render WebGL in SwiftShader, and that is never allowed."""


def blocked_launch(original, reason):
    """A BrowserType.launch replacement for runs without a GPU browser: chromium refuses to start (it would be SwiftShader)."""
    def launch(self, *args, **kwargs):
        if self.name != "chromium":
            return original(self, *args, **kwargs)
        raise SoftwareGlBlocked(f"no GPU browser ({reason}), and a local Chromium would render in SwiftShader. Run on "
                                f"the GPU browser via {ENV}; pipeline agents do not run browser tests, the PR's Tests workflow "
                                f"runs them on the GPU runners.")
    return launch


class NoGpuBrowser(RuntimeError):
    """PW_CDP_FALLBACKS is set and neither the primary nor any fallback GPU browser answered."""


class GpuBrowserBusy(RuntimeError):
    """Every reachable GPU browser is leased by another process; connecting anyway would OOM-kill its Chrome."""


def reachable(endpoint, timeout=3):
    try:
        with urllib.request.urlopen(endpoint.rstrip("/") + "/json/version", timeout=timeout) as response:
            return response.status == 200
    except OSError:   # URLError, HTTPError, refused, timeout
        return False


def resolve_endpoint(env, probe=reachable):
    """(endpoint, warning). Without fallbacks: the primary, or the local browser when it is unreachable. With fallbacks: the
    first reachable endpoint of primary + fallbacks, NoGpuBrowser when none answers."""
    endpoint = endpoint_from(env)
    fallbacks = fallbacks_from(env) if endpoint else []
    if endpoint is None:
        return None, None
    if probe(endpoint):
        return endpoint, None
    if not fallbacks:
        return None, f"{ENV}={endpoint} is not reachable; using the local browser"
    for fallback in fallbacks:
        if probe(fallback):
            return fallback, f"{ENV}={endpoint} is not reachable; using the fallback GPU browser {fallback}"
    raise NoGpuBrowser(f"{ENV}={endpoint} and every endpoint in {FALLBACKS_ENV} are unreachable")


def is_remote(endpoint):
    """#879: a browser on another machine opens the test pages on a LAN address, never on localhost."""
    return endpoint is not None and urlparse(endpoint).hostname not in ("127.0.0.1", "localhost")


def lan_host_for(endpoint):
    """The local IPv4 address this machine uses to reach the endpoint's host (a UDP connect sends nothing)."""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect((urlparse(endpoint).hostname, 9))
        return s.getsockname()[0]
    finally:
        s.close()


def bind_for(endpoint):
    if endpoint is None:
        return "127.0.0.1", "127.0.0.1"
    return "0.0.0.0", lan_host_for(endpoint)


def run_shell(command):
    subprocess.run(command, shell=True, check=False, timeout=COMEBACK_S)


def _holders(busy, leases):
    """The busy endpoints and who holds them, for waiting and give-up messages."""
    return "; ".join(f"{target} ({leases.holder(target)})" for target in busy)


def _wait_for_a_free_browser(busy, leases, sleep, slept):
    """#2458, shared by remote_launch and leased_endpoint: one turn of waiting while every reachable GPU browser is
    leased by another process. Polls every LEASE_POLL_S, prints a status line with the holders at the first wait and
    every LEASE_NOTE_S, raises GpuBrowserBusy (naming them) after LEASE_WAIT_S slept seconds -- counted slept seconds,
    not clock ones. Returns the slept total after this turn."""
    if slept >= LEASE_WAIT_S:
        raise GpuBrowserBusy(f"every GPU browser is busy after {slept} s: {_holders(busy, leases)}. Wait for that "
                             f"run to finish or stop it; this client never connects without a lease.")
    if slept == 0 or (slept + LEASE_POLL_S) % LEASE_NOTE_S == 0:
        print(f"GPU browser: {_holders(busy, leases)} busy, waiting ({slept + LEASE_POLL_S} of {LEASE_WAIT_S} s)", flush=True)
    sleep(LEASE_POLL_S)
    return slept + LEASE_POLL_S


def _pass_targets(order, leases):
    """The endpoints this process already holds come first, so a second browser of the same run joins the first."""
    held = [target for target in order if leases.holds(target)]
    return held + [target for target in order if target not in held]


def remote_launch(endpoint, original, restart=None, probe=reachable, run=run_shell, sleep=time.sleep, fallbacks=(), leases=None):
    """A BrowserType.launch replacement: chromium connects to the GPU browser (its launch args don't apply there).
    #746: a browser that is gone is waited for (restarted first when `restart` is set); a connect that hangs restarts it
    once and connects again, so one dead browser costs one test instead of the rest of the shard.
    Fallbacks: when that first endpoint still fails, each fallback is tried once (no wait, no restart); the one that
    connects moves to the front, so later tests do not wait for the dead browser again.
    #2458: with `leases`, every target is leased before the connect; a busy one is skipped without a probe or a restart
    and stays first choice, and a launch where every target is busy waits like the module docstring says."""
    order = [endpoint, *[f for f in fallbacks if f != endpoint]]

    def wait_for_browser(target):
        for _ in range(COMEBACK_S):
            if probe(target):
                return
            sleep(1)

    def recover(target):
        if restart:
            run(restart)
        wait_for_browser(target)

    def connect_with_recovery(chromium, target):
        if not probe(target):
            recover(target)
        try:
            return chromium.connect_over_cdp(target, timeout=CONNECT_TIMEOUT_MS)
        except PlaywrightError:
            recover(target)
            return chromium.connect_over_cdp(target, timeout=CONNECT_TIMEOUT_MS)

    def connect_once(chromium, target):
        if not probe(target):
            raise PlaywrightError(f"{target} is not reachable")
        return chromium.connect_over_cdp(target, timeout=CONNECT_TIMEOUT_MS)

    def connect(chromium, target, launch_state):
        """The primary's connect while it is still first in the order: recovery on the first attempt that reaches it in
        this launch (a busy pass does not use it up), a plain connect on every later one."""
        if target == endpoint and order[0] == endpoint and launch_state["recover"]:
            launch_state["recover"] = False
            return connect_with_recovery(chromium, target)
        return connect_once(chromium, target)

    def connect_without_lease(chromium):
        failures = []
        for index, target in enumerate(order):
            try:
                browser = connect_with_recovery(chromium, target) if index == 0 and target == endpoint else connect_once(chromium, target)
            except PlaywrightError as error:
                failures.append(error)
                continue
            if index:
                order.insert(0, order.pop(index))
                print(f"GPU browser: {ENV} is down, using the fallback {target}", flush=True)
            return browser
        if len(order) == 1:
            raise failures[0]
        raise NoGpuBrowser(f"no GPU browser answered ({len(order)} tried)") from failures[-1]

    def leased_pass(chromium, launch_state):
        """One pass over held-first then order: (browser, busy, failures). A target's lease is released when its connect
        fails, and bound to the browser when it succeeds."""
        pass_state, busy, failures = {"first-failed": False}, [], []
        for target in _pass_targets(order, leases):
            release = leases.take(target)
            if release is None:
                busy.append(target)
                continue
            try:
                browser = connect(chromium, target, launch_state)
            except BaseException as error:
                release()
                if not isinstance(error, PlaywrightError):
                    raise
                failures.append(error)
                pass_state["first-failed"] = pass_state["first-failed"] or target == order[0]
                continue
            spill_note(target, pass_state, busy)
            leases.release_with(browser, release)
            return browser, busy, failures
        return None, busy, failures

    def spill_note(target, pass_state, busy):
        """The line for a launch that landed beyond the first target: today's "is down" note and the reorder after a
        failed primary, the holder after a busy one -- and no reorder then: a busy browser is not down."""
        if target == order[0]:
            return
        if order[0] in busy:
            print(f"GPU browser: {order[0]} is busy ({leases.holder(order[0])}), using {target}", flush=True)
        elif pass_state["first-failed"]:
            order.insert(0, order.pop(order.index(target)))
            print(f"GPU browser: {ENV} is down, using the fallback {target}", flush=True)

    def connect_leased(chromium):
        launch_state, slept = {"recover": True}, 0
        while True:
            browser, busy, failures = leased_pass(chromium, launch_state)
            if browser is not None:
                return browser
            if not busy:
                if len(order) == 1:
                    raise failures[0]
                raise NoGpuBrowser(f"no GPU browser answered ({len(order)} tried)") from failures[-1]
            slept = _wait_for_a_free_browser(busy, leases, sleep, slept)

    def launch(self, *args, **kwargs):
        if self.name != "chromium":
            return original(self, *args, **kwargs)
        if leases is None:
            return connect_without_lease(self)
        return connect_leased(self)
    return launch


def gpu_launch(env, endpoint, original=None):
    """remote_launch wired from the environment. The restart command belongs to the primary browser: a fallback that was
    chosen at start-up is not restarted, and the primary then becomes one of its fallbacks. #2458: a shared browser is
    leased; one on this machine (CI's own Chromium) is not."""
    primary = endpoint_from(env)
    restart = restart_from(env) if endpoint == primary else None
    fallbacks = [e for e in [primary, *fallbacks_from(env)] if e != endpoint]
    leases = gpu_lease.SHARED if is_remote(endpoint) else None
    return remote_launch(endpoint, original, restart=restart, fallbacks=fallbacks, leases=leases)


def require_endpoint(env, probe=reachable):
    """#2381, for scripts: the GPU browser to use, or exit. A script never starts a local Chromium (it would be SwiftShader)."""
    try:
        endpoint, warning = resolve_endpoint(env, probe)
    except NoGpuBrowser as error:
        raise SystemExit(_no_gpu_message(error)) from error
    if endpoint is None:
        primary = endpoint_from(env)
        raise SystemExit(_no_gpu_message(f"{ENV}={primary} is not reachable" if primary else f"{ENV} is not set"))
    if warning:
        print(warning, file=sys.stderr)
    return endpoint


def _no_gpu_message(reason):
    return (f"no GPU browser ({reason}). This script never starts a local Chromium: it would render in SwiftShader. "
            f"Set {ENV} to a running GPU browser and check it with scripts/gpu_browser_check.py.")


def connect(chromium, endpoint, env):
    """#2381, for scripts: Playwright's chromium connected to the GPU browser, with the tests' restart and fallbacks."""
    return gpu_launch(env, endpoint)(chromium)


def _first_free_endpoint(targets, probe, leases):
    """(endpoint, release, busy) for the first target that is leased (a browser on this machine never is) and answers its
    probe; a busy target is noted, one whose probe fails is released and passed by. (None, None, busy) when none did."""
    busy = []
    for target in targets:
        release = leases.take(target) if is_remote(target) else (lambda: None)
        if release is None:
            busy.append(target)
            continue
        if probe(target):
            return target, release, busy
        release()
    return None, None, busy


def _lease_an_endpoint(targets, probe, leases, sleep):
    """The first up and free target, under the shared waiting rules (#2458); SystemExit when none is reachable."""
    slept = 0
    while True:
        target, release, busy = _first_free_endpoint(targets, probe, leases)
        if target is not None:
            return target, release
        if not busy:
            raise SystemExit(_no_gpu_message(f"no listed browser is reachable ({len(targets)} tried)"))
        slept = _wait_for_a_free_browser(busy, leases, sleep, slept)


@contextmanager
def leased_endpoint(env, probe=reachable, sleep=time.sleep, leases=gpu_lease.SHARED):
    """#2458, for tools on the async API: the first up and free GPU browser, and the lease on it for the whole block.
    No restart, no comeback wait; a browser on this machine (CI's own Chromium) is never leased."""
    endpoint = endpoint_from(env)
    if endpoint is None:
        raise SystemExit(_no_gpu_message(f"{ENV} is not set"))
    target, release = _lease_an_endpoint([endpoint, *fallbacks_from(env)], probe, leases, sleep)
    try:
        yield target
    finally:
        release()
