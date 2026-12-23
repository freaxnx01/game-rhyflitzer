# The Eiffel Lazy-Load Test Waits on a Full Browser List: Design (#2344)

## Intent

`tests/test_hideout.py::test_eiffel_model_loads_lazily_and_matches_the_feet` is red on `main` (60 s timeout). Make it
test the lazy load again, by fixing the cause and not the timeout.

## Cause (measured 2026-12-23)

**The game is fine: the model is requested and loads. The test looks in the wrong place.** It waits for the file to
show up in `performance.getEntriesByType('resource')`. A browser keeps only the first 250 resources of a page there and
silently drops the rest. The game has grown past 250 files at boot, so a file fetched later never appears.

| Probe on a GPU runner (run 51261756323) | default list | list enlarged to 5000 |
|---|---|---|
| entries before driving to the Hübel | 250 (full) | 285 |
| `eiffel_tower.glb` in the list after the drive | **no** | **yes** |
| Playwright saw the request start and finish | yes | yes |
| model loaded in the room | yes, 453,397 triangles | yes, 453,397 triangles |

The unchanged test failed in the same run. The log of the first CI failure (run 50604819025) also has
`GET /assets/models/eiffel_tower.glb 200` while the test was waiting.

## Approaches

1. **Wait for the network request with Playwright's `page.expect_request`** (chosen): no limit, already used in
   `tests/test_radio.py`, and the test already listens to requests for its other assertions. Proven in the probe.
2. Enlarge the list with `performance.setResourceTimingBufferSize` in the test: works, but keeps a hidden limit.
3. Enlarge it in the game, or load fewer files at boot: changes the game for a test's sake.

## Design

In that one test, wrap the `sim(...)` call that puts the car at the Hübel's mouth in `page.expect_request` for
`/eiffel_tower.glb` (timeout stays 60 s) and delete the `performance` wait. Everything else stays: nothing is fetched
before the drive, exactly one model request, height, colour, feet, collisions.

## Out of scope

- Game code, timeouts, workflow files.
- `tests/test_hatchback.py:80` counts files in the same list and expects 0. With the list full, that check can pass
  even if the file was fetched. It is green, so it is only noted here.

## Proof

The PR's `Tests` run on the GPU runners shows the test green.
