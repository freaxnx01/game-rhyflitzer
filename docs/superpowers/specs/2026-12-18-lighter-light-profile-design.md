# A lighter light profile (#2203, epic #2200 lever 4)

**Goal:** the light graphics profile (#2160, `gfxprofile.js`) gets a shorter view, fewer trees and props, and no shadow map, so weak devices (Galaxy Tab A8, school iPads) draw and hold less. The full profile, the world fingerprint and the #1721 side-street buildings stay as they are.

## Data probe (2026-12-18, GPU browser, `?gfx=light`, main `bfca022e`)

| what | count / time |
|---|---|
| forest trees built (`counts.forest`) | edge 71,299 + fill 78,026 = **139,914**, all with a trunk collider (`solid`), 283 tiles |
| scattered single trees (`window.__TREES`) | 393 |
| props (`counts.props`) | lamp 1,952, hydrant 357, bench 333, bin 192, robidog 83, bike_rack 69, glass_container 15, clothes_container 5 = **3,006** |
| stage time, light, hook only (no GC forcing) | props 1.1 s, trees 2.0 s of 31.8 s to driveable (6 % + 3.5 %) |
| light peak, from the #2163 measurement | 0.80-0.88 GB; settled 384 MB; the `trees`-stage entry value (571-608 MB) is garbage from earlier stages, not the trees |

Shape of the code today: `forestTrees()` (`world.js:1279`) already takes a budget and a seeded `rng(13)`; each candidate then goes through `free()` (`game.js:1345`, a road/river/solid check) before it becomes a `FOREST_TREES` entry and a collider (`game.js:3183-3186`). Scatter trees come from a 9000-try loop (`game.js:3174`) and a collider loop (`game.js:3177`). Props are built per kind in `propMeshes` (`game.js:2406`); a remote knock names a prop by `(kind, list index)` (`knock.js:310`, `:384`, `:459`).

## Design

1. **Profile fields** (light / full): `shadows` false / true, `view` 0.6 / 1, `treeCull` 1000 / Infinity (m), `treeKeep` 0.5 / 1, `propKeep` 0.5 / 1. `shadowMap` and the other fields stay.
2. **Thinning is a pure position hash** (`thin.js`): `keepAt(x, z, keep, salt)` hashes the position (rounded to 1/16 m) to [0, 1) and keeps the item if it is below `keep`. It consumes no random numbers, so the shared `rnd` stream is untouched, the result does not depend on iteration order, and every light load and every light peer gets the same set. With `keep >= 1` the function returns the list unchanged, so the full profile executes exactly the old path.
3. **Trees:** the forest edge and fill lists from `forestTrees()` are thinned **before** the `free()` filter (so half as many `free()` calls and half as many colliders, instances and tile entries); the 393 scatter trees are thinned after the placement loop and before their colliders.
4. **Props:** the world props (not the crash-yard props, not the 1952 `modern` ones for knock purposes) are thinned in `propMeshes` before grouping. Each kept prop carries `n`, its index in the **unthinned** per-kind list. `knock.js` sends and looks up `n` on the wire and keeps the list index for the instance matrix. A full peer sends the same number it always did.
5. **Shadows:** `renderer.shadowMap.enabled` and `sun.castShadow` follow `style.shadows && GFX.shadows` at the two places that switch them (`applyStyle`, `setCave`). The car's own decal shadow (`drawShadow`) and the ambient-occlusion strip are separate and stay.
6. **View:** the two style fog factories (`game.js:4131`, `:4137`) scale by `GFX.view`: linear 320..1400 becomes 192..840, exp2 density 0.00095 becomes 0.00158. Forest tiles farther than `treeCull` (1000 m) are hidden by the existing per-frame tile loop (tier `gone`, with hysteresis), in every style. `camera.far` stays 4200: the star dome (r 1500), the clouds (up to 2400 m) and the sun sprite are `fog: false` and sit inside it.

## Collisions, single-player and multiplayer (the open point, decided)

- **Roads are unaffected.** Trees only exist where `free()` says so: at least `rad + 1.5` m from a road and 14 m from the river (`game.js:1345`). Thinning removes trees and their colliders together; no invisible solid and no collider-less tree remains. No drivable path gets blocked or opened.
- **Roadside props (lamp, hydrant) are solid** (`PROP_SOLID`, `game.js:2322`) and half of them go on light. That removes obstacles on the kerb, never on the carriageway. Nothing in the game counts props: knock count only feeds the nitro tank bonus (`game.js:2437`).
- **Multiplayer:** trees and colliders are not synced (each client simulates its own car); the profiles already differ in terrain height (`fitN` 2 / 4, `fieldRefine`). What **is** synced by index is a knocked prop, and index-by-list-position would break as soon as one peer thins. Hence the `n` field: knocks stay correct between light and full peers in both directions. A knock on a prop the light peer does not have is ignored (`knockRemote` returns false).
- The light peer may drive through a spot where a full peer still sees a tree or lamp. This is visual only and accepted.

## Expected saving (estimates, not measured; the GPU-browser before/after is added in an interactive session)

| | light, normal | light, 4x throttled | memory |
|---|---|---|---|
| fewer trees (`free()` calls, colliders, instances, tiles) | ~0.7-1.0 s | ~3-4 s | ~25-40 MB settled |
| fewer props | ~0.3-0.5 s | ~1.5-2 s | small |
| no shadow map | ~0.2-0.3 s (shadow shader variants at first draw) | ~1 s | ~4 MB, no depth pass |
| shorter view, tile cull | none at load | none at load | fewer draw calls per frame |

**Honest summary:** the load-time gain is small (~1-1.5 s of 31.8 s, about 4 %); the lever pays in frame rate (no shadow pass, fewer instanced draws, culled far tiles) and a few tens of MB. It does not move the light peak much: that comes from garbage of the `roads`/`houses`/`props` stages (epic lever 6).

## Landing order vs #2191

Independent in code: #2191 touches `world.js`, a new `prebuilt.js`, the ground stage in `game.js` and `regions.js`; this issue touches the trees/props stages, `knock.js`, `gfxprofile.js`, `thin.js`. Neither changes the other's inputs (ground data is built before trees; no seed use moves before the ground stage). Whichever lands second rebases; the only likely conflicts are the `[Unreleased]` block of `CHANGELOG.md` and nearby lines of `game.js`. Preferred: #2191 first (larger, M-L), this one after.

## Assumptions

Accept-low policy: not set; no `[low]` items.

- **A1** [confirmed] "Kürzere Sichtweite": shorter draw distance in the light profile (fog/far plane; where possible build less far-away geometry).
- **A2** [confirmed] "Weniger Bäume und Requisiten": thinner trees and props in the light profile, deterministic (seeded) so every light load and every light multiplayer peer sees the same set.
- **A3** [confirmed] "Keine Schatten": no shadow map in the light profile.
- **A4** [confirmed] The #1721 side-street buildings stay; the full profile and the world fingerprint are unchanged.
- **A5** [confirmed] Implementation through the pipeline with Sonnet; GPU-browser before/after measurement added in an interactive session.
- **A6** [high] Thinning is a position hash, not the seeded `rnd`/`rng`. Rejected: `rng(13)` with a lower budget (`world.js:1278` `cap`): it only caps the fill list, leaves the edge row, and a changed stream moves every later random draw. `forestTrees` is already seeded (`game.js:3183`), the hash adds no stream.
- **A7** [high] Removed trees lose their collider; removed props lose theirs. Rejected: keeping invisible colliders so light and full collide the same: that is the ghost-wall bug class, and trees are not synced anyway. `game.js:3177`, `:3186`.
- **A8** [high] Knock sync uses the unthinned index `n`. Rejected: leaving light peers' knocks wrong, and thinning only the mesh (keeps the list, but leaves the 3,006 collider objects). `knock.js:310`, `:384`, `:459`.
- **A9** [med] `treeKeep` and `propKeep` are both 0.5, edge row included. Rejected: a denser edge row (0.7) to keep forest silhouettes; the maintainer said "half density" and the edge row is 6 m apart (`world.js:1278`), so 12 m is still a forest edge at light's draw distance. One number per class is easy to retune.
- **A10** [med] Lamps are thinned like the rest. Rejected: exempting them. They are 65 % of all props (1,952 of 3,006) and carry no light (`game.js:2256`: pole, arm and head geometry; the only `PointLight`s are cave lamps, `game.js:2204`); exempting them would cut the prop saving to a third.
- **A11** [med] `view` 0.6 (fog 192..840, exp2 0.00158) and `treeCull` 1000 m. Rejected: 0.5 (tiles within the LOD hysteresis 700-800 m would pop), and cutting `camera.far`, which would clip the `fog: false` dome and clouds (`game.js:4655`, `:4693`).
- **A12** [med] "Less far-away geometry built at all" is **not** done in this issue: the world has no districts, every road is drivable (`counts.roads` 3,786), so skipping far buildings or fields at build time would pop in as soon as the player drives there. That is lazy districts (#2163 lever 9). Only far **forest tiles** are not drawn. Rejected: dropping far houses/fields at build.
- **A13** [high] The crash-yard props (`yard: true`) are never thinned: the yard is a fixed arena with its own layout. Rejected: thinning them with the rest. `game.js:2411`.
- **A14** [med] The car's decal shadow and the AO strip stay in light. Rejected: removing them too; without them the car floats visually, and they are textures, not a shadow map.

## Consequences

- A light client no longer matches a full client's trees and kerb props; knocks stay correct (A8), driving does not depend on them (roads clear).
- `counts.forest` and `counts.props` are smaller in light; tests that read them must run in full or expect the light numbers. Existing tests run in full (`?gfx=` unset on a desktop), so they are unaffected.
- The shared random stream moves in light after the scatter trees (fewer `treeJitter` draws); only light is affected, and it stays deterministic.
- `window.__mm.gfx()` gains `shadows`, `treeKeep`, `propKeep`, `view`, `treeCull`.
