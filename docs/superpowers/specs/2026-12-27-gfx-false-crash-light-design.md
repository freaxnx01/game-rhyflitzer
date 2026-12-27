# A false crash must not keep the graphics on light (#2748)

Enriched unattended (`/enrich --quick --headless`): the choices below are the agent's, not the maintainer's.

## Problem

On the Chromebook the graphics stay on light and the debug panel says `light (choice)`, although nobody chose light.
The crash-loop guard takes a reload during the load, or a tab that ChromeOS discarded, for a crash. It then writes
`mm.gfx = light`, the key of the player's own choice. From the next load on, light looks like a choice and never ends.

## Goal

A crash is remembered apart from the player's choice, is taken back after a clean run, and is not reported for a reload
during the load or a discarded tab.

Non-goals: repairing an `mm.gfx = light` that the old code already wrote, new spare tier rules, other profile values.

## How it works today

- `game.js:300-317` picks the profile. A leftover `mm.worldLoading` or `mm.gfxPlaying` token of this tab counts as a crash.
- `game.js:309` writes `mm.gfx = light` on a crash (#A10 of the #2146 spec). This spec replaces that decision.
- `maybeClearGfxFlag` (`game.js:8447`) clears the loading token, sets the playing token and only then registers `pagehide`.
- Settings (`game.js:8413`) shows the stored choice before the running profile. Picking a profile also ends the spare tier.
- The crash toast (`game.js:12991`) shows whenever the reason is `crash`.

## Approaches

1. **An own key with a small state, `mm.gfxCrash` (chosen).** It can express "light once, then try again" and "stay on
   light", and the rules are testable in node with an injected store.
2. A crash counter plus a timestamp that expires. It needs an arbitrary expiry and says nothing about a clean run.
3. Light for one load only, nothing stored. A device that really crashes on full would crash on every second load.

## Design

### Crash state

`mm.gfxCrash` holds one of three values, or is missing:

| State | Meaning | After a clean run | After a crash |
|---|---|---|---|
| missing | no crash | missing | `light` |
| `light` | crashed once, runs light | `retry` | `held` |
| `retry` | the next load uses the normal order again | missing | `held` |
| `held` | crashed twice, stays light | `held` | `held` |

- `light` and `held` force the light profile with reason `crash`. `retry` does not: query, choice, device, default apply.
- A **clean run** is a page that finished loading and then left through `pagehide`. A reload during the load clears the
  token but does not change the state.
- The state moves on only while the stored value is still the one this tab started with. So a choice in Settings is not
  undone when the page leaves, and going back and forth does not count twice.
- A load with `?gfx=` never changes the state.
- Only the Settings select writes `mm.gfx`. It also removes `mm.gfxCrash`, as it already removes `mm.gfxSpare`.

### What no longer counts as a crash

- A reload or a closed tab during the load: `pagehide` clears the loading token too, registered before the build starts.
- A discarded tab: `document.wasDiscarded` is true on the load that brings it back. If it had finished loading, that
  counts as a clean run.

### Spare tier

`spareTier` and `spareSettings` stay as they are. Because a crash no longer turns the choice to light, the spare tier can
now meet a pick of `full`. It still runs light. The reason is then `crash`, and `mm.gfxRan` stores the profile that really ran.

### Settings and toast

- While a crash (`light`, `held`) or the stored spare tier forces light, the select shows light, whatever the stored
  choice. Otherwise a player with a stored `full` could not pick full again: the select would already show it.
- The caption under the select then says why:
  - de: «leicht, weil das Spiel unerwartet abgebrochen ist · eine neue Wahl gilt nach dem Neuladen»
  - en: "light, because the game stopped unexpectedly · a new choice applies after a reload"
- The toast keeps its text and shows only on the load that found the crash.

## Assumptions

- **A1** [high] An own key `mm.gfxCrash` with the states `light`, `retry`, `held`. Rejected: a counter with an expiry; the
  issue asks for a clean run as the condition.
- **A2** [med] A clean run on the retried profile forgets the crash. Rejected: remembering it for good; one false crash
  months later would then hold light for good, which is this bug.
- **A3** [med] A clean run includes leaving from the start screen, because the playing token is set there already
  (`game.js:8447-8459`). Rejected: a minimum driving time, a number nobody asked for.
- **A4** [med] A discarded tab is recognised with `document.wasDiscarded`. The issue names it as a cause but not under
  "Wanted". Without it two discards would hold light. Rejected: clearing the token whenever the tab is hidden, which would
  change when an iPad gets the spare tier.
- **A5** [high] An old `mm.gfx = light` is not migrated; the issue allows that. Rejected: a one-time reset, which would
  also drop real choices.
- **A6** [med] The Settings select shows light, with the reason in its caption, while a crash forces light
  (`game.js:8413-8414`). Rejected: the caption alone, which leaves a stored `full` impossible to pick again.
- **A7** [high] The toast shows only on the load that found the crash. On later loads its text would be wrong.

## Consequences

- The Chromebook from the issue needs one manual switch to full in Settings, because its old `mm.gfx = light` stays.
- A device that crashes on full now and then gets one light run after each crash. One that crashes on the retry stays light.
- A tab the system kills without marking it as discarded (for example when the device loses power) still counts as a
  crash. It now costs one light run instead of all of them.
- A player's own `full` survives a crash: it applies again after one clean light run.
- Draft PR #2529 edits the same import line and the same `setgfx` handler, so whichever merges second has a small conflict.

## Verification

Node tests run whole sequences (crash, clean run, next load) against an in-memory store. Browser tests cover the reload
during the load, the return to full and the Settings select. They run in the PR's `Tests` workflow on the GPU runners.
