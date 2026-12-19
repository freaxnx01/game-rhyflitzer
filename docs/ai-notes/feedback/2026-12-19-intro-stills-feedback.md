# Intro feedback: the loading stills (2026-12-19, evening)

status: done

These notes are about the game stills that run behind the load box while the world is built (`attractstills.js`, `game.js:578-625`). They are a follow-up to the first Intro batch, [2026-12-19-intro-feedback.md](2026-12-19-intro-feedback.md).

| # | Note (normalized, short EN) | Att. | Topic | Kind | Disposition | Rationale / link | Status |
|---|---|---|---|---|---|---|---|
| 01 | The loading stills sometimes "overtake" each other | | Intro (`area:ui`) | Improvement (bug) | Issue | [#2306](https://github.com/freaxnx01/game-rhyflitzer/issues/2306). The slideshow switches pictures on a 100 ms `setInterval` against absolute time (`drawAttractStills`). A long main-thread block during the build skips one or more indices: a picture is shown before the previous one has faded out, or a picture is jumped over. `retireStill` waits for `transitionend` on the layer that a skip immediately reuses. No open issue. | done |
| 02 | The cut from the last still into the live tour is very jerky | | Intro (`area:ui`) | Improvement (bug) | Issue | [#2307](https://github.com/freaxnx01/game-rhyflitzer/issues/2307). `endLoading()` → `stopAttractStills()` drops `.shown` on both layers at once. The live scene is under it at that moment, and the tour's first scene starts in parallel (`syncAttract`), so the stills fade out over an unsettled first frame. #2249 (softer dips) covers only the cuts between tour scenes. | done |
| 03 | On the first still the plane is covered by the load box | | Intro (`area:ui`) | Improvement (bug) | Issue | [#2308](https://github.com/freaxnx01/game-rhyflitzer/issues/2308). Verified: in `assets/attract/plane-rhine.webp` the Super Cub sits at the exact centre, where `#loadbox` sits (`index.html:252`, centred, up to 600 px wide). Fix: re-frame the pan (`from`/`to`), re-take the shot with the plane off-centre, or order the stills differently. Decided: re-take the shot. | done |

## Raw notes

> Intro
>
> * die screenshots "überholen" sich teilweise und Übergang letzter Screenshot zu Animation ist sehr unruhig. [#01, #02]
> * Beim ersten Screenshot wird das Flugzeug von dem Ladescreen überlagert. [#03]
