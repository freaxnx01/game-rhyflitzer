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
