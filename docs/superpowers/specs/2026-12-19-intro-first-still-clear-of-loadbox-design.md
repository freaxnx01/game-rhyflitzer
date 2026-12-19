# Intro: the first loading still, clear of the load box (#2308)

Status: draft 2026-12-19. Issue #2308, Intro/attract mode (#2071). The new still `assets/attract/plane-rhine.webp` is already committed
with this spec; the pipeline only wires in the pan values, a guard in the stills script, a test and the changelog entry.

## Problem

The first loading still shows the Super Cub at the exact centre of the picture, and the load box (`#loadbox`, `index.html:252`) is
centred too, so the box covers the plane for the whole 4 s the still is on screen (tester feedback, Intro, 2026-12-19).

## Decision (confirmed)

Re-take the shot on the GPU browser with the plane in the lower third, and set that still's Ken Burns so the pan never drifts the plane
back under the box. The shot is a real screenshot from the game (header of `attractstills.js`).

## What was measured

The load box is not centred on the screen: it is `position:absolute; top:50%` inside `.mid` (the band between logo and bar), so
its centre sits above the screen centre. Measured on the GPU browser (real DOM, English text, longest message):

| Viewport | Box (x, y, w x h) | Share of picture height covered |
|---|---|---|
| desktop 1280x720 | 340, 218, 600 x 181 | y 30% to 55% |
| phone 390x844 | 16, 91, 358 x 181 | y 11% to 32% |

German text needs one more line on very narrow phones (360x640: 207 px high). `object-fit:cover` (`index.html:264`) crops a
portrait phone to the central ~26% of the picture's width, so a subject at a side of the picture is out of view there. The
subject has to be in the lower third AND near the horizontal centre. The upper third is under the logo, so the lower third is the one place free on both layouts.

## The new still

- Plane at x 42-59%, y 73-82% of the 1280x720 picture, flying over the Rhine bank with the Holzbrücke in the lower left, the
  Fridolinsmünster and the town of Bad Säckingen behind it, sunset sky. Same format as the others: 1280x720 webp, 35 KB (budget
  for all six: 1200 KB, now about 385 KB).
- How it was framed (for a future re-take): the live `planes-rhine` scene flies far east of the town (`data/attract-hochrhein.json`,
  x 1150 to 910), where the plane is small over fields. The shot instead uses the `heli-holzbruecke` track shifted by z -90 for the plane,
  follow camera `back 26, up 8, side 14`, the look target raised by 9 m so the plane sits in the lower third, 3 s into the scene,
  GPU browser, 1920x1080 canvas, scaled to 1280. It is therefore NOT what `scripts/attract_stills.py` produces for this scene.
- Candidates kept by the enrich run (outside the repo): three JPEGs and a composite with the box drawn over the chosen one (see the
  run report).

## Pan (to wire in)

`plane-rhine`: `from {x: 0, y: 0, scale: 1.06}`, `to {x: 0, y: 1, scale: 1.14}` (was `-2, 0, 1.08` to `2, -1, 1.16`). Scaling is about the
centre, so a plane in the lower third drifts DOWN and away from the box; x stays 0 so the plane stays in the phone's central
slice. Checked in the real DOM at 0, 50 and 100% of the pan on 1280x720 and 390x844: the plane never touches the box.

## Other stills against the load box (findings only, not re-shot)

Checked by eye in the real DOM, Ken Burns at 0 / 50 / 100%, with the current pan values:

| Still | Desktop 1280x720 | Phone 390x844 |
|---|---|---|
| `heli-holzbruecke` | **covered**: body and rotor sit behind the box's upper right | cropped at the right edge and behind the box |
| `train` | **partly covered**: loco upper body and "SISSELN" lettering under the box; wheels visible | clear |
| `ente-1952` | **partly covered**: roof and upper half under the box | clear |
| `postauto-sisseln` | **partly covered**: roof and windscreen at the box's lower edge; front visible | clear |
| `cablecar-future` | **partly overlapped**: cabin at the box's left edge, cables under it | clear (cabin cropped at the left edge) |

Worst case first: `heli-holzbruecke`. Not part of this issue; a follow-up can re-take them the same way (subject in the lower third,
near the centre).

## Assumptions

- **A1** [confirmed] Fix = re-take the shot. Answer: "Re-take the shot: a new real GPU-browser screenshot with the Super Cub in the upper or lower third or at a side, clear of `#loadbox` (centred, up to 600 px wide, `index.html:252`) on desktop and phone layouts; adjust that still's Ken Burns from/to so the pan does not drift the plane back under the box."
- **A2** [confirmed] Who takes it. Answer: "Enrich takes it now: YOU shoot candidates on the GPU browser in this enrich run, pick the best one, and commit the new `assets/attract/plane-rhine.webp` (same size/format as the other stills, 1280x720 webp, similar mood: plane over the Rhine near the Holzbrücke/Bad Säckingen) together with the spec. The pipeline then only wires in pan values and tests."
- **A3** [confirmed] Other stills. Answer: "Also check the other five stills against the load box (desktop 1280x720 and a phone portrait viewport) and list any whose subject is covered; do not re-shoot those, just record them in the spec as findings."
- **A4** [high] Lower third, horizontally centred (not upper third, not a side). Rejected: upper third (under the logo) and a side (a phone shows only the central ~26% of the width, `index.html:264` `object-fit:cover`).
- **A5** [high] Box geometry is measured, not assumed from `index.html:252`: it is centred in `.mid`, so on desktop it spans y 30-55%, on a 390x844 phone y 11-32%.
- **A6** [med] The still is a hand-framed shot of the Holzbrücke/town area, not the live `planes-rhine` scene. Rejected: shooting the live scene as it is (plane small over fields, no landmark, dull next to the other five); the tour's own scene is unchanged (`data/attract-hochrhein.json` is not touched).
- **A7** [med] Pan `1.06 -> 1.14`, x 0, y 0 -> 1, replacing the old `-2..2` sideways drift (`attractstills.js:15`). Rejected: keeping the sideways drift, which moves the plane out of a phone's central slice.
- **A8** [med] `scripts/attract_stills.py` skips `plane-rhine` by default (marked hand-framed, `--all` re-takes it too), so a later re-run does not put the centred plane back. Rejected: letting the script produce it (it cannot frame the plane off-centre).
- **A9** [med] Verified on two viewports (1280x720, 390x844) with the English load text. German text and 360x640 phones (box 207 px high) were measured but the new still was not screenshotted there; the plane's rows (y 73-82%) leave room.
- **A10** [med] The webp was encoded with Pillow (q78, method 6) because `cwebp` is not installed on agent-dev; it is 35 KB, smaller than the old 72 KB, with the same dimensions. If it looks too soft, re-encode with `cwebp -q 78`.

## Consequences

- `attract_stills.py` re-runs leave `plane-rhine.webp` alone unless `--all` is given.
- Finding for a separate issue (not in scope): `scripts/attract_stills.py` serves the game on `127.0.0.1`, which a remote GPU browser (`PW_CDP_ENDPOINT`) cannot reach (`net::ERR_CONNECTION_REFUSED`); other tools bind the LAN via `tests/gpu_browser.py` `bind_for`.
- Dependency: #2306 (stills overtaking each other) and #2307 (handover into the tour) also edit the stills code (`attractstills.js`, `game.js` `drawAttractStills`). This issue changes one `ATTRACT_STILLS` entry and its test; a merge conflict is possible if either restructures that array. Merge order does not matter otherwise.
