# Log a lost WebGL context in browser tests (#747) — plan

Spec: `docs/superpowers/specs/2026-12-06-webgl-context-loss-log-design.md`.

**Goal:** a browser test whose page loses its WebGL context prints `INFRA: WebGL context lost` on stderr, so the failure is not mistaken for a game bug.

**Architecture:** new `tests/context_loss.py` (init script + console handler + `new_context`/`new_page` wrappers), wired in `tests/conftest.py` next to the hermetic API hook. No game code changes.

## Global Constraints

- Test tooling only: do not touch `game.js`, `index.html`, `CHANGELOG.md` or `version.js`.
- Never edit, skip or loosen an existing test. Do not change `tests/hermetic_api.py` or `tests/test_hermetic_api.py` (their fakes have no `.on`, which is why this is a separate module).
- Never filter or swallow page errors.
- No game world is needed for the new tests: they load a one-canvas page, so they run in seconds. Run them in the **foreground**, never `run_in_background`. Run only the two files in Task 3, not the full suite (about 2 h).
- Commit and push the branch before running the verification.

## Review Focus

- The wrappers must return the object the original returned, and call the original first (so the hermetic routes still apply).
- `pytest_unconfigure` restores `Browser.new_context` and `Browser.new_page` to what they were before this hook.

---

### Task 1: Failing tests

**Files:** create `tests/test_context_loss.py`.

- [ ] **Step 1: write the tests**

```python
"""#747: a lost WebGL context is logged on stderr (context_loss.py). The pure tests use fakes; the last one loses a real context."""
from playwright.sync_api import sync_playwright

import context_loss

ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
CANVAS_PAGE = "data:text/html,<canvas id=c></canvas>"
LOSE = """() => { const gl = document.getElementById('c').getContext('webgl');
  return new Promise(res => { document.addEventListener('webglcontextlost', () => res(true), true);
    gl.getExtension('WEBGL_lose_context').loseContext(); }); }"""


class FakeMessage:
    def __init__(self, text):
        self.text = text


class FakeContext:
    def __init__(self):
        self.scripts, self.handlers = [], {}

    def add_init_script(self, script):
        self.scripts.append(script)

    def on(self, event, handler):
        self.handlers[event] = handler


class FakePage:
    def __init__(self):
        self.context = FakeContext()
        self.url = "http://x/index.html"


def test_hook_listens_in_the_capture_phase_and_marks_the_console():
    assert "webglcontextlost" in context_loss.INIT_SCRIPT
    assert context_loss.MARKER in context_loss.INIT_SCRIPT
    assert ", true)" in context_loss.INIT_SCRIPT   # the event does not bubble


def test_marked_console_message_is_printed_to_stderr(capsys):
    context = FakeContext()
    context_loss.report_context_loss(context)
    context.handlers["console"](FakeMessage(context_loss.MARKER))
    assert "INFRA: WebGL context lost" in capsys.readouterr().err


def test_other_console_messages_print_nothing(capsys):
    context = FakeContext()
    context_loss.report_context_loss(context)
    context.handlers["console"](FakeMessage("hello"))
    assert capsys.readouterr().err == ""


def test_new_context_wrapper_hooks_the_context_it_returns():
    made = FakeContext()
    got = context_loss.logging_new_context(lambda self, *a, **k: made)(None)
    assert got is made and made.scripts == [context_loss.INIT_SCRIPT] and "console" in made.handlers


def test_new_page_wrapper_hooks_the_pages_context():
    page = FakePage()
    got = context_loss.logging_new_page(lambda self, *a, **k: page)(None)
    assert got is page and page.context.scripts == [context_loss.INIT_SCRIPT] and "console" in page.context.handlers


def test_a_lost_context_is_logged_and_a_kept_one_is_not(capsys):
    with sync_playwright() as p:
        br = p.chromium.launch(args=ARGS); page = br.new_page()   # conftest wraps new_page
        page.goto(CANVAS_PAGE)
        page.evaluate("() => document.getElementById('c').getContext('webgl')")
        page.wait_for_timeout(200)
        assert capsys.readouterr().err == ""
        assert page.evaluate(LOSE) is True
        page.wait_for_timeout(200)
        br.close()
    assert "INFRA: WebGL context lost" in capsys.readouterr().err
```

If `data:` pages do not receive the init script in this Playwright version, serve a one-line `canvas.html` from the `server` fixture instead (write it to a tmp dir with the `world_host` fixture) and say so in the commit message.

- [ ] **Step 2:** `python -m pytest tests/test_context_loss.py -q` fails on `import context_loss` (module missing).

### Task 2: Implement and wire

**Files:** create `tests/context_loss.py`; modify `tests/conftest.py`.

- [ ] **Step 1: `tests/context_loss.py`**

```python
"""#747: a browser test whose page loses its WebGL context says so on stderr. three.js r170 turned a lost context into
"Cannot read properties of null (reading 'trim')" (fixed in r187, #1375), which looked like a game bug; other symptoms of a
lost context still can. Nothing is filtered or swallowed: a page error still fails its test, the log only names the likely cause.
conftest.py wires it, after hermetic_api."""
import sys

MARKER = "[infra] WebGL context lost"
# webglcontextlost does not bubble, so listen on document in the capture phase
INIT_SCRIPT = "document.addEventListener('webglcontextlost', () => console.error('%s'), true);" % MARKER


def report_context_loss(context):
    context.add_init_script(INIT_SCRIPT)

    def on_console(message):
        if message.text == MARKER:
            print("INFRA: WebGL context lost", file=sys.stderr)

    context.on("console", on_console)


def logging_new_context(original):
    """A Browser.new_context replacement: the new context logs a lost WebGL context."""
    def new_context(self, *args, **kwargs):
        context = original(self, *args, **kwargs)
        report_context_loss(context)
        return context
    return new_context


def logging_new_page(original):
    """A Browser.new_page replacement: the page's own context logs a lost WebGL context."""
    def new_page(self, *args, **kwargs):
        page = original(self, *args, **kwargs)
        report_context_loss(page.context)
        return page
    return new_page
```

- [ ] **Step 2: `tests/conftest.py`** (read it first; line numbers as of 2026-12-06)
  - `import context_loss` next to `import hermetic_api` (line 11 area).
  - Beside `API_HOOK` (line 18) add `LOSS_HOOK = {"new_context": None, "new_page": None}`.
  - Add `_install_loss_hook()` and `_remove_loss_hook()` shaped exactly like `_install_api_hook` / `_remove_api_hook` (lines 44-54), using `context_loss.logging_new_context` / `logging_new_page`.
  - In `pytest_configure` (line 57) call `_install_loss_hook()` right **after** `_install_api_hook()`, so it wraps the hermetic wrappers.
  - In `pytest_unconfigure` (line 65) call `_remove_loss_hook()` **before** `_remove_api_hook()`, so the restore order is the reverse of the install order.

- [ ] **Step 3:** `python -m pytest tests/test_context_loss.py -q` passes (6 tests).

### Task 3: Verify

- [ ] **Step 1:** commit and push the branch.
- [ ] **Step 2:** foreground, `timeout=600000`: `python -m pytest tests/test_context_loss.py tests/test_hermetic_api.py -q`. All pass; the hermetic tests prove the existing routes still apply.
- [ ] **Step 3:** open the PR with `Closes #747` and note in the body that the original `trim` error was removed by the r187 bump (#1375), so this PR only adds the diagnosis log.
