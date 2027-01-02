# Patrol Finding Reference Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task.

**Goal:** A single patrol finding can be named, linked and looked up, and its entry and picture say what is wrong.

**Why:** approved by the user 2027-01-01 (4 points: reference, direct link, CLI, kinds explained). Added the same day after their remark that
almost no Hochrhein finding can be understood from its screenshot: the Hochrhein text is the game's English raw line with the
coordinates twice, and the picture does not mark the spot (Zürich draws a red column).

**Spec:** none of its own; this plan is the spec. Background: `docs/superpowers/specs/2026-12-30-patrol-overview-design.md`.

## Global Constraints

- Page texts are German with real umlauts and `ss` (never `ß`). Code, comments and docs are English, like their neighbours.
- Finding data is always `html.escape`d and never goes into SCRIPT (it stays static).
- No new files to install: the page's code stays in `tools/nightly-patrol/patrol_page.py`.
- The mark is drawn only into a finding's own snapshot: the player never sees it, and nothing stays in the scene.
- TDD. No CHANGELOG entry (tooling, not player-facing). No new dependency.

### Task 1: The page: reference, direct link, explanations

**Files:** `tools/nightly-patrol/patrol_page.py`, `tests/test_patrol_page.py`, `docs/ci/nightly-timer.md` (Overview bullet, one or two sentences)

1. `REF_LENGTH = 8`. Every finding's `<summary>` shows its reference `found.key[:REF_LENGTH]` in `<code class="ref">` and a
   `<button type="button" class="copy" data-ref="<ref>">kopieren</button>`. The click copies the reference (`navigator.clipboard.writeText`),
   does not toggle the `<details>`, and the button says `kopiert` for 1.5 s, or `ging nicht` when the clipboard refuses or is missing.
2. `#f-<key>` in the URL, on load and on `hashchange`, opens that finding, ticks `#show-older` when the finding has the class `older`, and
   scrolls to it. Use one function for this and for the map dots (`reveal`), so a dot of an older finding behaves the same. An unknown or
   malformed hash does nothing and throws nothing.
3. `KINDS = {"zuerich": {...}, "hochrhein": {...}}`: one German sentence per kind, what the check measures and from which limit it
   reports. Every finding's body ends with `<p class="note">Geprüft wird: …</p>`; an unknown kind shows no such line.
   - zuerich: every key of `KIND_LABELS` in `poc/webgpu-zuerich/js/zuerich-patrol-checks.js`. Read each check and its `THRESHOLDS` entry
     there (and `zuerich-patrol-uneven.js`) and describe what the code does, in words a non-programmer understands.
   - hochrhein: every entry of `PATROL_KINDS` in `patrolchecks.js`, limits from `PATROL_LIMITS`. Note `roadGap` reaches the service only
     above `GAP_WARN` (`isReportable`): name that limit.
   - Tests read the kinds out of both JS files (regex) and compare the key sets, so a new kind without a sentence fails.
4. Hochrhein findings get a German line built from kind and value instead of the raw English one, in the summary, in the map dot's title and as the
   text when there is no explanation. With a missing or non-finite value, or an unknown kind, the record's own text stays. Value with one decimal:

   | kind | line |
   |---|---|
   | house | `Haus schwebt: Wand endet {v} m über dem Boden` |
   | water | `Boden ragt {v} m aus dem Wasser` |
   | deck | `Stufe von {v} m zwischen Brücke und Strasse` (absolute value) |
   | road | `Gras liegt {v} m über der Strasse` |
   | roadGap | `Strassenrand hängt {v} m über dem Boden daneben` |
   | fall | `Auto stürzte {v} m` |
   | sunk | `Auto steckt {v} m im Boden` |
   | stuck | `Auto kommt nicht weiter` (needs no value) |

   Zürich's texts are German already and stay as they are. The same text must not stand twice in an entry: without an explanation the
   body only says `noch nicht erklärt` (the line is in the summary).

**Verify:** `python3 -m pytest -q tests/test_patrol_page.py tests/test_patrol_explain.py tests/test_nightly_patrol.py`, and items 1, 2 in a real
browser (Playwright on a page written by `write_night`; add such a test to `tests/test_patrol_page.py`, following how other tests in `tests/` get their browser).

### Task 2: The CLI takes a reference

**Files:** `.claude/skills/anomaly-service/scripts/anomaly.py`, `.claude/skills/anomaly-service/SKILL.md`, `tests/test_anomaly_skill.py`

- Pure `matches(reference, fingerprints)`: the fingerprints whose `sha256(fingerprint)` hex starts with the reference (case-insensitive; a leading `#` or `f-` or `#f-` is
  dropped). The key is the first 16 hex as in `patrol_page.finding`; a test pins both to the same value for one fingerprint.
- `show` and `png` accept a fingerprint (contains `:`, used as before, no list request) or a reference of 4 to 16 hex digits. No match, several matches (list them) and
  a malformed reference end with a clear message and exit 1. `resolve` and `aftershot` stay as they are.
- SKILL.md: the table row, and one sentence that "Was ist mit Fund 7ef8f3ab?" means `show` and `png` with that reference, then look at the picture.

**Verify:** `python3 -m pytest -q tests/test_anomaly_skill.py`

### Task 3: The Hochrhein picture marks the spot

**Files:** `game.js` (at `snapshotAimedAt`), `tests/test_anomaly_hochrhein.py`; `patrolview.js` and its test if a pure part is worth it

- During the aimed snapshot only, a red arrow (0xff3b30) points down at `shot.target`: a cone with its tip 0.3 m over the target, a thin column above it, seen through
  everything (`depthTest: false`, high `renderOrder`), not touched by fog or tone. Thin enough not to cover a 0.3 m defect at 16 m. Reference:
  `poc/webgpu-zuerich/js/zuerich-patrol-mark.js`.
- It is built once on first use and removed from the scene (or hidden) in the existing `finally`, also when the render throws.
- The chase-view kinds (fall, sunk, stuck) and manual reports get no mark: the car stands on the spot.
- Test: the snapshot of an aimed finding has red arrow pixels above its centre, and after it no mark is visible in the scene.
