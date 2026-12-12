# ETH main building: windows on the ribbed middle front to the Polyterrasse (#1636)

## Intent

The ETH Hauptgebäude landmark (swissBUILDINGS3D model, PR #1635) has window axes on every storey, except the middle block
towards the Polyterrasse. There the model is a relief of 1.2–1.4 m wide strips (pilasters and the recesses between them).
`wallPanels` (`poc/webgpu-zuerich/js/zuerich-landmark-plan.js:150`) puts every strip in its own panel, because
neighbouring strips lie in parallel planes more than `SAME_PLANE` (0.12 m, `:121`) apart, and strips of one plane are
separated along it by more than `PANEL_GAP` (0.25 m, `:123`). Every strip is then shorter than the ETH rule's
`minLength: 5` (`:361`), no rule fits, and `panelOpenings` returns the plain layout (`:269`). The most visible front of
the building is blank while the rest of it has windows.

## Goals

- The ribbed middle front of the ETH gets the same storey rows of arched windows as the rest of the building, on one bay
  grid across the whole relief.
- The fix is a property of a landmark's style, so other models are unchanged.

## Non-goals

- Modelling which strips are pilasters and putting windows only into the recesses.
- Changing the openings of any other landmark, or the facade shader.
- Re-fetching or editing the GLB.

## Approaches

1. **Merge the relief into one panel (chosen).** A new optional style value `relief` (metres): parallel wall planes facing
   the same way and lying within `relief` of each other count as one plane when the panels are cut. The strips of the
   relief, in front and behind, then cover the merged plane without gaps and form one panel as long as the whole middle
   block; the ETH `storeys` rule lays it out like any other wall. The return faces between the strips (the sides of the
   pilasters) face another way and stay small plain panels.
2. **A dedicated rule for narrow strips.** A second ETH rule with `maxLength: 1.5`, giving each strip one window column.
   Rejected: every strip, pilaster and recess alike, would get its own window, a much denser rhythm than the 3.9 m bays
   of the rest of the building, and the axes would not line up with the neighbouring walls.
3. **Pre-processing the GLB** (flatten the relief in `tools/`). Rejected: loses the relief the model has, needs the
   fetch/Draco toolchain, and the next fetch brings the strips back.

## Design

- `wallPanels(positions, kind, normal, groundAt, reliefDepth = 0)`: a triangle joins an existing plane when it faces the
  same way (`SAME_FACING`) and its offset differs by less than `Math.max(SAME_PLANE, reliefDepth)`. Default `0` keeps
  today's behaviour bit for bit.
- `LANDMARK_STYLE['eth-hauptgebaeude'].relief = 1.0` (metres). `landmarkGeometry` passes `style.relief ?? 0` to
  `wallPanels`.
- The merged panel's `along`, `top`, `bottom`, `ground` are computed exactly as today over the merged run, so the bay
  grid (`uv.x`) runs continuously across the relief and the storey rows line up with the datum.
- `README.md` (PoC) "Known gaps": the sentence about the plain ETH middle block is replaced by one saying the relief is
  laid out as one wall and windows may fall on a pilaster.
- `CHANGELOG.md` `[Unreleased]`: one player-facing entry.

## Tests

- Unit (`tests/poc-zuerich-landmarks.test.mjs`): a synthetic ribbed wall (alternating 1.3 m strips, every second one
  0.6 m further out, with the return faces between them) is many panels without `reliefDepth` and one long panel with
  it; with the ETH style it gets openings; `wallPanels` without the argument is unchanged for the existing cases.
- Browser (`tests/test_poc_webgpu_zuerich.py`): the ETH model's `openings` count, measured on `main` before the change
  and after it, is raised in the `least` table to a floor above the old count, so a regression to the plain front fails.
- Manual look: a screenshot of the ETH front from the Polyterrasse shows windows on the middle block.

## Left to the builder

- The exact relief depth if 1.0 m proves too small or too large on the real model (see the measuring step in the plan).
