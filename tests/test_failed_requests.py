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
