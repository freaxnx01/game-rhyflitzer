# Windsock at Schupfart with live wind (#2183)

## Goal
A windsock at the Schupfart airfield that shows the real current wind (direction, m/s), a short wind readout in the plane HUD, and take-off into the wind.

## Wind source
Open-Meteo `https://api.open-meteo.com/v1/forecast?latitude=47.49&longitude=7.96&current=wind_speed_10m,wind_direction_10m,wind_gusts_10m&wind_speed_unit=ms` (checked 2026-12-19: HTTP 200, `access-control-allow-origin: *`, no key, units m/s and degrees). Free for non-commercial use, which the game is ([[game stays non-commercial]]); the data needs attribution ("Weather data by Open-Meteo.com", CC BY 4.0) in `CREDITS.md` and the About page. The player's IP reaches Open-Meteo: state it in the About text.
`wind_direction_10m` is the direction the wind blows FROM, in degrees clockwise from north. World axes: x east, z south, so the unit vector the wind blows TOWARDS is `(-sin d, +cos d)` for `d` in radians.

## Behaviour
- Fetch when the world is ready (once, 4 s timeout via `AbortController`), refresh every 10 min while the page is open. Any failure keeps the last good value; with none, the wind is calm (0 m/s) and the sock hangs limp. Never blocks loading, never throws into the game loop.
- Windsock: a cone mesh on a pole next to the runway centre, orange/white rings. It points where the wind blows to, angle eased toward the target, tilt from horizontal (limp at 0 m/s, horizontal from 6 m/s), slight flutter from gusts. Hidden in 1952 like the plane (`ERA.group`).
- HUD: in the plane's HUD line `Wind 3 m/s from 240°` (en) / `Wind 3 m/s aus 240°` (de), with the headwind/crosswind component as an arrow-free text suffix only if cheap; otherwise omit.
- Take-off into the wind: the runway ends are 07 (a to b) and 25 (b to a). On boarding the Cub (E at the stand) the plane is set on the threshold of the end with a headwind component >= 0 (ties: 07), heading along the runway, at standstill. The parked display plane at the stand stays. Venom/other modes unchanged.

## Assumptions
- **A1** [high] Open-Meteo, not MeteoSwiss OGD: it is a plain CORS JSON endpoint; OGD needs station lookups and has no CORS guarantee. Rejected: a proxy (no server allowed, base rules).
- **A2** [med] "Take off into the wind" = choose the runway end at boarding and start on its threshold. Rejected: wind physics in flight (out of scope, would change handling); only rotating the parked plane in place (it stands beside the strip, not on it, `plane.js:22`).
- **A3** [med] Real wind, not simulated: the game shows what Schupfart has now. Rejected: random wind (the user asked for meteo data).
- **A4** [low] Gust flutter is cosmetic only.

## Consequences
- One extra HTTPS request per 10 min; offline play works with a limp sock.
- The plane start position now depends on the weather; the existing plane tests use a fixed wind (calm to 07).
