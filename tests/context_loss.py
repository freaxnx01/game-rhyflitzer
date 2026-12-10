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
