# Intro: the Venom flies low along the Schupfart–Eiken valley, with a cut to the cockpit HUD (#2399)

## Goal

A new tour scene `venom-valley` (10 s, three hard-cut shots): the Venom J-1648 low over the Eikerstrasse cut from Schupfart
to Eiken. Shot 1 a roadside fly-by, shot 2 a **cut to the cockpit with the green HUD** through the bend, shot 3 a chase out
of the valley. `venom-action` (the loop over the Rhine) stays as it is.

**Status: framing approved by the maintainer** (B1, 2026-12-22). Scout sheet: `docs/ai-notes/2026-12-22-venom-valley-scout.webp`.

## Design

- **Scene.** `{ id: 'venom-valley', vehicle: 'venom', layer: 'modern', seconds: 10 }`, appended at the end of `ATTRACT_SCENES`
  (`attract.js:23`). `attractOrder` keeps list order inside a layer group (`attract.js:51`), so it plays after
  `harvester-field` and not next to `venom-action`. `sceneMax` (15) already allows it (`attract.js:31`).
- **Shots.** The `shots` mechanism of #2393 is used as it ships: `shotAt` (`attract.js:73`), per-shot vehicle track, camera and
  `roll` (`placeAttractScene`, `game.js:11394`). Seconds 3 / 4 / 3. Each shot carries its own slice of one continuous jet path,
  so the jet is in the same place on both sides of a cut (the entry file's slices join to 0.00 m and the same roll).
- **The jet's path.** A smoothed copy of the Eikerstrasse centreline (road id 374737894, `data/world_hochrhein.json`, 1057 m, its `zp`
  elevation profile 197 m at Schupfart to 124 m at Eiken), box-filtered over +-150 m so the bend is wider than the road's own
  (R about 136 m at the apex (1174, 3382)). 62 m/s (223 km/h), **36 m above the road profile**, pitch along the descent (about
  -4 deg), arc length 360 to 980 m of the road, i.e. from the straight east of the bend to the straight towards Eiken. Banked by
  `roll` keys from the path's yaw rate (`atan(v * yawRate / g)`, capped at 65 deg, negative in the left bend), peak load about
  2.2 g. Measured on the GPU browser with the scout: the jet stays at least 23.7 m over the terrain (lowest at 5.2 s, inside the
  bend where the hillside rises), the camera at least 2.2 m. The points are in
  `docs/superpowers/plans/2026-12-22-intro-venom-valley-entry.json` (generated from the road, then scouted).
- **Shot 1, fly-by (3 s).** A static camera on the road's right verge ahead of the jet: 3.5 m right of the road's centreline, 1.8 m over
  the road, 50 m beyond where the jet is at the cut, at (1075.8, 158.2, 3468.0), `aim: "vehicle"` (`game.js:11482`). The jet banks
  from the previous curve through level into the bend and cuts as it nears the camera. A camera 7 m off the path stood in the trees
  (scout 2: a trunk covered the jet), so it sits in the cleared corridor.
- **Shot 2, cockpit (4 s).** New camera kind `{ "cockpit": true }`. `placeAttractScene` skips `trackOf` for it. While it is the
  shot's camera: `showCockpit(jet, true)` (`planemesh.js:236`: the drawn cabin on, body and paint off), the camera on the flyer
  table's Venom eye (`JET_EYE`) in the jet's frame looking along its nose with `camera.up` banked with the jet (the maths of
  `planeEyeCamera`, `game.js:7256-7262`, on the tour jet's node), `setCameraNear(CAM_NEAR.cockpit)`, the dials turned with
  `tickCockpit` (`game.js:9809`), and no menu band offset (`applyAttractBand` is skipped so the cabin and the HUD stay registered).
- **The HUD.** `jethud.js` draws it unchanged. `jetHudState()` (`game.js:9836`) returns the tour jet's values while the cockpit shot is on:
  a pure `tourFlightValues(sample, t)` in `flighthud.js` takes the jet's pose at `t - h`, `t`, `t + h` and gives speed (km/h),
  vertical speed, heading (`headingDeg`) and g (the same `|a + g| / g` as `loadFactor`, `flighthud.js:24`); altitude and radar
  height from `altitudeAsl` / `planeGround` as the player's HUD does; THR is a fixed 100 (the afterburner is lit in the tour jet,
  `game.js:11322`). `body.jethud` is not toggled: that class is about the player's plane and hides its DOM plates.
