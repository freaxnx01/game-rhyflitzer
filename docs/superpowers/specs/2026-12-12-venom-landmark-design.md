# The Venom J-1648 as a landmark: J list, sights, checkpoint pool (#1966)

## Goal

The Venom J-1648 on its mount at Flugplatz Schupfart (#1419) becomes a proper destination. One new entry in the landmark
list puts it in the J list, in the sights and in the pool the random race courses draw their checkpoints from. In the
1952 layer, where the jet is absent, the entry is not offered.

## Finding: one list serves all three places

The issue names three places. The code has one source for them.

- **J list.** `JUMP_ENTRIES` is `landmarkEntries(REGION.landmarks, ...)` (`game.js:4964`). `REGION.landmarks` is
  `LANDMARK_INFO` on the Hochrhein (`regions.js:13`). The dialog shows `eraJumpEntries(JUMP_ENTRIES)` (`game.js:9233`).
- **Sights (Sehenswürdigkeiten).** There is no second list. The game's own text calls the landmark list the sights:
  "ausgelost aus den Sehenswürdigkeiten" (`strings.js:1738`, English "drawn from the landmarks", `strings.js:658`), and the
  J dialog is "Wahrzeichen suchen" (`strings.js:1853`). `viewpoints.js` is the separate photo hunt (4 hand-picked
  viewpoints, #508); it is not a sights list and stays untouched. Landmark entries carry a name and a Gemeinde, no text, no
  icon (`landmarks.js:104-113`), so there is nothing more to add than the entry.
- **Checkpoint pool.** `randomPool()` (`game.js:6794`) is `JUMP_ENTRIES` minus ramp, wreck and depot entries, each at
  `e.draw || e.j || [e.x, e.z]`, kept when it snaps to today's road graph within 60 m. `randomCourse` (`courses.js:77`) picks
  points `minGap` 300 m apart (`courses.js:43`), so the draw is occasional by construction: it picks 6 points (5 checkpoints and a finish) from the whole pool.

So the work is one `LANDMARK_INFO` entry plus tests. No `game.js` change.

## Design

A new item right after `Flugplatz Schupfart` in `LANDMARK_INFO` (`landmarks.js:37`), same Gemeinde:

```js
{ name: 'Venom J-1648', gemeinde: 'Schupfart', at: [-1020, 4700], jump: [-1014.6, 4716.9], look: [-1020, 4700], modern: true },
```

- `at` is `VENOM.at` (`venom.js:10`), the jet's middle. A node test pins the two together, so the entry cannot drift if the
  jet moves.
- `jump` is the end of the unclassified lane (the Staffelweg start), 17.7 m north of the jet, a road that exists in 1952 and
  today. J snaps to the nearest jumpable road, which this point is on. It is the same point the airfield's `draw` uses
  (`landmarks.js:37`).
- `look` is the jet: `jumpHeading` (`game.js:4994`) turns the car to face it, so the nose and the plaque are in front.
- `modern: true` is the era flag every era-only landmark carries (`Hallenbad Sissila`, `A3-Brücke Mumpf`,
  `landmarks.js:48`, `:16`). `landmarkEntries` copies it to the entry (`landmarks.js:110`); `eraShown`
  (`timelayer.js:9`) hides the entry in 1952 from the J list and the minimap marks, matching the jet itself, which is built
  under `ERA_COLLECT` (`game.js:2926`).
- The name is a proper name, never translated (`strings.js:2`).
- No `draw`: the entry's `jump` is already on the road network, and `randomPool` falls back from `draw` to `j`.

### Why the entry does not use the airfield's anchor

`Flugplatz Schupfart` takes its position from `anchor: 'flugplatzSchupfart'`, about 200 m west of the jet. The jet's own
position lives in `venom.js`, not in the anchors, so the entry uses a fixed `at`, like `A3-Brücke Mumpf` does.

## Era layer (1952)

- The J list and the minimap marks drop the entry (`eraEntries`, `game.js:9224`; `eraJumpEntries`, `game.js:9227`).
- The random course draw does **not** read the era: it must not depend on device state, so every device gets the same course
  from the same seed (`game.js:6791`, spec A14 of #1417). So a drawn course can hold the Venom as a checkpoint on a device in
  1952. The checkpoint is the lane end, which exists in 1952; only the jet is missing. `A3-Brücke Mumpf` and
  `Hallenbad Sissila` behave the same today.

## Out of scope

- Boarding or flying the jet: #1946.
- Lettering on the boom: #1942.
- J while flying the Super Cub: #1945 changes `placeOnRoad` and `jumpTo`; this entry only supplies data that code reads
  (`p.j`, `p.look`), so the two do not collide.
- A text or icon for the sights: the list has none.

## Test plan

- Node (`tests/landmarks.test.mjs`): the list holds 52 entries; the Venom item is as above; its `at` equals `VENOM.at`; its
  entry sorts straight after the airfield in Schupfart; `eraShown(entry, true)` is false.
- Node (`tests/randomtargets.test.mjs`): `Venom J-1648` is in the pool of the real world file, at its `jump` point.
- Playwright, one test (`tests/test_venom.py`): J, type "venom", Enter, the car stands within 25 m of the jet and faces it;
  then 1952 (<kbd>Ctrl</kbd>+<kbd>Y</kbd>) and J no longer lists it. The existing airfield row check in
  `tests/test_jump.py:552` gets the new row in its expected list (edited, not run).

## Assumptions

- **A1** [high] The sights are the landmark list; there is no separate sights list to extend. Rejected: adding the jet to `viewpoints.js`. `strings.js:1738` says the random courses are drawn "aus den Sehenswürdigkeiten", and that is `randomPool()` over `JUMP_ENTRIES` (`game.js:6794`); `viewpoints.js:10` is the photo hunt with 4 hand-picked views.
- **A2** [high] One `LANDMARK_INFO` entry covers all three places, with no `game.js` change. Rejected: a special-cased entry pushed from `venomBuild`. `landmarks.js:104` builds every list entry from this data and `game.js:4964`, `game.js:9233` and `game.js:6794` all read `JUMP_ENTRIES`.
- **A3** [high] `modern: true` is the right era marker. Rejected: a new era field. Every era-only landmark uses it (`landmarks.js:16`, `:44`, `:48`) and `eraShown` reads it (`timelayer.js:9`).
- **A4** [med] The entry is listed as its own row `Venom J-1648` under the Gemeinde Schupfart, next to `Flugplatz Schupfart`. Rejected: merging it into the airfield row; the issue asks for "an entry for the Venom". The airfield row stays for the Super Cub.
- **A5** [med] J lands the car at the lane end 17.7 m north of the jet, facing it. Rejected: parking beside the wing on the residential parking lane at (-1010.4, 4705.4), 3 m from the wing tip, which is a modern road and sits next to the collider boxes (`venomBoxes`, `venom.js:51`). The lane end is a 1952 road, so the landing is the same in both eras' road graphs.
- **A6** [med] The Venom shares its draw point with the airfield (`landmarks.js:37`). Two pool entries at one spot are never in one course, because `minGap` is 300 m (`courses.js:43`), but each course that reaches Schupfart now has two ways to get there. Rejected: excluding the Venom from the pool, which the issue asks against.
- **A7** [med] A random course drawn on a 1952 device may name the Venom as a checkpoint, at the lane end where the jet is missing. Rejected: filtering `modern` entries from the pool in 1952, which would give two devices different courses from one seed (`game.js:6791`, A14 of #1417). The existing modern entries behave the same.
- **A8** [low] "Occasional" means the draw as it is: the Venom gets the same chance as any other pool entry (one pool entry among the others), no weighting. Rejected: a lower weight or a fixed share; nothing in the repo describes either.

## Consequences

- The pool grows by one entry, so every other entry's chance per course falls slightly. Schupfart is now reached by two entries, so courses with a Schupfart checkpoint become about twice as likely as before.
- The J dialog's Schupfart chip shows two rows; `tests/test_jump.py:552` expects one.
- The entry count test (`tests/landmarks.test.mjs:72`, 51) moves to 52.
- The minimap landmark marks and the navigation lists read the same entries, so the Venom shows there too, and drops out in 1952.
- If #1946 moves or renames the jet, the pin test (`at` equals `VENOM.at`) fails first.
