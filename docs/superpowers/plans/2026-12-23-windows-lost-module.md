# Windows Lost Module Request Implementation Plan (#2388)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Browser tests on the Windows GPU runners stop losing a module request at page load, and any lost request is named in the test log.

**Architecture:** The test file server keeps connections open (HTTP/1.1), so a page load needs a few connections instead of about 240. A new context hook prints failed requests on stderr, next to the existing WebGL context-loss hook.

**Tech Stack:** Python 3.12 `http.server`, pytest, Playwright sync API.

**Spec:** `docs/superpowers/specs/2026-12-23-windows-lost-module-design.md`

## Global Constraints

- No retries, no page reloads, no longer timeouts, no weakened console-error assertions.
- HTTP/1.1 goes on the handler class, never on `FixtureHTTPServer`: `tests/test_gpu_browser.py` has a handler without `Content-Length` that would hang.
- No idle `timeout` on the handler: it can close a connection just as the browser reuses it.
- No change to `.github/workflows/`, `tools/windows-runner/`, `scripts/`, runner labels or game code.
- No `CHANGELOG.md` entry (nothing changes for the player). No new package.
- Pipeline agents never start a browser (AGENT-NOTES.md, "No SwiftShader"). The tests named below need none; the PR's `Tests` run covers the browser tests.
- PR body: `Closes #2388`, `Refs #2466, #2511` (do not close those two).

## Review Focus

- A 404 in the middle of a page load (many tests rely on missing files): the next request still works. Pinned in Task 1.
- Small answers over a kept connection are not delayed by Nagle. Pinned in Task 1 through the class flag, not a timing.
- The cross-origin world host keeps its CORS header. Pinned in Task 1.
- Closing or leaving a page with requests in flight prints nothing. Pinned in Task 2.
- A failed request without an error text does not crash the hook. Pinned in Task 2.

---

### Task 1: The test server keeps connections open

**Files:** `tests/fixture_server.py`, `tests/conftest.py`, `tests/test_server_backlog.py`

- Modify: `tests/fixture_server.py`, `tests/conftest.py`
- Test: `tests/test_server_backlog.py`

**Interfaces:**
- Produces: `fixture_server.KeepAliveHandler(http.server.SimpleHTTPRequestHandler)`, used like its base (`partial(KeepAliveHandler, directory=...)`).

