# Snow on some winter days (#1318): design

## Intent

Since #1302 December to February look winter (bare trees, dull yellow-brown ground) but never snowy. The lowland
Fricktal keeps snow only a few days a year, so this adds an independent **`snow`** flag, true on a **minority of winter
days**: a light dusting on meadows, fields, roofs and trees; roads, water and gravel stay clear. Decided **once at world
build** like `SEASON` (`index.html:1316`); the frame loop never knows about it.

## Goals

- `snow.js` (new, pure, node-tested): `snowDay(date)` picks about 15 % of days by a hash of the local calendar day;
  `snowFor(date, season, opts)` combines it with the season and the test switch.
- Ground, parcels, roofs and tree crowns lerp towards snow white `#e9edf2`; the road, water, gravel, rail and
  wall roles are not touched.
- `?snow=1` forces snow on, `?snow=0` forces it off, in any season.
- With snow off every colour, geometry and RNG draw is **bit-identical** to today.

## Non-goals

- Falling snowflakes (particles, per-frame work): a later issue, only if wanted.
- White caps on spruce cone tiers / bare crown tips (needs `treegeo.js` geometry): later; crowns get a lighter tint now.
- Snow on billboard trees of the `original` style (tint can only darken the texture), flat gravel roofs, bridges, walls.
- Snow cover on consecutive days, accumulation, melting, a snow sky or fog profile.

## Anti-goals

