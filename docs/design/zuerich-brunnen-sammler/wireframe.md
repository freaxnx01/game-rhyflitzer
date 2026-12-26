# Zürich Brunnen-Sammler (#2686): wireframe

Status: **waiting for the owner's approval.**

## Mode off (default)

Only the chip is new. It sits first in the top right row; the hint line gets `C Brunnen`.

```text
┌──────────────────────┐                     ┌────┐┌───┐┌───────────┐┌──────────────────┐
│ Zürich · Altstadt    │                     │ ⛲ ││ ⛶ ││Street View││Golden Hour · ... │
│ three.js · 60 fps    │                     └────┘└───┘└───────────┘└──────────────────┘
└──────────────────────┘
```

## Mode on

```text
┌──────────────────────┐            ┌──────────────┐┌───┐┌───────────┐┌─────────────────┐
│ Zürich · Altstadt    │            │ ⛲ 143 / 975 ││ ⛶ ││Street View││Golden Hour · ...│
│ three.js · 60 fps    │            └──────────────┘└───┘└───────────┘└─────────────────┘
└──────────────────────┘
  (REC, while recording)
┌──────────────────────┐
│ Brunnen    143 / 975 │
│ ★ Figuren    9 / 147 │
│ ▸ Stadtkreise        │   <- a tap opens the list below
└──────────────────────┘
                                   (car)

┌──────────────┐        ┌───────────────────────────────────────────┐
│   ○     ●    │        │ ⛲ Säulenbrunnen · Naturstein · Wasser an │   <- small toast, 2.5 s
│      ▲    ○  │        └───────────────────────────────────────────┘
│  ★      ○    │        [ W A S D fahren · ... · C Brunnen · ... ]        ┌──────────┐
└──────────────┘                                                          │  42 km/h │
                                                                          └──────────┘
```

Stadtkreise opened (the panel scrolls when the window is low):

```text
┌──────────────────────┐
│ Brunnen    143 / 975 │
│ ★ Figuren    9 / 147 │
│ ▾ Stadtkreise        │
│   Kreis 1   41 / 127 │
│   Kreis 2    0 / 105 │
│   ...                │
│   Kreis 12   0 /  37 │
│   Ausserhalb 0 /   6 │
└──────────────────────┘
```

## Minimap dots

| Dot | Meaning | Colour |
|---|---|---|
| ○ | not found yet, any kind | grey `#c3c8cf`, dark edge |
| ● | found trough | blue `#4da3ff`, white edge |
| ● | found column | teal `#35d0c0`, white edge |
| ★ | found figure (special find), drawn larger | gold `#ffd34d`, white edge |

An undiscovered figure fountain looks like every other grey dot, so the find is a surprise.

## Toasts

| Find | de | en |
|---|---|---|
| trough | `⛲ Trogbrunnen · Beton · Wasser an` | `⛲ Trough fountain · concrete · water on` |
| column | `⛲ Säulenbrunnen · Naturstein · Wasser aus` | `⛲ Column fountain · natural stone · water off` |
| figure | `★ Figurenbrunnen · Metall · Wasser an` | `★ Figure fountain · metal · water on` |
| two at once | first find, then ` · +1` | the same |

The material is left out where the city's data does not name one the PoC knows.

## Phone and tablet

The chip is the switch (no keyboard). In a window up to 500 px high the panel is hidden and the chip alone counts.
<kbd>H</kbd> (clean view) hides chip, panel and toast.
