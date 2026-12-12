"""#1853: whether a tile layer faded in, from per-frame samples. The page's fade is wall-clock (zuerich-streamer.js:8, :28-32),
so a layer may advance by the frame gap / FADE_MS per frame: on a 6 fps runner the first visible value is ~0.33 and that is a
fade, not a pop. A pop is a jump larger than the time that passed."""

FADE_MS = 500           # the page's FADE_MS (poc/webgpu-zuerich/js/zuerich-streamer.js)
FRAME_SLACK_MS = 100    # in-frame time the rAF gap does not see: a teleport frame ticks the streamer for TELEPORT_BUDGET_MS = 60
                        # (main.js) plus one overshooting build step; measured max 39 ms on the first step at 6x CPU throttle
MIN_FADE_SECONDS = 0.4  # the fade is 0.5 s
MIN_MEASURED_SHARE = 0.8   # of the new tiles, per layer


def fade_outcome(rows, layer):
    """('measured', seconds) the whole fade took, ('popped', (first value, gap ms)) where the layer first shows further in than
    the frame gap allows, ('skipped', why) where the samples cannot tell. rows: [rAF time ms, detail, buildings, gap ms]."""
    k = next((n for n, r in enumerate(rows) if r[layer] > 0), None)
    full = next((r for r in rows if r[layer] >= 1), None)
    if k is None or full is None:
        return "skipped", "never shown" if k is None else "never full"
    first = rows[k]
    value, gap = first[layer], first[3]
    if value * FADE_MS > gap + FRAME_SLACK_MS:
        return "popped", (value, gap)
    if value >= 1:
        return "skipped", f"stall {gap:.0f} ms"
    # the fade is linear in time: the first frame seen already has `value` of it behind it, so the whole fade took this much longer
    return "measured", (full[0] - first[0]) / 1000 / (1 - value)