- **The menu.** Measured on the GPU browser (tour running, `#overlay .logo`, `.mid`, `.bar`): the picture band the menu leaves free is
  y 279-743 of 1080 (26-69 %) at 1920x1080, y 235-383 of 720 (33-53 %) at 1280x720 and y 132-231 of 844 (16-27 %) at 390x844. The
  HUD occupies y 27-64 % (`hudLayout`, `hudtape.js:33`): it fits only at 1080p; at 720p the heading tape sits behind the logo's
  edition plate and the G / VS / THR tags behind the first button row, on the phone it is hopeless (bottom row of the scout sheet).
  So while the cockpit shot runs the menu chrome (`#overlay .start`: tags, logo, sticker, bar) is ghosted to 15 % opacity with a
  0.25 s transition (class `cockpit` on `#overlay`, `index.html`), buttons stay clickable.
- **Leaving the shot.** Shot 3's chase is a follow rule `{ back: 22, up: 5, side: 7, look: 1 }`. `drawAttractScene` puts the cabin
  off, `camera.up` to (0, 1, 0), the near plane back to `CAM_NEAR.out` and the overlay class off on the cut; `hideAttractVehicles`
  does the same for a tour stopped mid-shot (`game.js:11364-11370`), so a race started during the cockpit shot has no HUD, no
  cabin and a normal menu.
- **Reduced motion.** The scene holds the first frame of shot 1 (`game.js:11433`); the cockpit is never shown.

## Landing order

#2429 (landmark orbits) and #2440 (landscape) add scenes to the same files. All three append: `ATTRACT_SCENES` (`attract.js`),
`data/attract-hochrhein.json`, `SCENE_IDS` in `tests/attract.test.mjs:7` (an ordered `deepEqual`), the aircraft count in
`tests/attract.test.mjs:494-498`. Whoever lands second rebases and keeps the first one's entry where it is. The plan appends this
scene without reordering others.

## Assumptions

- **A1** [confirmed] Replace or add: "Neue Szene zusätzlich": `venom-action` stays; the Schupfart–Eiken valley low pass with the cockpit cut is a NEW, additional tour scene.
- **A2** [confirmed] Cockpit: the scene includes a hard cut to the cockpit view with the green HUD during the low pass (maintainer: "in venom introszene tiefflug auch cockpit mit HUD zeigen").
- **A3** [confirmed] Scout before dispatch: "Ja, Scout und Abnahme": during enrichment, scout screenshots of the planned shots on the GPU browser (3 frames per shot: start/middle/end, plus the cockpit/HUD shot), one contact sheet, `docs/ai-notes/2026-12-22-venom-valley-scout.webp`; the framing is approved by the maintainer before the issue is dispatched (B1).
- **A4** [med] Position: the scene is appended at the end of `ATTRACT_SCENES`, after `harvester-field` (`attract.js:23`).
  Rejected: right after `venom-action` (`attract.js:14`), which would play two Venom scenes back to back. The maintainer gave no position.
- **A5** [med] Length 10 s in three shots 3 / 4 / 3 (the cockpit gets the most). Rejected: 15 s like the coupé; a low pass at 62 m/s is a short
  event and the loop already grew by 15 s. The issue lists "when it cuts to the cockpit and back" as open; the coupé's hard cuts (#2393) are the model.
- **A6** [high] Shots, not a new scene mechanism: the `shots` field of #2393 carries the three cuts (`attract.js:73`, `game.js:11394`).
  Rejected: a second scene entry for the cockpit part, which would dip to black between the two halves of one pass.
- **A7** [med] The cockpit view is a camera kind `{ cockpit: true }` on the shot. Rejected: a hand-authored camera path at the eye: the eye is
  a fixed point in the jet's frame (`JET_EYE`, `jet.js:36`) and the view has to bank with the jet, which a campath (yaw and pitch only) cannot do.