- [ ] **Step 1: Write the failing tests** in `tests/test_server_backlog.py` (add `http.client`, `threading` and `urllib.parse.urlsplit` to the imports; extend the module docstring with #2388)

```python
class CountingServer(fixture_server.FixtureHTTPServer):
    """Counts the TCP connections it accepts."""
    accepted = 0

    def get_request(self):
        self.accepted += 1
        return super().get_request()


@pytest.fixture
def counting(tmp_path):
    (tmp_path / "a.js").write_text("a")
    httpd = CountingServer(("127.0.0.1", 0), partial(fixture_server.KeepAliveHandler, directory=str(tmp_path)))
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    client = http.client.HTTPConnection("127.0.0.1", httpd.server_address[1], timeout=5)
    yield httpd, client
    client.close()
    httpd.shutdown()
    httpd.server_close()


def fetch(client, path):
    client.request("GET", path)
    answer = client.getresponse()
    return answer, answer.read()


def test_many_files_share_one_connection(counting):
    httpd, client = counting
    for _ in range(30):
        answer, body = fetch(client, "/a.js")
        assert (answer.status, body) == (200, b"a")
    assert httpd.accepted == 1


def test_a_missing_file_does_not_break_the_next_request(counting):
    _, client = counting
    assert fetch(client, "/missing.js")[0].status == 404
    assert fetch(client, "/a.js")[1] == b"a"


def test_small_answers_are_not_held_back():
    assert fixture_server.KeepAliveHandler.disable_nagle_algorithm is True


def test_the_game_server_fixture_speaks_http_1_1(server):
    client = http.client.HTTPConnection(urlsplit(server).netloc, timeout=5)
    answer, _ = fetch(client, "/version.js")
    client.close()
    assert (answer.status, answer.version) == (200, 11)


def test_the_world_host_speaks_http_1_1_and_allows_other_origins(world_host):
    url, root = world_host
    (root / "w.json").write_text("{}")
    client = http.client.HTTPConnection(urlsplit(url).netloc, timeout=5)
    answer, _ = fetch(client, "/w.json")
    client.close()
    assert (answer.version, answer.getheader("Access-Control-Allow-Origin")) == (11, "*")
```

- [ ] **Step 2: Run them**

Run: `python -m pytest tests/test_server_backlog.py -q`
Expected: the five new tests fail or error (`no attribute 'KeepAliveHandler'`; `version` is 10), the two old ones pass.

- [ ] **Step 3: Add `KeepAliveHandler` to `tests/fixture_server.py`**

Class attributes only: `protocol_version = "HTTP/1.1"` and `disable_nagle_algorithm = True`. The docstring says why: one connection per file lost requests on the Windows runners (#2388, #2466), and without the second flag every small answer waits for a delayed ACK.

- [ ] **Step 4: Use it in `tests/conftest.py`**

In the `server` fixture replace `http.server.SimpleHTTPRequestHandler` with `fixture_server.KeepAliveHandler`; make it the base class of `_CorsHandler`. Remove `import http.server` if nothing else uses it.

- [ ] **Step 5: Run the tests**

Run: `python -m pytest tests/test_server_backlog.py tests/test_gpu_browser.py -q`
Expected: all pass (`world_host` skips when `PW_CDP_ENDPOINT` names another machine).

- [ ] **Step 6: Commit**

```bash
git add tests/fixture_server.py tests/conftest.py tests/test_server_backlog.py
git commit -m "fix(tests): test server keeps connections open so Windows runners lose no module (#2388)"
```

### Task 2: A failed request names itself in the test log

**Files:** `tests/failed_requests.py`, `tests/conftest.py`, `tests/test_failed_requests.py`, `AGENT-NOTES.md`

- Create: `tests/failed_requests.py`
- Modify: `tests/conftest.py`, `AGENT-NOTES.md`
- Test: `tests/test_failed_requests.py`

**Interfaces:**
- Consumes: the wrapper pattern of `tests/context_loss.py` (`logging_new_context(original)`, `logging_new_page(original)`).
- Produces: `failed_requests.report_failed_requests(context) -> None`, `failed_requests.logging_new_context(original)`, `failed_requests.logging_new_page(original)`.

- [ ] **Step 1: Write the failing tests** in `tests/test_failed_requests.py`

```python
"""#2388: a request that fails in the browser is named on stderr (failed_requests.py). Pure: no browser."""
from types import SimpleNamespace

from playwright.sync_api import Browser

import failed_requests


class FakeContext:
    def __init__(self):
        self.handlers = {}

    def on(self, event, handler):
        self.handlers[event] = handler


def printed(capsys, failure):
    context = FakeContext()
    failed_requests.report_failed_requests(context)
    context.handlers["requestfailed"](SimpleNamespace(url="http://x/tyres.js", failure=failure))
    return capsys.readouterr().err


def test_a_failed_request_is_named_with_its_error(capsys):
    assert printed(capsys, "net::ERR_NO_BUFFER_SPACE") == "INFRA: request failed http://x/tyres.js net::ERR_NO_BUFFER_SPACE\n"


def test_an_aborted_request_prints_nothing(capsys):
    assert printed(capsys, "net::ERR_ABORTED") == ""


def test_a_failure_without_a_text_is_still_named(capsys):
    assert printed(capsys, None) == "INFRA: request failed http://x/tyres.js unknown error\n"


def test_the_wrappers_hook_what_they_return():
    context, page = FakeContext(), SimpleNamespace(context=FakeContext())
    assert failed_requests.logging_new_context(lambda self: context)(None) is context
    assert failed_requests.logging_new_page(lambda self: page)(None) is page
    assert "requestfailed" in context.handlers and "requestfailed" in page.context.handlers


def test_conftest_installs_the_hook(monkeypatch):
    import conftest
    context = FakeContext()
    context.add_init_script = lambda script: None
    monkeypatch.setattr(Browser, "new_context", lambda self: context)
    monkeypatch.setattr(Browser, "new_page", lambda self: SimpleNamespace(context=context))
    monkeypatch.setattr(conftest, "LOSS_HOOK", {"new_context": None, "new_page": None})
    conftest._install_loss_hook()
    assert Browser.new_context(None) is context
    assert {"console", "requestfailed"} <= set(context.handlers)
```

- [ ] **Step 2: Run them**

Run: `python -m pytest tests/test_failed_requests.py -q`
Expected: collection error, `No module named 'failed_requests'`.

- [ ] **Step 3: Create `tests/failed_requests.py`**

Same shape as `context_loss.py`: `report_failed_requests` registers `context.on("requestfailed", ...)`; the handler prints to `sys.stderr` exactly as the tests pin, and returns early for `net::ERR_ABORTED`. `request.failure` is a string or `None`. The module docstring says why: a page whose module request failed never starts, and the test only reports a timeout.

- [ ] **Step 4: Wire it in `tests/conftest.py`**

In `_install_loss_hook`, wrap the context-loss wrappers: `failed_requests.logging_new_context(context_loss.logging_new_context(...))`, and the same for `new_page`. `_remove_loss_hook` already restores the originals. Extend the `LOSS_HOOK` comment with #2388.

- [ ] **Step 5: Run the tests**

Run: `python -m pytest tests/test_failed_requests.py tests/test_server_backlog.py tests/test_gpu_browser.py tests/test_select_tests.py -q` and `python -m pytest tests/test_context_loss.py -q -k "not a_lost_context"`
Expected: all pass.

- [ ] **Step 6: Correct the runner notes in `AGENT-NOTES.md`**, bullet "Windows members"

- `gpu-desktop-1..3, three instances on one desktop` becomes `gpu-desktop-1..4, four instances on one desktop`; `(ports 9223..9225,` becomes `(ports 9223..9226,`.
- `so **no pull_request job runs there** (the nightly and manual runs do, since 2026-12-10)` becomes `so only same-repo runs reach them (nightly and manual since 2026-12-10, same-repo PRs since 2026-12-19), never a fork PR`.
- Add a bullet after it: `**A browser test that times out at page load:** look for "INFRA: request failed" in its captured stderr. One lost module request means the page never starts, and the test waits out its whole timeout (#2388). The request list in the same output shows it too: it ends about a second after the first request, without world data or models.`

- [ ] **Step 7: Commit**

```bash
git add tests/failed_requests.py tests/test_failed_requests.py tests/conftest.py AGENT-NOTES.md
git commit -m "test(ci): name failed browser requests in the test log (#2388)"
```
