# Remote siren (#1279) Implementation Plan

**Goal:** the other players see (blue lights) and hear (siren with distance falloff) a player's siren.
**Spec:** `docs/superpowers/specs/2026-12-01-remote-siren-design.md`
**Files:** `netsync.js`, `netcodec.js`, `sound.js`, `index.html`, `tests/netcodec.test.mjs`, `tests/netsync.test.mjs`, `tests/test_multiplayer_cruise.py`, `CHANGELOG.md`.
Run `node --test tests/netcodec.test.mjs tests/netsync.test.mjs tests/siren.test.mjs` and the one new Playwright test, in the foreground, under `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0`. Never `run_in_background`. Do not run the full suite.
**Overlap:** #1278 (pontoon move) edits `netsync.js`, `strings.js` and `index.html` in parallel. Rebase on `origin/main` first; touch only the lines named here.
**Re-grep before naming anything new in `index.html`:** `grep -n "function <name>\|const <name>" index.html`. On 2026-12-01 `stepRemoteSiren`, `netSirenOff`, `netStepAt` and `sirenVoice` were all free; confirm again.

### Task 1: the wire bit (netsync.js, netcodec.js)

Write the failing tests first. In `tests/netcodec.test.mjs`:
- line ~105: delete the assertion that `parsePose` refuses `0b10000000` (bit 7 is now valid);
- line ~111: the `flags: 0xff` case now expects `0xff` back, not `0x7f`;
- line ~27: `h.replace(/^R5/, 'R6')` becomes `h.replace(/^R6/, 'R7')` (the current version moves to 6);
- add (import `FLAG` from `../netsync.js` if absent):

```js
test('pose_SirenBit_RoundTrips', () => {
  const p = parsePose(encodePose({ ...POSE, flags: 1 | FLAG.siren }));
  assert.equal(p.flags, 129);
});
```

In `tests/netsync.test.mjs` add `test('FLAG_Siren_IsBit7', () => assert.equal(FLAG.siren, 128));`.

Then implement:
- `netsync.js:18-19`: comment "bit 7 is the siren (#1279)", `FLAG = { ..., horn: 64, siren: 128 }`.
- `netcodec.js:51`: `v.setUint8(32, p.flags & 0xff);` and fix its comment.
- `netcodec.js:85`: delete `if (flags & 0x80) return null;`; update the comment at line 67 and the `parsePose` header ("or a set reserved flag bit").
- `netcodec.js:7`: `CODE_VERSION = 6`; append "; #1279: bit 7 became the siren bit" to its comment.

Run the three node test files. Commit `feat(multiplayer): pose flag bit 7 carries the siren (#1279)`.

### Task 2: a volume handle on the siren voice (sound.js)

In `startSiren` (`sound.js:162`) add to `voice`:

```js
level(g) { env.gain.setTargetAtTime(siren.gain * Math.max(0, Math.min(1, g)), ac.currentTime, 0.05); },
```

(`env` is in scope.) Run `grep -n startSiren tests/*.mjs`; if a test fakes an AudioContext for it, add `setTargetAtTime` to that fake where missing. Commit `feat(sound): a siren voice can be turned down by distance (#1279)`.

### Task 3: send the bit, light and sound the remote car (index.html)

1. `poseFlags()` (`~7891`): add `| (SIREN_S.on ? FLAG.siren : 0)` after the horn term.
2. `SFX` (`~5198`, next to `siren(on)`): add
   `sirenVoice() { if (muted || holds.size) return null; const a = ctx(); return startSiren(a, a.master, SIREN); },`
3. `cloneStageVehicle` (`~8272`): declare `const beacon = [];` beside `lamps`; in the material-clone traverse (line ~8293, where `headMats` / `tailMats` are collected) add `if (Number.isInteger(m.userData.beacon)) beacon[m.userData.beacon] = c;` for each cloned material `c`; return it: `return { mesh, paint: bodyPaint, lamps, blink, flames: flameGroup, wheels, beacon };`. Other callers ignore it.
4. `buildNetCar` (`~7990`): `entry.beacon = built.beacon.filter(Boolean); for (const m of entry.beacon) m.emissiveIntensity = beaconGlow(0); entry.sirenT = 0; entry.siren = null;`
5. `NETHEARD` (`~8030`) gets `siren: 0`. After `netHearHorn` add:

