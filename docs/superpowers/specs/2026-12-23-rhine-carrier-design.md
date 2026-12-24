# Aircraft carrier on the Rhine: design (#2140)

## Intent

A player flying the Super Cub or the Venom finds an aircraft carrier lying in the Rhine at Sisslerfeld. It has no business being there, and that is the joke. The experience has three steps:

1. **Surprise.** The carrier is just there. Nothing announces it: no toast, no map marker, no jump-list entry.
2. **Fly-over.** Passing low, the player notices other jets parked on the deck. The carrier feels in service, not an empty slab.
3. **The real challenge: landing.** In the Venom the hook has to catch a wire, or the player has to go around. A catch is clearly visible and ends in a hard, sudden stop. A catapult launch then sends the player back into the air for the next try.

## Goals

- An **Essex-class** carrier, built in code like the Venom (`venommesh.js`): about **267 m** long, a flight deck of about **33 m**, about **45 m** over all with the island and sponsons. The **flight deck is wooden** (the Essex class really had Douglas-fir planks): weathered light wood with painted white and yellow lines. The island and funnel stand on the starboard side. The hull is grey.
- **Berth B, Sisslerfeld:** centre at world **(850, -524.5)**. The river axis runs due east–west there (`th = 0`). The Rhine is 189 m wide, which leaves about 69 m of free water on each side of a 45 m ship. The water level is 5.50 there (data/world_hochrhein.json "Rhein", `WATER.levelAt`). The flight deck stands about **16 m above the water** (Essex freeboard).
- **The bow points east (upstream).** Landings come in from the **west**, heading east (`th ≈ 0`). The river is straight and clear for about 700 m in both directions (the closest obstacle is a 17 m building about 1.66 km east, 41 m off the axis). The catapult launches eastward over the bow.
- **Visible only while flying:** the carrier exists in the scene whenever the player is boarded in the Cub or the Venom (`PLANE.on`), and is gone otherwise. That means no draw cost, no collision and nothing seen from the car, on foot, in the helicopter or in the train.
- **Parked jets:** **2–3 Venoms** stand on the forward deck area beside the island, away from the landing area and the wires. They use the existing Venom mesh in a naval grey (Sea Venom look) and do not move. They are solid: flying or rolling into one is a crash.
- **Venom landing with hook and wires:**
  - The **hook lowers automatically** when the Venom is near the carrier (for example within about 1.5 km and low), just as the gear works today. No key is involved.
  - The aft deck carries **4 arresting wires**, visible as cables across the landing area.
  - **Catch:** the Venom touches down on the deck (the touchdown rules for vertical speed, roll and pitch are those of `touchdown()`) and its hook crosses a wire. The plane then stops in about **1 s**.
  - The stop shows as a **jolt**: the camera and the plane pitch forward sharply and the wire visibly stretches.
  - A toast names the wire, for example „Seil 2 gefangen!“ / "Wire 2 caught!". It is toast text, not a saying.
  - **Miss (bolter):** a touchdown past the last wire, or a hook that skips every wire, says „Bolter – durchstarten!“ / "Bolter – go around!". The deck does not brake the Venom: the player has to add throttle and climb away. Whoever does not rolls off the bow into the water, which is a crash. The water saying „Grüss mir die Fische!“ may follow as it does elsewhere.
