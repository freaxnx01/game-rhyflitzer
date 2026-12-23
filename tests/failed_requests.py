"""#2388: a browser request that fails is named on stderr. A page whose module request failed never starts, so the test
reports only a Playwright timeout; this names the request that was lost. net::ERR_ABORTED is left out (a page closing or
navigating aborts its in-flight requests). Nothing is filtered beyond that, nothing swallowed. conftest.py wires it, after
hermetic_api."""
import sys

ABORTED = "net::ERR_ABORTED"


def report_failed_requests(context):
    def on_request_failed(request):
        failure = request.failure
        if failure == ABORTED:
            return
        print("INFRA: request failed %s %s" % (request.url, failure or "unknown error"), file=sys.stderr)

    context.on("requestfailed", on_request_failed)


def logging_new_context(original):
    """A Browser.new_context replacement: the new context names failed requests on stderr."""
    def new_context(self, *args, **kwargs):
        context = original(self, *args, **kwargs)
        report_failed_requests(context)
        return context
    return new_context


def logging_new_page(original):
    """A Browser.new_page replacement: the page's own context names failed requests on stderr."""
    def new_page(self, *args, **kwargs):
        page = original(self, *args, **kwargs)
        report_failed_requests(page.context)
        return page
    return new_page
