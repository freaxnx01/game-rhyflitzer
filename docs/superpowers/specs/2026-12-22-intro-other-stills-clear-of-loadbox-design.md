# Intro: the other five loading stills, clear of the load box (#2326)

Status: draft 2026-12-22. Issue #2326, follow-up to #2308 (spec `2026-12-19-intro-first-still-clear-of-loadbox-design.md`), Intro/attract mode (#2071).
The five re-shot pictures are already committed with this spec; the pipeline only wires in the pan values, a guard in the stills script, a test and the changelog entry.

## Problem

Measured in #2308 at 0/50/100 % of each Ken Burns pan: the centred load box (`#loadbox`, `index.html:258`) covers the subject of `heli-holzbruecke` completely on desktop, and the subject of `train`, `ente-1952`, `postauto-sisseln` and `cablecar-future` partly. On a 390x844 phone only the heli is bad (cropped at the right edge and behind the box). Box geometry (from #2308, measured on the GPU browser): desktop 1280x720 y 30-55 % of the picture height, phone 390x844 y 11-32 %; a phone shows only the central ~26 % of the picture width (`object-fit:cover`, `index.html:270`).

## Decision (confirmed)

Re-shoot the five stills the way #2308 did the plane: real GPU-browser screenshots of the game with the subject in the lower third and near the horizontal centre, and adjust each still's Ken Burns from/to so the pan never drifts the subject back under the box. Order: heli first (worst), then train, ente-1952, postauto-sisseln, cablecar-future. All five are done in this enrich run, because the pipeline cannot reach the GPU browser; the pipeline wires in the pan values only.

## The new stills

Same format as the other stills: 1280x720 webp, Pillow q78 method 6 (no `cwebp` on agent-dev). All six together are now about 299 KB (budget 1200 KB).

How they were framed. Each is the live tour scene of `data/attract-hochrhein.json`, with only the camera's `follow.look` (the height of the look target above the subject) raised, so the subject sits in the lower third while the camera still looks straight at it, i.e. horizontally centred. `data/attract-hochrhein.json` is NOT touched; the override was applied in the page (the fetched JSON object mutated before `__mm.attractGo`), 1920x1080 canvas, scaled to 1280.

| Still | Tour scene, seconds in | Camera override (base in the JSON) | Subject in the picture |
|---|---|---|---|
| `heli-holzbruecke` | `heli-holzbruecke`, 3.5 s | `look` 12 (was 1.5) | x 43-58 %, y 69-78 % |
| `train` | `train`, 3.5 s | `look` 11 (was 2.0) | x 37-60 %, y 66-80 % |
| `postauto-sisseln` | `postauto-thanks`, 3.0 s | `look` 8 (was 2.6) | x 45-55 %, y 63-78 % |
| `ente-1952` | `duck-1952`, 3.5 s | `look` 3.8 (was 1.1) | x 43-56 %, y 65-82 % |
| `cablecar-future` | `cablecar-future`, 3.5 s | `back` 22, `up` 8, `side` 24, `look` 11 (was 28, 9, 42, 0: the cabin was small and far) | x 45-53 %, y 70-82 % |

(Subject boxes are read by eye from the picture; four variants per still were shot and compared on a contact sheet with both load boxes drawn over them, outside the repo.)

Browser note: the main GPU browser (`PW_CDP_ENDPOINT`) lost the page about 50 s into the world boot on four attempts (JS heap ~770 MB, no crash event). The pictures were taken on the second GPU browser (`PW_CDP_ENDPOINT_FUTRO`, Intel UHD 600), same Chromium, same game build. The shots are real renderer output, not SwiftShader. If the operator wants Vega-rendered shots, re-take with the table above once the main browser is stable.

## Pan (to wire in)

All five zoom in and drift down, so scaling about the centre pushes a lower-third subject away from the box; x moves at most 1 %, so the subject stays in a phone's central slice. Emulated at 0, 50 and 100 % on 1280x720 and 390x844 with the box drawn: the subject never touches the box, and nothing is cut off at the bottom edge.