```js
function stepRemoteSiren(entry, id, on, dt) {   // #1279: the other player's siren: lights always, sound by distance
  if (!on) { netSirenOff(entry); return; }
  entry.sirenT += dt;
  const levels = beaconLevels(entry.sirenT);
  entry.beacon.forEach((m, i) => { m.emissiveIntensity = beaconGlow(levels[i]); });
  const g = netGainTo(id);
  if (g < 0.02) { if (entry.siren) entry.siren.level(0); return; }
  if (!entry.siren) entry.siren = SFX.sirenVoice();
  if (!entry.siren) return;
  entry.siren.to(sirenNote(entry.sirenT), 0); entry.siren.level(g);
  NETHEARD.siren++; NETHEARD.last = { kind: 'siren', id, g };
}
function netSirenOff(entry) {
  entry.sirenT = 0;
  for (const m of entry.beacon || []) m.emissiveIntensity = beaconGlow(0);
  if (entry.siren) { entry.siren.stop(); entry.siren = null; }
}
```

6. `stepNetCars` (`~8040`): add `let netStepAt = 0;` beside `NETHEARD`; at the top of the function `const nowMs = performance.now(), dt = Math.min((nowMs - (netStepAt || nowMs)) / 1000, 0.25); netStepAt = nowMs;`. After the horn lines (`~8086`): `stepRemoteSiren(entry, id, !!(pose.flags & FLAG.siren) && entry.mesh.visible, dt);`. In the `entry.leaving` branch call `netSirenOff(entry);` before `continue` paths, and `if (!pose) { netSirenOff(entry); continue; }`.
7. `removeNetMesh` (`~7950`): call `netSirenOff(entry)` first, so a dropped car never leaves a voice running.
8. `__mm.netCars` (`~8226`): add the fields `siren: !!e.siren, beacons: e.beacon ? e.beacon.map(m => m.emissiveIntensity) : null`. `__mm.netHeard` already spreads `NETHEARD`.

Commit `feat(multiplayer): remote siren lights and sound (#1279)`.

### Task 4: one targeted Playwright test and the changelog

In `tests/test_multiplayer_cruise.py`, after `test_remote_horn_and_knock_are_heard_within_range`, add a test with the same `pair` fixture, `connect`, `ready_both`, start sequence and waits as that test, both players on the fire engine (see how `tests/test_multiplayer_lobby.py` picks a car; `grep -n "pick" tests/test_multiplayer_lobby.py`). Then:

```python
    host.keyboard.press("Digit2")
    guest.wait_for_function(
        "() => { const c = window.__mm.netCars().find(c => c.id === 0); return c && c.siren && c.beacons.some(v => v > 1); }",
        polling=250, timeout=T)
    assert guest.evaluate("() => window.__mm.netHeard().siren") >= 1
    host.keyboard.press("Digit2")
    guest.wait_for_function(
        "() => { const c = window.__mm.netCars().find(c => c.id === 0); return c && !c.siren && c.beacons.every(v => v < 1); }",
        polling=250, timeout=T)
    assert net(host)["bad"] == 0 and net(guest)["bad"] == 0
```

(Pages draw about one frame a second, so poll; the siren is a level and survives skipped frames. Lit = `beaconGlow` 3, dark = 0.1.) Run only this test, in the foreground.

`CHANGELOG.md`, under `[Unreleased]`, newest first, stamp from `TZ=Europe/Zurich date '+%F %H:%M'`:
`- \`<stamp>\` The fire engine's **siren** now shows and sounds for the other players: **blue lights** flash on its car and the siren is heard, quieter with distance.`

Commit `docs(changelog): remote siren (#1279)`. Open a PR; no version bump.
