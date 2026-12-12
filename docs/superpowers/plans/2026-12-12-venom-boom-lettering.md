# Venom tail-boom lettering Implementation Plan (#1942)

**Goal:** the "J-1648" registration decal sits on the outer surface of each tail boom instead of hanging at z = ±0.205.

**Spec:** `docs/superpowers/specs/2026-12-12-venom-boom-lettering-design.md`. Cause: `venommesh.js:221` omits `B.z` (1.5) from the decal's z.

**Rules:** TDD, failing test first, never edit a test to go green. Run `node --test tests/venom.test.mjs` after each task. Playwright only the Venom test, one file, in the foreground, on the GPU browser (`PW_CDP_ENDPOINT`) if the test file supports it, else as the file already does.

### Task 1: Pure boom-surface helpers in venom.js

**Files:** `venom.js`, `tests/venom.test.mjs`

- [ ] Write the failing tests first in `tests/venom.test.mjs` (import `boomRadius`, `boomSurfacePoint` from `../venom.js`):

```js
test('boomRadius_FrontAndTail_TaperFromR0ToR1', () => {
  assert.ok(Math.abs(boomRadius(VENOM.boom.x0) - VENOM.boom.r0) < 1e-9);
  assert.ok(Math.abs(boomRadius(VENOM.boom.x1) - VENOM.boom.r1) < 1e-9);
  assert.ok(Math.abs(boomRadius(-2.9) - 0.195) < 1e-9);
});
test('boomSurfacePoint_OutwardOfTheBoomAxis_ProudOfTheSurface', () => {
  const B = VENOM.boom;
  for (const side of [1, -1]) for (const a of [-0.7, 0, 0.7]) {
    const [x, y, z] = boomSurfacePoint(B.reg.x, a, side);
    const d = Math.hypot(y - B.y, z - side * B.z);
    assert.ok(Math.abs(d - (boomRadius(x) + 0.01)) < 1e-9, 'on the surface, 0.01 proud');
    assert.ok(side * z > B.z, 'outward of the boom axis');
  }
  assert.deepEqual(boomSurfacePoint(B.reg.x, 0, 1).map(v => Math.round(v * 1000) / 1000), [-2.9, 2.65, 1.705]);
});
```

- [ ] Run, see them fail (exports missing).
- [ ] In `venom.js` add and export `boomRadius(x, cfg = VENOM)` (move the body from `venommesh.js:50-53`, unchanged) and:

```js
// the point on the boom's outer surface at x, `a` rad above the outward horizontal, PROUD off it; side is +1 or -1
export function boomSurfacePoint(x, a, side, cfg = VENOM, proud = 0.01) {
  const R = boomRadius(x, cfg) + proud;
  return [x, cfg.boom.y + R * Math.sin(a), side * (cfg.boom.z + R * Math.cos(a))];
}
```

- [ ] Tests pass. Commit `fix(landmarks): boom surface helpers for the Venom lettering (#1942)`.

### Task 2: Registration decal as a shell on the boom

**Files:** `venommesh.js`

- [ ] Delete the local `boomRadius` in `venommesh.js` and import it from `./venom.js` together with `boomSurfacePoint` (the airframe code at lines 101 uses it unchanged).
- [ ] Add `boomShell(cfg, side)` modelled on `sharkShell`: NX = 8 steps over `x = reg.x - reg.w/2 .. reg.x + reg.w/2`, NA = 4 steps of `a` from `-(reg.h/2)/R` to `+(reg.h/2)/R` with `R = boomRadius(reg.x) + PROUD`; positions from `boomSurfacePoint(x, a, side, cfg, PROUD)`; uv from `tileUV('reg')`: u = `u0 + (u1-u0) * t` for `side > 0`, `u1 - (u1-u0) * t` for `side < 0` (t = i / NX, text reads left to right from outside), v from `v1` (top, a max) down to `v0`; index and `computeVertexNormals()` as in `sharkShell`.
- [ ] In `decals()` replace the `parts.push(place(quad('reg', ...)))` line (221) by `parts.push(boomShell(cfg, side));`. Keep every other decal untouched (the `48` quad stays as is).
- [ ] `node --test tests/venom.test.mjs` still green. Commit `fix(landmarks): the Venom's J-1648 sits on the tail booms (#1942)`.

### Task 3: One targeted browser test

**Files:** `tests/test_venom.py`

- [ ] Add one test next to the existing one, same `open_page`, `@needs_world`. It builds the jet in the page and measures the registration vertices (x between -3.6 and -2.2, y 2.4 .. 2.95, |z| > 1):

```python
@needs_world
def test_venom_lettering_sits_on_the_tail_booms(server):
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        d = page.evaluate("""async () => {
          const m = await import('/venommesh.js'), v = await import('/venom.js');
          const pos = m.buildVenom(v.VENOM).children[1].geometry.attributes.position, B = v.VENOM.boom, out = [];
          for (let i = 0; i < pos.count; i++) { const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
            if (x > -3.6 && x < -2.2 && y > 2.4 && y < 2.95 && Math.abs(z) > 1) out.push(Math.hypot(y - B.y, Math.abs(z) - B.z) - v.boomRadius(x)); }
          return out; }""")
        b.close()
    assert len(d) >= 90, len(d)   # two shells of 9 x 5 vertices, non-indexed
    assert all(0.005 <= e <= 0.02 for e in d), (min(d), max(d))
    assert not errors, errors
```

(2 shells x 8 x 4 x 2 tris x 3 = 384 non-indexed vertices; the `>= 90` guard only proves the filter found them.)

- [ ] Run only this test: `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 python3 -m pytest tests/test_venom.py -k lettering -x` in the foreground. It must fail on `main` (distance about 1.1) and pass now. Commit.

### Task 4: Changelog

**Files:** `CHANGELOG.md`

- [ ] Under `## [Unreleased]` add (create `### Fixed` if absent), time from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `<time>` Beim **Venom** in Schupfart steht die **Beschriftung J-1648** jetzt auf den **Leitwerksträgern**, statt dahinter in der Luft zu schweben.
  - en: On the **Venom** at Schupfart the **J-1648 lettering** now sits on the **tail booms** instead of floating in the air behind them.
```

- [ ] Commit `docs(changelog): Venom lettering on the booms (#1942)`.

### Task 5: Full check

**Files:** none (verification only)

- [ ] `node --test tests/venom.test.mjs`; the new Playwright test once. No full suite (about 2 h). Open the PR (`fix(landmarks): Venom tail-boom lettering sits on the booms`, body `Closes #1942`).
