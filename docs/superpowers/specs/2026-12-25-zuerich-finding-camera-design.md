# Zürich patrol: finding shots look at the finding (#2661)

## Intent

The patrol reporter (#2631) sends each new finding with a canvas snapshot taken in the frame the finding was accepted.
That frame is the chase view behind the car, so a defect off the road (`pierTilt`, `roof`, `bridgeStep`, ...) is not in
frame. The snapshot must show the defect.

## What exists

- `poc/webgpu-zuerich/js/main.js`: `patrolFinding(finding, view)` queues the finding; the render loop (`setAnimationLoop`)
  runs `patrol.observe(dt)` (which may accept a finding), then `car.applyCamera(camera, dt)`, then the `heldView`
  override (`camera.position.set` / `lookAt`), then `renderPipeline.render()`, then `sendPatrolReports(patrolPending)`
  which reads the canvas of that very render.
- `finding = { kind, id, x, z, value, text }`; no height. `view` (from `viewpoints()` in zuerich-patrol.js) is a spot on a
  road near the finding with `th` facing it (heading: 0 = -z, 90 = +x, so forward = `(sin th, -cos th)`).
- `view.heightAt(x, z)` is the drawn terrain height (already used by `createFindingMark`).

## Design

1. New pure module `poc/webgpu-zuerich/js/zuerich-finding-camera.js`, exporting
   `findingCamera(finding, view, groundY)` -> `{ eye: {x,y,z}, target: {x,y,z} } | null`.
   - `null` for road-surface kinds, which keep the chase view: `road`, `terrainOverRoad`, `tunnelRoad`, `lamp`, `fall`,
     `sunk`, `sinking`, `stuck`, `waterOverRail`, `terrainOverRail`, `wallMissing`... (the set `CHASE_KINDS`, a
     const in the module; every other kind aims).
   - Target: `(finding.x, groundY + lift, finding.z)`; `lift` per kind (table `AIM_LIFT`): `roof` 8, `floating` 6,
     `houseInWater`/`houseInTube` 3, `pierTilt` 4, `bridgeStep` 1.5, `landmarkFloat` 10, default 2. A finite `finding.y`
     wins over `groundY + lift` where a check provides one.
   - Eye: back from the target along `view.th`, `distance` per kind (`AIM_DISTANCE`: roof 24, floating 20, pierTilt 18,
     landmark* 30, default 14), height `target.y + 0.3 * distance`, never below `groundY + 2`.
2. `main.js`: `patrolFinding(finding, view)` computes `findingCamera(...)` (ground from `view.heightAt`) and stores it with
   the queued entry. In the loop, right after the `heldView` block, a one-frame `findingShot` (from the first queued entry
   that has one) overrides camera position and `lookAt` for that frame only; it is cleared after `renderPipeline.render()`
   and the snapshot, so the next frame is the chase camera again (`car.applyCamera` recomputes it every frame; nothing to
   restore). Several findings in one frame: the first one with a camera wins; the rest keep sharing that snapshot as today.
3. `snapshot()` stays lazy and per frame; no new network or reporter change. `patrol_shots.py` already beams with
   `patrol.show` for its own shots and is untouched.
4. CHANGELOG `[Unreleased]` entry; the PoC's README patrol section gets one line.

## Assumptions

- **A1** [high] Aim height is terrain plus a per-kind lift because findings carry no height. Rejected: adding `y` to every
  check (many checks, out of scope). `zuerich-patrol-checks.js:398` (pierTilt) and `:368` (bridgeStep) return no `y`.
- **A2** [high] The camera override lasts exactly one rendered frame. Rejected: reusing `heldView` (debug-only, needs an
  explicit release, `main.js:1118`).
- **A3** [med] Eye sits behind the target along the viewpoint heading, so the road side is the view side. Rejected:
  orbiting to avoid occluders (cost, no occlusion data). A wall may still hide a finding sometimes.
- **A4** [med] Lift and distance numbers are first guesses; they live in two tables so tuning is a one-line change.
- **A5** [high] Road-surface kinds keep the chase view, as the issue allows.

## Consequences

- The car may be out of frame in finding shots; that is intended.
- The frame after a finding is a normal chase frame; no visible camera jump in the game (one frame).

## Not in scope

`patrol_shots.py` shots, the Hochrhein game, the reporter's payload, tuning against real shots on the GPU browser.

## Left to the builder

Exact table values; whether `heightAt` needs the car's `y` fallback when it returns NaN (then use `null` = chase view).
