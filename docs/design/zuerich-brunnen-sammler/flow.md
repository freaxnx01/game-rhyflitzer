# Zürich Brunnen-Sammler (#2686): flow

Status: **approved 2026-12-27** (#2686 fountains; #2763 adds churches, see the last section).

## Switching the mode

```mermaid
flowchart TD
  A[Page loaded, first frame drawn] --> B{zh-fountains-on is 1?}
  B -- no --> OFF[Mode off: chip shows only the icon]
  B -- yes --> L
  OFF -- C or tap on the chip --> L{Index loaded?}
  L -- no --> F[Fetch data/fountain-index.json]
  F -- ok --> ON[Mode on: counter, panel, dots]
  F -- failed --> E[Toast: fountains did not load] --> OFF
  L -- yes --> ON
  ON -- C or tap on the chip --> OFF
```

## Finding a fountain (every frame, mode on)

```mermaid
flowchart TD
  S[Car position] --> B{Flying, patrol or scripted drive?}
  B -- yes --> N[Nothing]
  B -- no --> D{Undiscovered fountain within 5 m?}
  D -- no --> N
  D -- yes --> M[Mark found, save the number in zh-fountains]
  M --> C[Update chip and panel, dot takes its colour]
  C --> K{Figure?}
  K -- yes --> T1[Toast with star]
  K -- no --> T2[Toast with fountain icon]
```

## Churches (#2763)

```mermaid
flowchart TD
  S[Car position, mode on] --> B{Flying, patrol or scripted drive?}
  B -- yes --> N[Nothing]
  B -- no --> D{Undiscovered church within 25 m of its footprint?}
  D -- no --> N
  D -- yes --> M[Mark found, save the id in zh-churches]
  M --> C[Update chip and panel, cross turns violet]
  C --> T[Toast: church icon and name]
```

Switching the mode also fetches `data/church-index.json`. If that fails, a toast says so and the fountains run alone.
