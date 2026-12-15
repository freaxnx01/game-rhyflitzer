# Attract mode: game scenes behind the main menu (#2071)

## Intent

The main menu should **bridge the loading time** and show **how varied the game is**: many vehicles (cars,
both planes, helicopter, train, Postauto, cable car) and both time trips (1952, future). It uses the real
game, not a video. A pre-rendered video was rejected: several MB of download, more load time, and it goes
stale after every graphics change.

Success: a first-time player, from the moment the page opens until they click a mode, always sees
something moving that comes from the game, and has seen most vehicle types before choosing.

## Facts this design rests on (recon 2026-12-15)

- The world is built **synchronously** in stages before anything renders. `loadStage()` (`game.js:222`)
  only paints the overlay's progress bar. The render loop starts after `endLoading()`
  (`game.js:10791`, `requestAnimationFrame(loop)` at `:10797`). During loading the canvas behind
  the overlay is blank.
- Load time:
  - **26 s on the user's Chromebook**.
  - 34.5 s headless on SwiftShader.
  - Minutes with a throttled CPU (`docs/ai-notes/2026-12-11-weak-hardware-perf.md`).
- After loading, the menu sits over a **static** 3D frame (camera parked at START+14 m, `game.js:10770`).
  The `frame()` loop already runs on the start screen.
- Only some things move on their own:
  - Postauto buses run on a timetable (`stepPostauto`, `game.js:5357`).
  - The cable car runs, but only while the future layer is visible (`stepCable`, `game.js:1986`).
  - Car, Super Cub, Venom, helicopter and train are **player-driven only**. There is no AI traffic.
- Camera waypoint playback exists:
  - `campath.js` provides `parseCamPath`, `buildTrack` and `sampleTrack`.
  - `game.js` provides `playCamPath` (`:10401`) and `stepCamPath` (`:10418`).
  - Today the path comes from localStorage or the debug panel, and the key handler is gated on
    `$('overlay').hidden` (`game.js:4870`).
- Starting a mode never rebuilds the world:
  - `startRace(mode)` (`game.js:7031`) places the player via `resetCar()` and hides the overlay.
  - `toMainMenu()` (`game.js:9443`) returns to the menu, and the world persists.
- Postauto "Vielen Dank!": when a bus pulls out of a stop with the player waiting behind it, the **rear LED
  display** shows a smiley and `paThanks` ("Vielen Dank!" / "Thank you!", `strings.js:1602`) for 4 s (#800,
  `rearTexture({ line, thanks })` `game.js:5276`, `repaintBusLed(g, trip, thanks)` `:5339`).
- Era switches:
  - `toggleEra()` (`game.js:10012`) switches 1952. It swaps the car to the Ente and refuses while the
    future layer is on.
  - `setFuture(on)` (`game.js:10053`) switches the future layer and turns 1952 off first.
  - Both assume a running game state (car, delivery, cable ride).
- `reducedMotion()` exists (`game.js:5677`). There is no quality or lite setting.

## Design

### Phase 1: loading, slideshow of stills

- While `#overlay` has the `loading` class, the area behind the load box shows **5–6 stills from the
  game** in sequence:
  - each still is about 4 s long;
  - each has a slow **Ken Burns** pan/zoom;
  - consecutive stills crossfade.
- The stills cover different vehicles and places:
  - a plane over the Rhine;
  - the helicopter at the Holzbrücke;
  - a train;
  - the Postauto in Sisseln;
  - the Ente in black-and-white 1952;
  - the cable car with the new Rhine crossings.
- **Weight:**
  - Small web images, about 100–200 KB each, about 1 MB in total.
  - They load before the world file so they appear within the first second or two.
  - They must not delay the world download noticeably.
- **The stills are pure DOM/CSS:**
  - CSS animation or a small timer on `<img>` / background layers inside the overlay.
  - They run while the main thread is blocked by the build.
  - CSS transform/opacity animations keep running on the compositor. The build yields one painted frame
    per stage (`loadStage`) anyway.
- The stills are **real screenshots** from the current game, captured on the GPU browser (not SwiftShader).
  They live in the repo, e.g. `assets/attract/`. When the graphics change a lot, they are re-captured.
  This is accepted maintenance.
- The load box (title, bar, step text) stays on top and readable.

### Phase 2: loaded, live scripted tour

- When `endLoading()` runs, the stills crossfade into the live 3D view. The **attract tour** starts.
- The tour is a **loop of 8 scenes**, each about 6–8 s.
- Between scenes there is a short **dip to black** (about 0.5 s). Era/layer switches, vehicle placement and
  the camera jump happen inside the black.
- Scenes, all required (the user called every one important):

| # | Scene | Must show |
|---|---|---|
| 1 | Car through Sisseln past the Smile-Kreisel | Camera follows from the side |
| 2 | **Postauto pulls out of a stop** | Camera behind the bus. The rear display must show the smiley and **"Vielen Dank!"** (en: "Thank you!") clearly, so the scene lasts at least the 4 s of the display. Trigger the display explicitly, not through the player-waiting rule. |
| 3 | **Both planes**: Super Cub and Venom | Low over the Rhine, together in one shot or two short shots in a row |
| 4 | Helicopter | Over the Holzbrücke Stein–Bad Säckingen |
| 5 | Train | On the railway line |
| 6 | Cable car (future layer on) | With the new Rhine crossings in view |
| 7 | 1952: the Ente | Through the black-and-white village |
| 8 | A different car (sports car) | On a country road |

