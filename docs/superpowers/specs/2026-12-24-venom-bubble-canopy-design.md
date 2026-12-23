# The Venom's cockpit as a bubble canopy (#2594)

## Goal

From the seat, the Venom's cabin should read as the glass bubble the jet carries from outside. Today (#2132) it reads as an attack helicopter's: two thick posts, a bow bar over the pilot's head, side rails, a rear arch and a tall hood. Tester feedback: a thick rail and a large dark surface cover a third of the sky when looking up and to the side.

## Today

- `jetcockpit.js` `cockpitAt(eye)` holds the cabin's numbers, relative to the eye. `bow`, `posts`, `rails`, `arch`, `sills` are bars of `barR` 0.025; `screen` and `quarters` are flat panes.
- `venomcockpit.js` turns them into one opaque mesh, one glass mesh (opacity 0.22), the reticle and four needles: 7 draw calls.
- `hudtape.js` `hudLayout` keeps the green HUD (#2133) in y 27 %..64 % of the height, under a bow its comment puts at NDC 0.5. The probe says 0.666.
- The camera is 62° high with a near plane of 0.2 m in this view.

## Design

All numbers are metres relative to the eye: dx ahead, dy up, z across.

### Canopy

The canopy is one lofted glass surface made of raked arches ("rings"). Each ring stands with its feet on the sill, leans back to its crown, and is a rounded, flat-sided arch with a slight outward bulge. The first ring is the windscreen frame, the last closes to a point behind the seat.

| Number | Value |
|---|---|
| Sill height | -0.25 |
| Crown height, highest | 0.38 over the eye |
| Crown height at the windscreen frame | 0.263 at dx 0.50 |
| Foot of the windscreen frame | dx 1.13 (the hood's front edge) |
| Tail | dx -0.95, behind the headrest (rear face -0.50) |
| Half width at the sill / bulge | 0.34 / +0.075 at the crown end; widest point 0.362 |

There is no opaque part above the sill except the windscreen frame, the gunsight and the seat with its headrest.

### Windscreen frame

One slim hoop: posts and top are a single curved bar, radius 0.0125 (half of today's). In level flight its top is at NDC y 0.874 (today's bow: 0.666) and its posts are at NDC x ±0.47 at 16:9, where they pass the heading tape. The pane inside it is flat and raked, as the hoop lies in one plane. The hood is its lower edge. The sill keeps an equally slim bar along the glass's foot.

### Hood

| Part | Today (dy) | New (dy) |
|---|---|---|
| Hood | -0.235 .. -0.21 | -0.265 .. -0.25 |
| Glareshield | -0.28 .. -0.235 | -0.28 .. -0.265 |
| Gunsight housing, underside | -0.24 | -0.27, so it still stands on the glareshield |
| Cockpit walls, top | -0.21 | -0.25, and back to dx -0.95 |

The hood's edge goes from NDC -0.33 to -0.39. Panel, dials, reflector, reticle, nose deck, wing tops, seat and floor stay.

### Glass

The canopy now covers the whole sky, so its tint drops to opacity 0.08. The gunsight's reflector keeps 0.22. Both stay in the one glass mesh through an alpha channel in the vertex colours, so the view keeps its 7 draw calls. The bubble is smooth shaded.

### HUD

The band gets the real edges: windscreen frame at NDC 0.874 (6 % of the height), hood at -0.392 (70 %). The heading tape moves up from y 27..36.5 % to 24..33.5 %, which frees sky over the flight path. Everything else stays where it is, so the band is 24 %..64 %. The wind cell (`#fl-nav`, top 16 px, 118 px on narrow screens) limits how far the tape can go up.

`__mm.cockpitNdc()` keeps its four keys. `topRail` now is the windscreen frame's top.

## Approaches

1. **Loft of raked rings (picked).** Windscreen frame and canopy share an edge, so there is no gap, and one pure function gives every number to the node tests.
2. **Reuse the exterior half ellipsoid** (`venommesh.js`, 1.7 x 0.75 x 0.5). True to outside, but its top is 0.2 m over the eye, right on the near plane: the glass would be cut open in the picture. The gunsight would also stick out of it.
3. **Only delete the bars.** Cheapest, but leaves flat panes with visible corners and no bubble.

## Assumptions

- **A1** [med] "Drop the bow bar" and "a slim frame round the windscreen" together mean one thin hoop, high in the picture. Rejected: no top edge at all; the pane would end in nothing (`jetcockpit.js:47-52` has the bow as the pane's top edge).
- **A2** [med] The drawn canopy is up to 0.18 m higher than the outside one (0.38 against about 0.2 over the eye), but stays inside its half width of 0.375. Rejected: true height, see approach 2. The outside canopy is hidden in this view (`venommesh.js:367`), so the two are never seen together. The node test that pinned 0.2 is replaced.
- **A3** [med] Canopy opacity 0.08, down from 0.22. Rejected: 0.22 over the whole sky, which would veil the picture (`venomcockpit.js:109`).
- **A4** [med] In the HUD only the heading tape moves. Rejected: spreading the whole HUD to the new edges; the wind cell sits at the top (`index.html:522`, `:537`) and the flight-path symbol belongs over the gunsight.
- **A5** [high] The slim sill bar at the foot of the glass stays. The issue's "side rails" are the bars at head height (`jetcockpit.js:49`); the sill is 0.25 m under the eye.
- **A6** [high] Still 7 draw calls: `tests/test_venom_cockpit.py` and `tests/test_venom_flight.py` assert that.

## Consequences

- The nose deck still ends at NDC -0.22, above the hood's edge. The lower hood therefore shows more ground beside the nose, not straight ahead over it.
- On 21:9 screens the frame's posts pass over the outer ends of the heading tape. They do so with today's posts too.
- On screens wider than 21:9 the camera's near plane can cut a corner of the side glass while looking around. At opacity 0.08 this is faint.
- Every other view of the Venom, the Super Cub's cockpit and the world are untouched.

## Acceptance Criteria

- [ ] In the Venom's cockpit view there is no bar over the pilot's head, no side rail at head height and no rear arch; looking up and to the side shows sky through lightly tinted glass.
- [ ] One curved canopy reaches from the windscreen frame to behind the headrest, without gaps or visible facets.
- [ ] The windscreen has one slim frame with bars of radius 0.0125 (today 0.025), with the reflector gunsight inside.
- [ ] The hood's top edge is at dy -0.25 (today -0.21), and more ground shows beside the nose.
- [ ] `__mm.cockpitNdc()` in level flight: `topRail` 0.8 .. 0.95, `panelTop` -0.7 .. -0.4, `sight` 0 .. 0.2, `noseEnd` -0.35 .. -0.1; the cockpit view still has 7 draw calls.
- [ ] The HUD stays inside y 24 %..64 %, between the windscreen frame and the hood; at 16:9 the frame's posts do not cross the heading tape, and the tape does not touch the wind cell.
- [ ] The Super Cub's cockpit is unchanged. Node tests and the PR's `Tests` run are green.
- [ ] `CHANGELOG.md` `[Unreleased]` has a timestamped entry in German with its `- en:` line.
