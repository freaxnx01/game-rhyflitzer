# Tutorial hints: every named key drawn as a key cap (#2301)

## Problem
`#tuthint` draws only the key passed in through `howHtml` (game.js ~6999) as a cap. Keys
written into the string itself stay plain letters: `tutStepClimb` and `tutStepDown`
(strings.js, de and en) say "press E at the door/stair" / "drück E an der Tür/Treppe".

## Design
- **Markup in strings:** a key inside a tutorial string is written `{E}`. One key per brace pair.
- **One renderer in `keycaps.js` (pure, node-testable):**
  - `capsInline(text)` returns HTML: the text is escaped with `esc`, each `{KEY}` becomes `capsRow('KEY')`.
    Braces are matched before escaping so a label never injects markup. Unmatched braces stay literal text.
  - `stripCaps(text)` returns plain text: `{E}` becomes `E`. This is the text-only fallback.
- **`tutorialHintHtml` (game.js ~7007):** replace the two `esc(...)` calls on the text parts
  with `capsInline(...)`. The `howHtml` caps stay as they are.
- **Strings:** change the literal `E` to `{E}` in the 4 strings that name it in a tutorial hint:
  `tutStepClimb`, `tutStepDown` in en and de. The touch variants name a button, not a key: unchanged.
- **Tour hints (scope decision: not in this issue):** `renderTourHint` uses `textContent` and its keys
  arrive as plain arguments (`howText`, `seilbahnHint`), so caps would need a second render path and
  `innerHTML` for an aria-live line. Tour hints stay plain text. If the strings ever get `{X}`
  markup there, `stripCaps` must be applied so no braces show. Not done now, nothing to strip today.
- **Out of scope:** `footOut` ("Z gets back in", strings.js 330) is not in `#tuthint`; park as a follow-up
  if the maintainer wants caps in the foot key bar.

## Acceptance
- In the climb and down steps, in de and en, the E in the hint is a `<kbd>` cap like the arrow keys.
- No literal `{` or `}` shows anywhere in `#tuthint`.
- Touch hints and all other hints are unchanged; text is escaped.
- Unit tests for `capsInline` and `stripCaps` pass; existing keycaps/tutorial tests pass.

## Assumptions
- **A1** [high] Markup `{E}` in the strings, rendered in one place. Rejected: splitting every string
  into parts with extra `how`-style args; `tr()` templates are plain functions (strings.js:236-241).
- **A2** [high] Reuse `capsRow` and the existing `#tuthint kbd` style, no new CSS (index.html:41).
- **A3** [med] Tour hints stay text-only; the tutorial is the must (caller said keep it minimal).
- **A4** [med] `footOut` "Z gets back in" is not part of `#tuthint` and stays untouched.

## Consequences
- Four strings carry braces; any other consumer of those strings through `textContent` would show them
  (today only `tutorialHintHtml` renders them: game.js:7007).
