"""#2492: the start menu keeps its sub-rows closed until a tile opens one, so the ~150 tests that click #startbtn,
#blitzbtn, #erabtn ... would hit a hidden button. Every new context therefore sets `window.__MENU_FLAT = true`
before the page runs: game.js then shows all sub-rows open and never collapses them. test_start_screen.py's collapse
tests add `window.__MENU_FLAT = false` as a page init script (page scripts run after the context's) to see the real menu.
conftest.py wires it next to the hermetic_api hooks."""
FLAT = "window.__MENU_FLAT = true;"


def flat_menu(context):
    context.add_init_script(FLAT)


def flat_new_context(original):
    """A Browser.new_context replacement: the new context starts with the menu flat."""
    def new_context(self, *args, **kwargs):
        context = original(self, *args, **kwargs)
        flat_menu(context)
        return context
    return new_context


def flat_new_page(original):
    """A Browser.new_page replacement: the page's own context starts with the menu flat."""
    def new_page(self, *args, **kwargs):
        page = original(self, *args, **kwargs)
        flat_menu(page.context)
        return page
    return new_page
