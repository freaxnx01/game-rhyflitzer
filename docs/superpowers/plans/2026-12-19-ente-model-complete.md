# Ente model complete Implementation Plan (#2130)

Spec: `docs/superpowers/specs/2026-12-19-ente-model-complete-design.md`. Game-side `side = DoubleSide` through an opt-in flag; no duck.glb regeneration unless the chevron needs it. TDD with `node --test`, one Playwright run on the GPU browser. No new dependency. Foreground only, never `run_in_background`.

### Task 1: Pure rule (tests first)
**Files:** `tests/gltfvehicle.test.mjs`, `gltfvehicle.js`
- Test first: `doubleSidedMaterials(def, mats)` where `mats = [{ name, glass }]`:
  - no `def.gltf.doubleSided` -> `[]`
  - `doubleSided: true` -> names of all mats except `glass: true` ones
  - an empty list with the flag set throws `/no materials/` (fail fast)
- Implement and export it in `gltfvehicle.js` next to `floorPlan`, with a comment saying why it is opt-in (#723: blanket double-sided hid the bus's yellow).
- verify: `node --test tests/gltfvehicle.test.mjs` fails, then passes.

### Task 2: The Ente opts in, and the file stays honest
**Files:** `tests/duck.test.mjs`, `duck.js`
- Test first (reads the GLB JSON chunk, no deps): 
  ```js
  import { readFileSync } from 'node:fs';
  const json = (p) => { const b = readFileSync(p); return JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString()); };
  test('DUCK_Materials_AreDoubleSidedByFileOrByFlag', () => {
    const open = json('assets/duck.glb').materials.filter((m) => !m.doubleSided).map((m) => m.name);
    assert.ok(open.length === 0 || DUCK.gltf.doubleSided === true, open.join());
  });
  test('DUCK_Glass_StaysBlendedAndOutOfTheFlag', () => {
    const m = json('assets/duck.glb').materials.find((x) => x.name === 'Glass');
    assert.equal(m.alphaMode, 'BLEND');
  });
  ```
  The first fails now (12 open materials).
- `duck.js` line 11: `gltf: { id: 'duck', url: './assets/duck.glb', fallback: 'compact', doubleSided: true }`. The existing `DUCK_Entry_HasTheShapeCheckVehicleExpects` does `deepEqual` on `DUCK.gltf`: extend its expected object with `doubleSided: true` in the same commit.
- verify: `node --test tests/duck.test.mjs` green.

### Task 3: Apply it at load
**Files:** `game.js`
- In `prepareGltfScene` (~line 3721) after the `floorPlan` line: `for (const m of mats) if (doubleSidedMaterials(def, [...mats].map(x => ({ name: x.name, glass: !!x.userData.glass }))).includes(m.name)) m.side = THREE.DoubleSide;` (compute the name list once, outside the loop). Add `doubleSidedMaterials` to the `./gltfvehicle.js` import at line 197.
- `window.__mm.gltfVehicle` (~6539): add `doubleSided: (e?.mats?.all ?? []).filter(m => m.side === THREE.DoubleSide).length`.
- Check the three.js side effect: the bus floor copy only runs when `def.gltf.floor` is set; the duck has none.
- verify: `node --check game.js` is not applicable to modules, so run `node --test tests/*.test.mjs` (pure tests only, fast).

### Task 4: Keep prepare-duck.mjs in step (no rebuild)
**Files:** `tools/prepare-duck.mjs`, `assets/duck.LICENSE.md`
- In `ROLES` add `doubleSided: true` to Body, Canvas, Steel, Chrome, Trim, Black, Interior, Seat, Rubber, Amber, LampHead, LampTail (Glass already has it). Add one comment line: "the SketchUp panels are single faces, many facing inward: single-sided they vanish (#2130)".
- `duck.LICENSE.md` Modifications: change the materials bullet to end "... all double-sided, as in the original, because its panels are single faces." Do not touch the binary.
- The next rebuild then matches the game flag; the flag stays harmless.

### Task 5: Visual verification on the GPU browser
**Files:** none (screenshots into `mktemp -d`)
- `export PW_CDP_ENDPOINT=...` (from the `gpu-resources` skill). Run in the foreground, with `timeout=180000`.
- One Playwright script: open the game with `?vehicle=duck`, `await window.__mm.loadVehicle('duck')`, use the existing camera hooks (`near`, `drone`, `bumper`; grep `__mm.camera`/`setCamView`) to take: front close-up (grille), left side, rear, three-quarter, and the cockpit view. Screenshot at 1920x1080 DPR 2, full-size PNG, and look at them.
- Check: doors and side panels there; seats not visible through the body; no flicker.
- Decision point A: panels still missing -> meshopt simplification dropped them; stop and tell the operator (needs `npm i` of the four packages in a scratch dir, rebuild with a lower `ratio` for `body`/larger `TARGET_TRIS`, 40k budget).
- Decision point B: a chevron remains on the grille -> list the nodes at the grille in the source (`*12_*` names, bounds) and drop them by name or box in `prepare-duck.mjs` (like `MIRROR_BOX`), then rebuild: `node prepare-duck.mjs assets/src/citroen_2cv.glb assets/duck.glb` from a scratch dir after `npm i --prefix <scratch>/duckprep @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer` (none of these are installed in the repo or the pipeline image; ask first). Add a `duck.LICENSE.md` line naming the removed part.
- Run `tests/test_duck_model.py` (one file, GPU browser) to confirm size 3.83 x 1.60 x 1.48 m and 4 wheels still hold.

### Task 6: Re-take the attract still
**Files:** `assets/attract/ente-1952.webp`
- `python3 scripts/attract_stills.py` with `PW_CDP_ENDPOINT` set (it re-takes all six; keep only `ente-1952.webp` with `git checkout` of the other five if they differ visibly, or keep all if the diff is only noise). View the new still: the car must be whole.

### Task 7: CHANGELOG and commit
**Files:** `CHANGELOG.md`
- Timestamp: `TZ=Europe/Zurich date '+%F %H:%M'`. Under `## [Unreleased]` / `### Fixed` (create the heading if missing, below `### Added`), newest first, German plus indented `- en:` line:
  ```
  - `<timestamp>` Die **Ente** hat wieder ihre **Türen** und **Seitenteile**, die Sitze scheinen nicht mehr durch die Karosserie.
    - en: The **Tin Snail** has its **doors** and **side panels** back; the seats no longer show through the body.
  ```
  Add a second entry only if the chevron was removed (**Doppelwinkel** / **double chevron**).
- Branch `fix/2130-ente-model`, Conventional Commit `fix(duck): doors and side panels show, double-sided materials (#2130)`, PR to main (no direct push). PR body: the four screenshots, and "Closes #2130" only if the chevron check passed.
