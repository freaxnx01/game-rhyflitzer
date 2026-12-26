# Zürich finding camera (#2661) Implementation Plan

**Goal:** patrol finding snapshots are taken from a camera aimed at the finding, for one frame.

**Architecture:** a pure module computes eye/target per finding kind; `main.js` applies it for the one frame whose canvas
is the snapshot.

**Spec:** `docs/superpowers/specs/2026-12-25-zuerich-finding-camera-design.md`

## Global Constraints

- Scope: `poc/webgpu-zuerich` only. No new package. No browser run; tests are `node --test`.
- Headings: 0 = -z (north), 90 = +x; forward = `(sin th, -cos th)`.
- Keep the `CHANGELOG.md` entry in the PoC's style (timestamped, bold keywords).

### Task 1: Pure camera module (TDD)

**Files:** `poc/webgpu-zuerich/js/zuerich-finding-camera.js`, `tests/poc-zuerich-finding-camera.test.mjs`

- [ ] Write the failing tests first: `findingCamera_roofFinding_aimsAboveGround`, `findingCamera_pierTilt_eyeBehindTargetAlongHeading`
  (eye = target minus `(sin th, -cos th) * distance`), `findingCamera_roadKind_returnsNull`,
  `findingCamera_finiteFindingY_overridesLift`, `findingCamera_lowGround_eyeNeverBelowGroundPlusTwo`,
  `findingCamera_nonFiniteGround_returnsNull`, `findingCamera_unknownKind_usesDefaults`.
- [ ] Implement `findingCamera(finding, view, groundY)` and the exported `CHASE_KINDS`, `AIM_LIFT`, `AIM_DISTANCE` as in the spec.
- [ ] Run `node --test tests/poc-zuerich-finding-camera.test.mjs`.

### Task 2: Wire the one-frame camera into the render loop

**Files:** `poc/webgpu-zuerich/js/main.js`

- [ ] Import `findingCamera`. In `patrolFinding`, push `{ finding, view, shot: findingCamera(finding, view, <view.heightAt(finding.x, finding.z)>) }`.
- [ ] In the loop after the `heldView` block: if a queued entry has `shot`, set `camera.position` and `camera.lookAt` from it. After `renderPipeline.render()` nothing to restore (the next frame recomputes the chase camera); only do this when `patrolPending` is non-empty so a normal frame is untouched.
- [ ] `sendPatrolReports` keeps its signature (it destructures `{ finding, view }`; the extra field is ignored).
- [ ] Run `node --test tests/poc-zuerich-anomaly.test.mjs tests/poc-zuerich-patrol-checks.test.mjs tests/poc-zuerich-finding-camera.test.mjs`.

### Task 3: Changelog and README

**Files:** `poc/webgpu-zuerich/CHANGELOG.md`, `poc/webgpu-zuerich/README.md`

- [ ] `[Unreleased]` entry, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`: the patrol's finding screenshots now look at the **finding** (pier, roof, bridge edge) instead of the chase view.
- [ ] One line in the README patrol section: finding snapshots aim at the finding; road-surface kinds keep the chase view.
