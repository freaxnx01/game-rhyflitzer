# Zürich: cutting ends fade into the ground everywhere (#2404)

Follow-up of #2123 (PR#2387) and #1989. Scope: `poc/webgpu-zuerich/` only. Builds on PR#2387: it adds `CUTTING.runIn` (12 m),
`CUTTING.runInCuttings` (allow-list, only `25956729:-1:0`), `fadeIn` in `js/zuerich-cuttings.js` and a `grounds` array per run
in `cuttingsOnSide`. All of this is read from PR#2387's diff (branch `fix/2123-milchbuck-crest`), not from main. **Dispatch waits
until PR#2387 is merged** (blocked by the Windows runner flake #2406); the plan is rebased on main then.

## Measured (PR#2387 code, committed frame, bake rebuilt in a scratch checkout, no render)

- 470 cuttings. Run-in applied to all of them changes 469 (the 470th is the listed one) - the issue's number.
- The cause of the white wedge: of 940 cutting ends, 700 are **free** (the next sample along the road is ground, the bake adds
  it as a "fall" sample, so the wall already ends on the ground) and 240 are **dead** (the next sample was dropped: another road
  81, road end / frame edge 116, house 21, tunnel 22). A dead end stops against something (a tunnel mouth, a house, a side
  street) and has no ground to fade into. Road 4687956 near (123, -605) is `["tunnel","roadend"]`, 7 samples (12 m): the
  global fade lowered the whole of it (up to 7.9 m), which is the wedge and the gap behind the lamp posts.
- Fading free ends only: 272 cuttings have two free ends, 156 one, 42 none; **428 of 470 change**, 42 stay as main.
- 73 of the two-free-end cuttings are shorter than 24 m, so 2 x 12 m does not fit. Walls near free ends reach 10.1 m over the
  ground, so 12 m is 0.84 m/m there (PR#2387's 0.7 m/m holds up to 8.4 m).
- The listed Wasserwerkstrasse cutting has two **dead** ends (`["dead","dead"]`, 82 samples) and needs its fade for region B.

## Design

1. **Free ends fade, dead ends do not** (`js/zuerich-cuttings.js`). `cuttingsOnSide` records per run which ends are free
   (`from < start`, `to > end`). `fadeIn` applies at a free end; at a dead end only when the id is on `runInCuttings`, which
   becomes the "force both ends" list (the Wasserwerkstrasse cutting, unchanged bytes).
2. **Short cuttings.** A free end fades over `min(CUTTING.runIn, available)`; `available` is the cutting's length, halved when
   both ends fade. The top reaches full at the middle of a short cutting, never inverts (`top >= floor` holds as in PR#2387).
3. **Skip list.** `CUTTING.runInSkip` (ids, empty to start) keeps a cutting plain if the look gate (below) rejects its fade.
4. **Patrol check `cuttingEnd`** (`js/zuerich-patrol-checks.js`): per free end, the steepest rise of the baked bench top over the
   ground along the first 12 m, in m per m. Finding when over `THRESHOLDS.cuttingEnd` (1.0 m/m, the 1:1 limit the Milchbuck
   tests use). Measures the baked data against `view.heightAt`, so it flags a plain end (rise of up to 7 m in one 2 m sample =
   3.5 m/m) and passes a faded one. It skips dead ends (they meet something by design). Entries are homed per end, in the tile
   box holding the cutting's middle; no `main.js` edit (the patrol reads `view.cuttings`, which exists).
5. **Look gate.** GPU-browser screenshots (`PW_CDP_ENDPOINT`, never SwiftShader) of ~14 representative ends, old bake vs new,
   chosen from data: beside houses, lamp posts, other roads, tunnels, plus 4687956 and the Wasserwerkstrasse cutting. Decided
   per case; a rejected end goes to `runInSkip`.

## Not in scope

#2391 (seam pieces behind the Wasserwerkstrasse retaining wall; needles guard and `test.todo` in PR#2387) stays as is; the
milchbuck test must stay green. #2419 edits `main.js`: this issue does not.

## Assumptions

- **A1** [high] Fade at free ends only. Rejected: fade everywhere (469/470 changed, wedge at 4687956). Evidence: bake probe above.
- **A2** [med] The listed cutting keeps its fade at dead ends via `runInCuttings`. Rejected: a rule that drops the list (it would
  reopen region B of #2123).
- **A3** [med] Short cuttings fade over half their length. Rejected: a fixed 12 m (inverts or never reaches full on 73 cuttings).
- **A4** [med] 1.0 m/m patrol threshold, 12 m window. Rejected: 0.7 (PR#2387's bound, which 12 m cannot hold for the 10 m walls).
- **A5** [low] The look gate may find free ends that still look wrong (house or lamp posts beside the fade); then `runInSkip`
  gets their ids rather than a new rule. The user may prefer a rule.
- **A6** [med] No wall slope extension for tall walls (D stays 12 m), the 0.84 m/m worst case is accepted.

## Consequences

- `data/cuttings.json` is rebaked: 428 cuttings change, the file grows a little (more distinct tops), tests that compare the bake
  to a rebuild stay green only after the rebake.
- Collision: `groundAt` and the wall rings follow the baked tops, so a car at a faded end meets a lower bench and a shorter
  collision ring than before (wall under `CUTTING.minWall` 0.3 m is no ring).
- The terrain around 428 ends changes; #2123's region checks (milchbuck test) are the guard for the Milchbuck ones.