- **A8** [med] The HUD reads the tour jet's own values (`tourFlightValues`). Rejected: boarding the player's Venom (`PLANE`, `planeCamera`):
  it owns the car, the input, the audio and the camera, and the tour would have to hand all of that over and back for 4 s.
- **A9** [med] The cockpit shot is the middle 4 s, from the end of the straight through the left bend, where the horizon rolls to 62 deg and the heading tape moves
  (scout frames). Rejected: the cockpit on the straight, where the HUD is static.
- **A10** [med] The jet flies a widened copy of the road: 62 m/s, +-150 m box filter, banks to 63 deg, about 2.2 g. Rejected: the road's own radius
  (136 m at 62 m/s is 2.9 g and a 70 deg bank) and 85 m/s (4.2 g at the same filter): the HUD's G cell would read a fighter's 4 g in a valley.
- **A11** [med] 36 m over the road, 23.7 m over the terrain at the lowest. The existing venom test needs 10 m (`tests/test_attract.py:477-496`);
  the trees in the cut stand about 15-18 m (scout frames). Rejected: 25 m over the road, which was 14 m over the hillside inside the bend, with crowns in the cabin window.
- **A12** [med] The HUD ignores Ctrl+H (`hud-off`): it is the scene's picture, not the player's overlay (`game.js:9837` checks it for the player).
- **A13** [med] THR reads 100 in the cockpit shot, as the afterburner is lit in the tour jet (`game.js:11322`); the other four values are live.
- **A14** [med] The menu chrome is ghosted to 15 % while the cockpit shot runs, and the band view offset is off (`applyAttractBand`, `game.js:11508`):
  with the offset the cabin moves up while the HUD canvas stays put and the flight-path symbol leaves the gunsight. Rejected: the menu as is (the
  heading tape behind the edition plate, the tags behind the buttons, sheet row 4), a HUD scaled into the free band (8 px text at 720p), no cockpit shot on small screens.
  The 15 % is the scout's pick; the maintainer can choose 0 to 30 %.
- **A15** [high] Reduced motion holds the first frame of shot 1, so no HUD (`game.js:11433`). A stopped tour clears the cabin, the near plane and
  `camera.up` (`hideAttractVehicles`, `game.js:11364`).
- **A16** [med] The HUD canvas stays under the menu overlay's tint (the z-order the player's HUD has); the sheet's row 2 shows it that way.
  Rejected: raising `#jethud` above the overlay, which would put the HUD over the black dip between scenes if a shot were ever placed at a scene's edge.
- **A17** [med] Browser tests are written but not run in the pipeline (no GPU browser there, `AGENT-NOTES.md:109-117`); the PR's `Tests` run does it, as for #2393.
- **B1** [confirmed] Framing, approved by the maintainer on 2026-12-22: "Abnehmen + dispatchen" -- framing, shot lengths 3/4/3, cockpit view, and the menu ghosted to 15 % during the cockpit shot, as shown in
  `docs/ai-notes/2026-12-22-venom-valley-scout.webp` (3 frames per shot; shot 2 is the boarded Venom posed on the scene's own points with the real cabin and HUD,
  composited with the real menu chrome; the jet in shots 1 and 3 is small in the free band, as for the other scenes).
  The maintainer approved the sheet as shown, no changes; the entry file is used as is.

## Consequences

- The tour loop is 10 s longer (one more modern scene).
- `tests/attract.test.mjs` counts the aircraft scenes (`:498`, three) and lists the ids (`:7`): both change.
- The tour jet's cabin mesh already exists (`buildVenomJet` builds it, `venommesh.js:358`); the cockpit shot only switches it on.
- Two Venom scenes now play: the loop over the Rhine and the valley pass. A tour viewer sees the jet twice per loop.
- For 4 s per loop the menu is nearly invisible (15 %): a player who wants to click in that window still can.
- No dependency on another issue's plan; a merge order with #2429 and #2440 (see Landing order).