| Still | from | to |
|---|---|---|
| `heli-holzbruecke` | x -1, y 0, scale 1.05 | x 1, y 1, scale 1.13 |
| `train` | x 1, y 0, scale 1.06 | x -1, y 1, scale 1.15 |
| `postauto-sisseln` | x 0, y 0, scale 1.05 | x 0, y 1, scale 1.12 |
| `ente-1952` | x 1, y 0, scale 1.04 | x -1, y 1, scale 1.10 |
| `cablecar-future` | x 0, y 0, scale 1.05 | x 0, y 1, scale 1.10 |

(Previous values: `attractstills.js:17-21`. `plane-rhine` stays as #2308 set it.)

## The stills script

`scripts/attract_stills.py` serves on `127.0.0.1` (`serve()`), which the remote GPU browser cannot reach, and it takes each scene as the tour frames it. Decision: hand-frame, as for `plane-rhine` (add the five names to `HAND_FRAMED`), and do NOT fix the script. Why: fixing the bind alone (`tests/gpu_browser.py` `bind_for`) would still produce the centred, covered pictures; the pictures need the raised look target, which the script has no way to apply, and a script option for per-still camera overrides is a feature for five one-off shots. The recipe lives in the table above. Consequence: a plain `python3 scripts/attract_stills.py` now re-takes nothing; `--all` re-takes all six (and puts the covered framing back).

## Assumptions

- **A1** [confirmed] Re-shoot the five other loading stills (heli-holzbruecke first, then train, ente-1952, postauto-sisseln, cablecar-future) the way #2308 did: real GPU-browser screenshots with the subject in the lower third, near the horizontal centre so a phone keeps it, and adjust each still's Ken Burns from/to so the pan never drifts the subject back under the load box.
- **A2** [confirmed] `scripts/attract_stills.py` serves on 127.0.0.1, which the remote GPU browser cannot reach: handle it by hand-framing each still like `plane-rhine` or by fixing the script. (Picked: hand-framing, see "The stills script".)
- **A3** [high] Lower third, horizontally centred, same rule as #2308 A4. The box geometry is the one measured there (`index.html:258`, y 30-55 % desktop, 11-32 % phone).
- **A4** [high] Subject placement comes from raising `follow.look` only. Rejected: shifting the camera sideways or moving the track; the look target keeps the subject at the horizontal centre, which the phone slice needs.
- **A5** [med] The enrich run itself shoots and commits the five webps (as #2308 did). Rejected: leaving the shooting to the pipeline, which runs on a GitHub runner without the GPU browser.
- **A6** [med] `cablecar-future` also gets a closer camera (back 22, side 24 instead of 28, 42): at look 11 with the old camera the cabin was a few pixels. Rejected: only raising `look`.
- **A7** [med] The pictures were taken on the second GPU browser (Intel UHD 600) because the main one lost the page during the world boot; colours match the renderer well enough for a still that is on screen for 4 s behind a box. Rejected: SwiftShader (flat and dark).
- **A8** [med] All five pans zoom in and drift down, x at most 1 %, replacing the old sideways drifts of up to 3 % (`attractstills.js:17-21`), which would carry the subject out of a phone's central slice. Rejected: keeping each picture's own direction.
- **A9** [med] The five names join `HAND_FRAMED`, so a script re-run no longer touches them. Rejected: fixing `serve()` (does not give the framing), see above.
- **A10** [med] Verified by emulating the Ken Burns on the stored pictures (0/50/100 %, 1280x720 and 390x844, box drawn), not by loading the game's loading screen. German text and 360x640 phones (box 207 px) are not checked; the subjects' top edge is at y 63-69 %, far below the box on every layout.

## Consequences

- `attract_stills.py` re-runs leave all six stills alone unless `--all` is given.
- The pictures differ from what the tour shows a second later (the tour's camera is unchanged), so the crossfade into the first live scene is no longer a like-for-like cut; the plane still already had this since #2308.
- Dependency: #2306 and #2307 also edit the stills code; this issue changes five `ATTRACT_STILLS` entries and their test. Both are merged on `main` already (`stillAdvance`, `stillsHandover` present), so no ordering constraint.
- Finding, not in scope: `scripts/attract_stills.py` `serve()` still binds `127.0.0.1` and the main GPU browser dropped the page at ~50 s during the world boot on four attempts on 2026-12-22.