- **Super Cub:** it **lands freely**. The deck counts as a strip, like the runway or a wide road (#1868), so the Cub touches down and rolls out with no hook and no wires. Rolling off the deck ends in the water.
- **Water and hull:** below deck height, the hull is solid. Flying into the side of the ship is a crash.
- **Catapult launch:**
  - Once the plane stands still on the deck after a catch, a Cub roll-out or a stop, it can be set onto the catapult at the bow, facing east.
  - A prompt tells the player to go to full throttle and press the catapult key.
  - Firing accelerates the Venom from 0 to above `vLiftAuto` within the catapult stroke, so it leaves the bow flying.
  - The Cub may use the catapult too, or simply take off down the deck.
- **Strings** in de and en, as all player text in the game.

## Non-goals (this version)

- No manual hook (key) and no manual gear. These belong to the advanced mode, #2141 / #2135.
- No landing signal officer, no "wave off" calls, no glide-slope lights (meatball).
- No helicopter landing on the carrier, and the carrier does not show while the helicopter flies.
- No moving ship, no wake, no waves, no rocking.
- No Sketchfab or other third-party model.
- No map marker, no J target, no attract/intro scene. These may come later, but must not spoil the surprise now.

## Anti-goals (a failure even if it works)

- The carrier visible or announced before the player flies: it spoils the surprise.
- A noticeable load-time or frame-time cost when not flying. The carrier is built lazily, the first time a plane is boarded, like the Venom twin (`seatInPlane`), and is hidden, not rebuilt, afterwards.
- A hook landing that feels random. Whether a wire was caught, and which one, has to be clear and repeatable from the approach.
- Breaking the existing runway, road-landing or crash behaviour away from the carrier.

## Constraints

- Buildless vanilla JS, the patterns of the repo: pure, node-testable math in its own module (for example `carrier.js`: the deck frame, `onDeck(x, z)`, the deck height, wire crossing and catch, the catapult step), with meshes in a separate builder (for example `carriermesh.js`) using the helpers of `planemesh.js` and few draw calls.
- `planeGround(x, z)` returns the deck height on the deck while the carrier is present, and the touchdown check treats the deck as a strip. Away from the carrier nothing changes.
- The flight model stays in `plane.js`. The trap and the catapult are state changes applied by `game.js` around `stepPlane`, not new physics in `stepAir`.
- Keys: the catapult key must be **free in plane mode**. Check every key handler file before you claim one (`game.js`, `controls.js`, `pause.js` and the others). Show it in the plane's key bar / hint.
- Mesh changes re-record the world fingerprints in the same PR (`tests/test_world_fingerprint.py`).
- TDD: node tests for the pure module, plus one Playwright file for the in-browser behaviour (visible only while flying, Cub lands, Venom catches a wire and stops, bolter, catapult launch).
- CHANGELOG entry (de with an `- en:` line), timestamped in Europe/Zurich.

## Left to the builder (calls made in this document)

- The exact deck markings, the island shape, the hull colour shade, and the wire spacing and height. They follow the Essex look.
- The jolt's exact camera curve and duration, and how the wire stretch is drawn.
- **The hook model (deterministic, no randomness):** the hook is a point a fixed distance behind the main gear, at deck height whenever the wheels are on the deck. A catch is a **swept test**: between two steps, the hook point passes a wire's along-deck position while it is on the deck. A hook that touches down short of a wire and then rolls over it also catches. The hook counts as down whenever the auto-hook trigger is met. Pitch does not matter beyond `touchdown()`'s own limits.
- **Approach direction:** a wire only catches when the Venom heads east within about ±20° of the deck axis and is within the landing area's width. Any other touchdown (from the east, sideways, past the last wire) is a bolter.
- **`touchdown()` thresholds** stay as they are. If a normal carrier approach fails under them, retuning them for the deck only is allowed, as long as the runway and road landings keep their current verdicts (pin that in tests).
- **After a bolter the Venom has no brakes on the deck** (no deck braking and no wheel brake): the go-around is forced, as intended. The catapult gate is "standing still on the deck" (speed about 0), which a catch, a Cub roll-out or a Cub braking to a stop all reach.
- **The island and funnel are solid** (a box, like a building): hitting them in the air or rolling into them is a crash.
- **Fingerprints:** re-record only if the carrier is in a fingerprinted scene. It is built lazily on boarding, so it probably is not, and then there is nothing to re-record. But `planemesh.js` helpers or shared meshes that change do count.
- How the plane gets onto the catapult (a short fade and reposition is fine), and where the parked Venoms stand, as long as they are clear of the landing area.
- The hook-lowering trigger distance and height.
- Era (1952) and the future layer: no carrier there, the same rule the Venom twin follows.
- Multiplayer: the planes are already single-player (`canBoardPlane` excludes `NET.session`), so nothing extra is needed.
