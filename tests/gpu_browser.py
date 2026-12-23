"""#324: the opt-in GPU browser (#304). With PW_CDP_ENDPOINT set and reachable, the tests' chromium.launch() connects to that
remote Chromium over CDP and the test servers listen on the LAN; unset or unreachable, nothing changes. conftest.py wires it.

Fallbacks: PW_CDP_FALLBACKS is an optional comma-separated list of further CDP endpoints (a second GPU browser). The primary
PW_CDP_ENDPOINT is tried first, with the restart/wait logic below; if it is down, each fallback is tried once, and the first that
answers is used (and stays first for the rest of the session). When PW_CDP_FALLBACKS is set and no listed browser answers, the run
fails with NoGpuBrowser: it never falls back to a local SwiftShader launch. CI does not set it, so CI behaves as before.
Local sessions get the variable from direnv; the endpoints themselves never go into the repo.

No SwiftShader: without a GPU browser (unset or unreachable) a local Chromium would render WebGL in software -- slow and
unrealistic. conftest.py then blocks every local chromium.launch() with SoftwareGlBlocked, always: there is no opt-out. Browser tests run
on the GPU browser (PW_CDP_ENDPOINT) or on the PR's Tests workflow (GPU runners)."""
import socket
import subprocess
import sys
import time
import urllib.request
from urllib.parse import urlparse

from playwright.sync_api import Error as PlaywrightError

ENV = "PW_CDP_ENDPOINT"
RESTART_ENV = "PW_CDP_RESTART"   # #746: a shell command that restarts the browser (CI sets it; the GPU browser's systemd restarts itself)
CONNECT_TIMEOUT_MS = 30000       # #746: Playwright's 180 s let one hung browser run every later test of a shard into its 30 min
FALLBACKS_ENV = "PW_CDP_FALLBACKS"   # comma-separated further endpoints, tried once each after PW_CDP_ENDPOINT
COMEBACK_S = 60                  # how long to wait for a browser that is restarting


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


def remote_launch(endpoint, original, restart=None, probe=reachable, run=run_shell, sleep=time.sleep, fallbacks=()):
    """A BrowserType.launch replacement: chromium connects to the GPU browser (its launch args don't apply there).
    #746: a browser that is gone is waited for (restarted first when `restart` is set); a connect that hangs restarts it
    once and connects again, so one dead browser costs one test instead of the rest of the shard.
    Fallbacks: when that first endpoint still fails, each fallback is tried once (no wait, no restart); the one that
    connects moves to the front, so later tests do not wait for the dead browser again."""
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

    def connect_in_order(chromium):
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

    def launch(self, *args, **kwargs):
        if self.name != "chromium":
            return original(self, *args, **kwargs)
        return connect_in_order(self)
    return launch


def gpu_launch(env, endpoint, original=None):
    """remote_launch wired from the environment. The restart command belongs to the primary browser: a fallback that was
    chosen at start-up is not restarted, and the primary then becomes one of its fallbacks."""
    primary = endpoint_from(env)
    restart = restart_from(env) if endpoint == primary else None
    fallbacks = [e for e in [primary, *fallbacks_from(env)] if e != endpoint]
    return remote_launch(endpoint, original, restart=restart, fallbacks=fallbacks)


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
