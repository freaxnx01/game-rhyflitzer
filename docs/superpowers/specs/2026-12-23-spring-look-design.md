# Spring look (#2582)

## Intent

The year has three looks. March to May looks like summer. Spring should be visible at a glance: blossoming Hochstamm
trees, fresh light-green meadows and young leaves, and yellow rapeseed fields. Players can also choose it in Settings.

Builds on the season choice (#2581), which must be on `main` first.

## Behaviour

- New season value `spring`: March, April and May by date. `green` stays the season for June to August ("Summer").
- `?season=spring` forces it. Settings lists Automatic, **Spring**, Summer, Autumn, Winter (de: Frühling). A stored
  `green` still means Summer.
- **Fruit trees** (`fruit`, the Hochstamm) are in blossom: mostly white, about a third pale pink. The same tree has the same
  colour in both styles.
- **Deciduous, birch, poplar** carry young, light yellow-green leaves. The spruce stays as it is.
- **Meadows, pastures, terrain and traffic islands** are a fresher, lighter green.
- **Fields:** rapeseed is bright yellow. Cereals are young green instead of ripe straw, so the yellow stands out. Maize and
  root crops are mostly bare soil. Vineyards are still brownish green.
- No snow in spring (the existing rule: snow only in winter; `?snow=1` still forces it).
- Summer, autumn and winter look exactly as before.

## Approaches

1. **A fourth season in the existing tables, plus a blossom texture for the billboards (chosen).** Colours are data. The
   Original style draws all trees from one green picture, so blossom gets its own half of a texture atlas, exactly as the
   bare winter trees do.
2. **Colours only, blossom by tinting the green picture.** No texture, but white needs a tint of more than 20x on the dark
   green blobs, each a different green. The result is blotchy in many colours.
3. **Blossom particles or petals on the ground.** Pretty, but new geometry and cost on weak devices. Not asked for.

## Not included

- New trees in the orchard parcels. Blossom goes to the fruit trees that already stand in the world.
- Spring in the Zürich world, which has no seasons yet (#1954), and on the distant backdrop, which has no winter look either.
- Changes in the course of spring (blossom only in April, rapeseed only in May).

## Left to the builder

Fine tuning of colours. The values in the plan were calculated on the ground and leaf textures, not viewed in the game.
