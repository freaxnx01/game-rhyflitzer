# Feedback 2026-12-03 — map zoom blur

status: done

| # | Note (normalized, short EN) | Att. | Topic | Kind | Disposition | Rationale / link | Status |
|---|---|---|---|---|---|---|---|
| 01 | Zooming into the map makes it blurry | | area:navigation (map, #843) | Improvement (bug) | No action | Duplicate of open #1063 (Tab map pixelated when zoomed; `mapStatic` baked once at 800×400 and scaled up to 8×). The minimap's +/- zoom crops the same canvas, so #1063's fix covers it ("minimap may profit too"). Add a tester-confirmed comment. | done (comment on #1063, enrich + dispatch) |

## Raw notes

- [#01] Zoom in Map -> unscharf