- **Vehicles move along scripted tracks**, not AI and not a player:
  - Each scene has a vehicle track and a camera track. Both are authored as waypoints in world metres in
    the existing campath format.
  - The vehicle pose is sampled along its track, and the camera follows its own track or looks at the
    vehicle.
- **Scenes are data:** one list entry per scene with the vehicle kind, vehicle track, camera track or
  follow rule, duration, layer (`modern` / `1952` / `future`) and an optional hook (e.g. the Postauto
  thank-you). Adding a scene later means adding data, not code.
- **Tour vehicles are separate from the player:**
  - They are spawned for the tour and removed when it stops.
  - The player car stays parked out of view, or hidden, as on today's start screen.
- The tour exists **only for the Hochrhein world** for now. In other regions and generated worlds the
  menu keeps today's static frame.
- The overlay gradient (`index.html:211`) is **lightened** so the scenes are visible behind the menu while
  the buttons stay readable. The menu layout itself does not change; that is #1058.

### Start and return

- Clicking any mode button starts **that mode as today**. Before `startRace`:
  - the tour stops at once;
  - tour vehicles are removed;
  - the era and future layers are restored to what the chosen mode expects (normally both off; the
    1952 and future buttons switch them on themselves);
  - the camera is handed back.
- A short fade is enough. The smooth camera flight into the game belongs to #1058.
- **Back to the main menu** (`toMainMenu`): the tour starts again from scene 1, without stills because the
  world is loaded.
- Menu music keeps playing as today. Tour vehicles make no sound.

### Accessibility and devices

- With **`prefers-reduced-motion`**:
  - no Ken Burns movement and no camera flight;
  - the stills change as calm crossfades;
  - the live phase shows fixed camera shots per scene, switched every few seconds;
  - vehicles may still move inside a fixed shot.
- The tour **pauses** when the tab is hidden (the existing visibility handling).
- No separate lite mode. If phones stutter, that is a follow-up issue.
- No new on-screen text. The only text in the scenes is the Postauto's localized thank-you.

### Edge cases (operator's calls after the builder check)

- **Other worlds:**
  - The stills are Hochrhein pictures. They show only when the world being loaded is Hochrhein.
  - The chosen world is known at boot, before the world file is fetched.
  - Other worlds keep today's plain loading overlay, so no second set of stills is needed.
- **Other menu panels:**
  - The tour runs only while the main menu itself is the visible panel.
  - Opening a sub-panel (car select with its turntable, settings, worlds, about, gallery, multiplayer
    join) stops the tour and removes its vehicles. Closing the panel restarts the tour at scene 1.
  - The race result screen shows no tour. The tour starts again only when the player returns to the main
    menu via `toMainMenu`.
- **Layer switches:**
  - The black dip is **ready-gated**: it stays black until the layer switch and the vehicle placement are
    done, however long that takes. 0.5 s is only the minimum.
  - Scenes are ordered so each loop switches layers as rarely as possible: modern scenes, then future
    (cable car), then 1952 (Ente), then back to modern. The table above lists the scenes, not their
    playback order.
- **A scene that cannot run:**
  - A scene is skipped, with a `console.info`, when it cannot run. Examples: a vehicle glTF is not loaded
    yet, or a layer is unavailable.
  - The loop goes on with the next scene and never blocks.
  - A skipped scene is tried again in the next loop.
- **Performance:**
  - No fps budget and no self-disabling. Stutter on weak devices is accepted for now.
  - If it shows up on phones or Chromebooks, a lite mode is a follow-up issue.

## Goals

- Something from the game is moving behind the menu from the first seconds of load until a mode starts.
- All 8 scenes appear in the loop, including both planes and the readable Postauto "Vielen Dank!".
- Starting a mode behaves exactly as today, with no tour leftovers (vehicles, layers, camera).

## Non-goals

- Menu redesign, button grouping, keyboard or gamepad navigation, start→game camera transition (#1058).
- The "Zeitreise" group shifting the menu buttons (#2113).
- AI traffic that keeps driving during normal play.
- Making the world build asynchronous or faster.
- Tours for Zürich, the other regions or generated worlds.

## Anti-goals

- A video file or anything adding several MB to the download.
- Stills that noticeably delay the world load.
- A tour that leaves state behind: 1952 or future left on, a tour vehicle in the player's run, a frozen
  camera.
- A menu you can no longer read because of the scenes.

## Left to the builder

- How tour vehicles are instantiated (reuse the player vehicle meshes/glTFs or lightweight copies) and how
  their glTFs are loaded without delaying `startbtn` readiness.
- Exact tracks and camera shots per scene, authored in the game and checked on the GPU browser.
- How the era/future switches run outside a game run. A tour-safe variant of `toggleEra` / `setFuture`, or
  a guard on `R.state`, is the builder's choice, as long as the anti-goals hold.
- Image format and size of the stills (WebP/JPEG), as long as the weight budget holds.
- The exact amount of lightening of the overlay gradient.
