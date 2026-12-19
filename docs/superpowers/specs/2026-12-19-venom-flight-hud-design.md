# Venom flight HUD (#2133)

Tester ask 2026-12-19 (schupfart/fliegen): in the Venom, also in its cockpit view, a HUD with heading and the other flight values. Today the plane plate `#planeplate` shows only height above ground and throttle (`game.js:9071`, string `planeAlt`, `strings.js:370`), and the altitude in m ü. M. lives in `#altplate` / `#altline` (`game.js:10126`).

Split by decision of 2026-12-19: hiding the car gauges (gear etc.) is #2278. This issue adds the flight values only.

## Behaviour

- In the Venom (`PLANE.kind === 'venom'`) the plane plate becomes two lines, in every view including the cockpit view:
  - line 1: heading (0-359, three digits, e.g. `HDG 073°`), height above ground (m), vertical speed (signed, m/s)
  - line 2: g-force (load factor, one decimal, e.g. `1.0 g`), throttle (%)
- The altitude in m ü. M. stays where it is (`#altplate`, `#altline`); it is not repeated in the plate.
- The Super Cub keeps its one-line plate (`planeAlt`) unchanged.
- Labels exist in en and de (`jetPlate` in `strings.js`); numbers use the OS region's decimal mark (`numberLocale`, `loading.js:19`).
- The plate turns red in a stall as today (`.stall`).

## Numbers (new pure module `flighthud.js`, no DOM, no three.js)

- `headingDeg(th)`: compass degrees 0-359 from the plane's `th`, the same formula as `bearing()` (`game.js:9872`; `P.th` is set from `PLANE.st.th` in `syncPlaneP`, `game.js:8997`).
- `loadFactor(prev, cur, dt)`: |a + g| / g with a the change of the 3D velocity over one fixed step. Horizontal speed is `v` (`v cos(pitch)` in a loop, as `stepAir` moves it, `plane.js:162-166`), vertical speed is `vy`. On the ground it is 1. In a steady level turn it is 1 / cos(roll). Clamped to -5 .. 12.
- `smoothG(g, target, dt)`: exponential easing (rate 6 per second) so the fixed 1/60 s step does not flicker the digit; the HUD calls it from `stepPlaneMode` (`game.js:9036`), where `prev`, `s` and `dt` are at hand.
- `verticalSpeed(vy)`: whole m/s (one decimal is noise at jet speed), `-0` folded to 0.
- `formatG(g, lang, navLang)`, `formatSigned(n)`: locale-aware strings.

## Layout

- `#planeplate` gets `white-space: pre-line` only for the Venom (class `jet`, set next to the `cockpit` toggle at `game.js:6651`), and a smaller font under 600 px width so two lines fit a phone.
- In the Venom cockpit view the plate position is #2132's (`#planeplate.cockpit.jet`, sky band under the bow, PR#2271). This issue does not touch that rule; it only has to stay clear of the panel and the sight with the taller two-line plate.

## Landing order and overlap

- Lands after #2278 (both edit the HUD code in `hud()` / `index.html`).
- #2132 (PR#2271, open): owns the plate's cockpit position (`index.html:447` area and `game.js:6651`). Both touch `game.js:6651`; whoever lands second rebases, no logic conflict. If #2132 has not merged, the `jet` class toggle is added by this issue next to the existing line and #2132's version wins on conflict.
- #2183 (PR#2266, open, windsock): adds a wind readout to the plane HUD and edits `stepPlanePlate`. Both change that function, so land one after the other and rebase.

## Assumptions

- **A1** [confirmed] Scope: "Split": hiding the car gauges (gear etc.) is issue #2278, not this one. This issue adds the flight values only.
- **A2** [confirmed] Values: "Height above ground, Heading, G-force, Vertical speed + throttle": AGL in m, heading 0-359°, g-force (load factor, e.g. 1.0 g), vertical speed in m/s and throttle in %, next to today's altitude in m ü. M.
- **A3** [confirmed] Planes: "Venom only": only the Venom gets this flight HUD, also in its cockpit view (#2132). The Super Cub gets none of it.
- **A4** [confirmed] The HUD is user-visible text: de and en labels (the game has i18n).
- **A5** [high] The Venom's values go into the existing `#planeplate` (already shown in every plane view and already positioned for the cockpit by #2132). Rejected: a second panel; #2132 and its test already treat `#planeplate` as the one plate (`docs/superpowers/specs/2026-12-19-venom-cockpit-design.md:47-49`).
- **A6** [high] Gating is `PLANE.kind === 'venom'` (`game.js:6651` already uses `PLANE.kind`; `FLYERS` in `jet.js:54`). Rejected: a new flyer-table field, for one boolean.
- **A7** [high] The altitude in m ü. M. is not duplicated in the plate: `showAltitude()` already draws it for every vehicle (`game.js:10126`).
- **A8** [med] G-force is derived from the velocity change per fixed step, smoothed, not read from the flight model (the model has no g value: `stepAir`, `plane.js:150-166`). Rejected: 1 / cos(roll) alone, which misses pull-ups and loops.
- **A9** [confirmed] (2026-12-19: "Two lines, short labels") Vertical speed is whole m/s with a sign; heading is shown as degrees only, no letters. Rejected: cardinal points (`headingText`, `hudfade.js:57`), noise next to `HDG`.
- **A10** [confirmed] (2026-12-19: "Two lines, short labels") Two lines, labels `HDG` / `VS` en and `Kurs` / `Steigen` de. Rejected: one nowrap line with five values (about 40 characters of Bungee at 18 px, wider than a phone).
- **A11** [med] The two-line plate still clears the panel and the sight in the cockpit view at #2132's `top: 14%`: about 60 px tall, the bow starts at NDC 0.5 (25 % from the top). Checked in the browser test by rectangle, not assumed.

## Consequences

- The Venom's plate is about twice as tall as the Cub's.
- `strings.test.mjs` gets one more plane key; `planeAlt` stays for the Cub.
- g-force reads a short spike on touchdown and on an obstacle nudge (`PLANE.st` is replaced); the clamp and the easing keep it readable.
- Discovery, not in scope: the plate in the Cub cockpit still shows only AGL and throttle (by decision).