- Per-frame work, a shader uniform, runtime re-tinting.
- Any `rr()`/`rnd()` call in snow code (#439: the seeded hand layout would shift). Snow only maps colours; it never
  changes which index a random pick returns.
- A fourth season: `seasonFor` and `SEASON` stay as they are.

## Design

### `snow.js`

- `SNOW_SHARE = 0.15`, `SNOW_WHITE = '#e9edf2'`, `K = { ground: 0.65, roof: 0.75 }`.
- `snowDay(date)`: integer hash of `year*400 + month*31 + day` (local time) to a float in [0, 1), `< SNOW_SHARE`.
  Pure and stable: the same calendar day is the same on every load and device.
- `snowFor(date, season, { seasonForced = false, snow = null } = {})`: `snow === '1'` true, `'0'` false;
  otherwise false when `seasonForced` (an explicit `?season=` is a test/screenshot page and must stay reproducible);
  otherwise `season === 'winter' && snowDay(date)`.
- `snowMix(hex, k)`: lerp in sRGB towards `SNOW_WHITE`, returns hex.
- `snowGround(colours, on)`: `on ? { lo, mid, hi, floor each snowMix(.., K.ground) } : colours` (same object when off).
- `snowTreeHSL([h, s, l], on)`: on: `[h, s * 0.4, l + (0.88 - l) * 0.45]`; off: the same array.

### index.html wiring (all beside the winter code, build time only)

- `SNOW` right after `SEASON` (`:1316`, before `const TEX`, TDZ rule): `snowFor(new Date(), SEASON, { seasonForced: q.has('season'), snow: q.get('snow') })`.
- Terrain: `GC = snowGround(groundColours(SEASON), SNOW)` (`:3101`).
- Parcels: the `fieldColour(...)` result goes through `snowy()` (`:2285`); scatter fields (`:3173`) and traffic islands
  (`:2398`, `:3506`) likewise. `snowy = h => SNOW ? snowMix(h, K.ground) : h`.
- `smooth` style flat grass (`:4478`): `snowy(...)`.
- Roofs: `ROOFS` (`:2386`, used by `house()` and the OSM buildings) mapped with `K.roof` when `SNOW`; same length and
  order, so `Math.floor(rr(0, ROOFS.length))` draws the same index.
- Tree crowns: `c.setHSL(...snowTreeHSL(treeColour(...), SNOW))` (`:3966`).
- Hook: `window.__mm.snow = SNOW` and `window.__mm.snowLook = () => ({ snow: SNOW, roof: ROOFS[0], ground: snowGround(groundColours(SEASON), SNOW).lo })`.

## Acceptance Criteria

- [ ] `snowDay` is deterministic and flags between 8 % and 25 % of the days of ten consecutive winters.
- [ ] `snowFor`: `snow:'1'` is true in every season; `snow:'0'` is false even on a snow day; with `seasonForced` and no
      `snow` it is false; without `seasonForced` it is false outside winter and equals `snowDay` in winter.
- [ ] `snowMix(h, 0)` returns `h`, `snowMix(h, 1)` returns `#e9edf2`; `snowGround(c, false) === c`;
      `snowGround(c, true)` is lighter than `c` in all four entries.
- [ ] `snowTreeHSL` off returns the same array; on keeps hue, lowers saturation, raises lightness, stays <= 1.
- [ ] `?snow=1` page: `__mm.snow === true`, `snowLook().ground` differs from the `?snow=0` page, and
      `snowLook().roof` is lighter than the `?snow=0` roof.
- [ ] `?snow=0` and `?season=green` (hub screenshot) pages: `__mm.snow === false`, ground and roof colours identical to today.
- [ ] No `rr(`/`rnd(` in `snow.js` or in the lines added to index.html; roads, water, gravel keep their colours.
- [ ] `window.__mm.season` and `winterLook()` unchanged; the existing #1302 tests still pass.

## Assumptions

- **A1** [med] About 15 % of winter days are snow days (`SNOW_SHARE = 0.15`, roughly 13 of 90). Rejected: 5 % (a tester
  may never see it), 30 % (not "lowland rare"). Single constant, easy to tune. evidence: trees.js:34 (winter = Dec to Feb)
- **A2** [high] Auto snow only when the season is winter; `?snow=1` forces it in any season, `?snow=0` off. Rejected:
  `?snow=1` only effective in winter (awkward for tests and screenshots outside the date window). evidence: index.html:1316
- **A3** [high] An explicit `?season=` disables the hash (only `?snow=1` turns snow on), so the existing `?season=winter`
  tests and the hub screenshot (`?season=green`) never flake on a lucky date. Rejected: hash even when season is forced.
  evidence: tests/test_trees.py:97, :103
- **A4** [high] Falling snowflakes are a later issue: they need per-frame particles, contradicting "no per-frame work".
  Rejected: a cheap sprite layer now. evidence: docs/superpowers/specs/2026-12-02-winter-look-design.md (Anti-goals)
- **A5** [med] 1952 era mode inherits snow for free: `ERA` reads no season, its strips use `fieldColour` and its houses
  use `house()`/`ROOFS`. Rejected: a separate era switch. evidence: index.html:2210, :2285, :2387
- **A6** [med] Tree "dusting" is a lighter, desaturated crown colour via `snowTreeHSL`, not white caps: caps need geometry
  in `treegeo.js` and bare-crown tips; that is a follow-up. Rejected: cap geometry now (bigger, riskier, budget tests).
  evidence: index.html:3966
- **A7** [med] Billboard trees (`original` style) stay unchanged: the vertex tint multiplies the texture and cannot whiten
  it. Rejected: a snow texture atlas (new canvas work, RNG hazard). evidence: index.html:3973
- **A8** [med] Roofs: only the shared `ROOFS` list is lightened (houses and OSM buildings); special roofs (Plattform,
  Bodenacker, halls, gravel flat roofs) stay. Rejected: patching every `roofC` caller. evidence: index.html:2386, :2487
- **A9** [high] The hub screenshot needs no change; it already passes `?season=green`, which blocks auto snow (A3).
  evidence: tests/test_trees.py:103

## Consequences

- New file `snow.js` and `tests/snow.test.mjs`; about ten small edits in index.html, all gated on `SNOW`.
- Colour only: no extra draw calls, textures or per-frame cost; the seeded RNG sequence is unchanged.
- Snow looks the same in both styles for ground and roofs; billboard trees and spruce caps wait for follow-ups.
- Follow-ups to file: falling flakes, spruce/crown-tip caps, snow on special roofs.
- The CHANGELOG gets one hand-written entry under `[Unreleased]`.
