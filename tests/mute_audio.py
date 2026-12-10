"""Every Chromium the tests start locally is muted, so a CI run on a desktop PC is silent. Remote GPU browsers are not launched here."""

FLAG = "--mute-audio"


def with_mute(args):
    """The caller's args plus --mute-audio (once); the caller's list is not modified."""
    merged = list(args or [])
    if FLAG not in merged:
        merged.append(FLAG)
    return merged


def muted_launch(original):
    def launch(self, *args, **kwargs):
        kwargs["args"] = with_mute(kwargs.get("args"))
        return original(self, *args, **kwargs)
    return launch
