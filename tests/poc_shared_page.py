"""#1763: one loaded Zürich PoC page that several page tests share, with a verified reset in between.

Loading the page builds the world (the start ring of tiles, 10 to 20 s), and most tests then check something in a few seconds. So
the tests of a module share one page per backend and URL query: tests/test_poc_webgpu_zuerich.py's `poc_page` fixture hands it out,
and `open_rendered_page` calls `SharedPage.open` instead of a goto. `open` runs `window.__poc.reset()` (main.js: the car back at
the start pose, the look, dialogs, maps, patrol, drive, flight and recording stopped, the PoC's localStorage keys and the counters
cleared, then the start tiles settled), compares `window.__poc.stateFingerprint()` with the one taken right after the fresh load and,
on any difference, loads the page afresh instead of carrying the state on. The differing fields are logged, so a leak a test leaves
behind shows up as a reload with a name, never as a silent state a later test inherits.

The pure comparison is here; the page's side is poc/webgpu-zuerich/js/zuerich-poc-fingerprint.js (node-tested).
"""
import sys

from playwright.sync_api import Error as PlaywrightError

VIEWPORT = {"width": 1024, "height": 640}
FINGERPRINT = "() => window.__poc.stateFingerprint()"
# a promise that never settles (a teleport that waits for tiles for good) must end the reset, not the whole run
RESET_TIMEOUT_MS = 180000
# a fresh load starts the max counters from the load itself; `reset()` zeroes them, so that is what a reset page is held to
ZEROED_BY_RESET = ("maxBuildMs", "maxStepMs")
# keys a failed test may leave held in Playwright's keyboard
HELD_KEYS = ("KeyW", "KeyA", "KeyS", "KeyD", "KeyB", "Space", "Tab", "Shift", "Control")


def expected_after_reset(baseline):
    """The fingerprint a reset page must show: the fresh load's, with the counters a reset zeroes at 0."""
    return {**baseline, **{key: 0 for key in ZEROED_BY_RESET if key in baseline}}


def fingerprint_diff(expected, actual, path=""):
    """The fields in which two fingerprints differ, as 'path: expected -> actual' lines (empty when they are the same)."""
    if isinstance(expected, dict) and isinstance(actual, dict):
        out = []
        for key in sorted(set(expected) | set(actual)):
            out += fingerprint_diff(expected.get(key), actual.get(key), f"{path}.{key}" if path else key)
        return out
    return [] if expected == actual else [f"{path}: {expected!r} -> {actual!r}"]


def log_line(text):
    print(f"POC_SHARED_PAGE {text}", file=sys.stderr, flush=True)


class SharedPage:
    """The shared page of one backend: `page` stays the same Playwright Page object for good (tests hold it), a reload is a goto."""

    def __init__(self, page, backend):
        self.page = page
        self.backend = backend
        self.key = None            # the URL query the page was loaded with (open_rendered_page's `extra`)
        self.baseline = None       # the fingerprint right after the fresh load, tiles settled
        self.reloads = []          # one entry per reload the fingerprint (or a failed reset) caused: the differing fields
        self.listeners = []        # (event, handler) pairs of watch_console_errors, removed when the test is over

    def reusable(self, key):
        return self.baseline is not None and self.key == key

    def open(self, key, load):
        """The page ready for a test: reset when it holds the same load, loaded afresh by `load(page, key)` otherwise or when the
        reset's result differs from the fresh load's. Returns what `load` returns (the page's state)."""
        if self.reusable(key):
            problems = self.recycle()
            if not problems:
                return self.page.evaluate("window.__poc.state()")
            self.reloads.append(problems)
            log_line(f"{self.backend} reload {len(self.reloads)}: {'; '.join(problems)}")
        return self.load(key, load)

    def load(self, key, load):
        self.baseline = None
        state = load(self.page, key)
        self.page.evaluate("window.__poc.settle()")   # the baseline is the settled start, as a reset leaves it
        self.baseline = self.page.evaluate(FINGERPRINT)
        self.key = key
        return state

    def recycle(self):
        """Resets the page; the differing fields (or the failure) as lines, empty when it matches the fresh load."""
        try:
            self.release_keys()
            self.page.set_viewport_size(VIEWPORT)
            actual = self.run_reset()
        except PlaywrightError as error:
            return [f"reset failed: {str(error).splitlines()[0]}"]
        return fingerprint_diff(expected_after_reset(self.baseline), actual)

    def release_keys(self):
        for code in HELD_KEYS:
            self.page.keyboard.up(code)

    def run_reset(self):
        self.page.evaluate("() => { window.__pocReset = undefined; window.__poc.reset().then((fingerprint) => { window.__pocReset = fingerprint; }); }")
        self.page.wait_for_function("() => window.__pocReset !== undefined", timeout=RESET_TIMEOUT_MS)
        return self.page.evaluate("window.__pocReset")

    def watch(self, event, handler):
        self.page.on(event, handler)
        self.listeners.append((event, handler))

    def drop_listeners(self):
        for event, handler in self.listeners:
            self.page.remove_listener(event, handler)
        self.listeners.clear()
