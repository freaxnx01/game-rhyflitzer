# Choose the aircraft in a hangar at Schupfart (#2714)

UI: `docs/design/schupfart-hangar/wireframe.md` and `flow.md`. **The owner approves both before any UI code is written.**

## Intent

With the Hunter (#2691) J has three aircraft rows; #2692 to #2699 add eight more. Eleven similar rows are too many to
scan, and the lazily loaded aircraft have nothing at Schupfart to walk up to. The owner agreed on 2026-12-26 to a hangar
where you look at an aircraft, page to the next one and get in ("auswahl in hangar finde ich gut").

## Goals

- A door in the existing hangar row, opened with <kbd>E</kbd> on foot or in the car, or from anywhere through J.
- One aircraft on the stage at a time, with name, year, top speed and one sentence.
- Only the aircraft being looked at is loaded, and its model is released when you page on or leave.
- J shows one hangar row instead of a growing block of aircraft rows; typing a name still finds the direct row.

## Non-goals

- No interior to walk through and no aircraft standing in the open hangar.
- No change to flying, to the runway start or to the Super Cub and Venom, which stay boardable where they stand.
- No paint choice, comparison bars, gallery grid or unlocking.
- No new Pedia entries and no link to the Pedia.
- No entries for #2692 to #2699: each of them adds its own.

## Anti-goals

- Skimming through eleven aircraft downloads eleven aircraft.
- A late download that changes the stage, or seats the player, after they have moved on.
- Anything of a lazily loaded aircraft in the start of the game.

## Constraints

- Not dispatched before the school visit in January 2027 and not before #2691 is merged; it lands with or before the
  further aircraft.
- #2691 is being built with a downloaded model instead of the code-built one in its plan. This design relies only on
  its loader and its build function, not on how the model is made.
- School iPads: memory and start time count.

## Approaches

**The view**

| | Trade-off |
|---|---|
| **Own dialog in the car selection's look (chosen)** | Reuses its CSS and pure turntable rules. A plain studio scene holds only the aircraft, so it works from anywhere in the world. |
| Extend the car selection | It is tied to the vehicle table, paint, the lobby and the race start; every branch would need an exception. |
| A hangar interior in the world | The nicest to walk into, but needs a cut-open building, collision and camera work, and J from afar would have to teleport first. |

**The J list**

| | Trade-off |
|---|---|
| **One hangar row; aircraft rows appear when typing (chosen)** | Short list, and the quick way by name stays. The rows stay in the data, so the other aircraft's plans keep working. |
| Keep all rows | The problem the issue describes. |
| Remove the aircraft rows | Loses the direct way and breaks tests and debug jumps that use it. |

The owner has not picked these; an unattended run did. They are assumptions A2 and A4 in the issue.

## Design

**Door.** The existing hangar row (OSM 57688327, 99 × 21.6 m) gets a painted door on its apron side at
(-1082.2, 4679.7): 30 m from the Cub's stand and 65 m from the Venom, so <kbd>E</kbd> always means one thing. The mapped
props, forests and car parks leave that spot free. On foot it is an entry in the enterables register, which brings the glow, the prompt, the
map mark and the "Enterable" chip. The car gets its own check: within 8 m and nearly standing. Door and entry are of
today and are gone in 1952.

**Opening.** Not in 1952, in a multiplayer session or during a delivery: a toast says the hangar is closed. Opening
from J while flying is fine; Back continues the flight. Opening cancels an aircraft pick from J that is still loading.
While the view is open the game stands still, as under the timetable: race clock included, and the engine sound is held.

**Stage.** The view always builds its own copy of the aircraft, also for the Cub and the Venom. So releasing it can never
touch the parked, displayed or flown one. A page waits 0.3 s before anything loads. A newer page, or closing, makes a
running load irrelevant. A failed load shows a message and "Try again".

**Releasing** frees the copy's geometry, materials and textures. The downloaded script stays, as a browser cannot unload
a module; coming back to an aircraft is therefore quick.

**Getting in.** From the door: seated on the runway, the car stays where it stood. From J: exactly the aircraft's J row.
Both are enabled only once the stage shows the aircraft.

**Card data** (`hangar.js`, pure):

| id | name | first flight | top speed |
|---|---|---|---|
| `cub` | Super Cub | 1949 | 180 km/h |
| `venom` | Venom | 1949 | 610 km/h |
| `hunter` | Hunter | 1951 | 730 km/h |

The speed is the game's own level full-throttle speed without <kbd>N</kbd>, rounded; a test checks it against the
flight model. The Hunter's comes from #2691's spec, the others follow from `accel / drag`. The years are the types'
first flights from general knowledge; an online check was not possible in the unattended run.

The view opens on the aircraft last looked at in this session, else on the first.

**Keeping it complete.** A test fails when an aircraft has a J row but no hangar entry, so #2692 to #2699 cannot forget
theirs.

## Left to the builder

The door's drawing, the studio's colours and light, exact spacing within the wireframe.

## Verification

- Node: the list, speeds, keys, framing, the J filter, the register entry, both languages.
- Browser (the PR's GPU shards): both ways in, both ways out, paging, one load per look, late and failed loads,
  released memory, 1952, multiplayer and delivery.
- By hand: the look on an iPad, and whether the door is easy to find.
