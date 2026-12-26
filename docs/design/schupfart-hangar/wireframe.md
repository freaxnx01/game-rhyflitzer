# Hangar at Schupfart (#2714): wireframe

Status: **waiting for the owner's approval.**

The view reuses the look of the car selection: same frame, arrows, panel and foot bar. Behind it stands a plain grey
studio with only the aircraft in it, not the world.

## Tablet and desktop (from 701 px)

```text
HANGAR  FLUGPLATZ SCHUPFART
════════════════════════════════════════════════════════════════
┌─────────────────────────────────────┐ ┌──────────────────────┐
│ Flugzeug 3 von 3                    │ │ ERSTFLUG 1951        │
│                                     │ │ HUNTER               │
│ ┌──┐            __|__          ┌──┐ │ │                      │
│ │ ‹│     ---====(_o_)====---   │ ›│ │ │ Schneller als die    │
│ └──┘             " "           └──┘ │ │ Venom und wendiger   │
│                                     │ │ in der Rolle.        │
│                                     │ │                      │
│           ZIEHEN ZUM DREHEN         │ │ SPITZE      730 km/h │
└─────────────────────────────────────┘ └──────────────────────┘
════════════════════════════════════════════════════════════════
[ ‹ Zurück ]                                      [ Einsteigen › ]
```

- The aircraft turns slowly by itself; a drag turns it by hand.
- <kbd>←</kbd> <kbd>→</kbd> page, <kbd>Enter</kbd> gets in, <kbd>Esc</kbd> goes back.

## Loading and failed

The panel already shows name, year, speed and text. Only the stage waits.

```text
┌─────────────────────────────────────┐   ┌─────────────────────────────────────┐
│ Flugzeug 3 von 3                    │   │ Flugzeug 3 von 3                    │
│                                     │   │                                     │
│ [‹]     HUNTER WIRD GELADEN …   [›] │   │ [‹]  Hunter liess sich nicht    [›] │
│                                     │   │      laden.                         │
│                                     │   │      [ Nochmals versuchen ]         │
└─────────────────────────────────────┘   └─────────────────────────────────────┘
[ ‹ Zurück ]   [ Einsteigen › ] (grey)     [ ‹ Zurück ]   [ Einsteigen › ] (grey)
```

Paging and Back work in both states.

## Phone (up to 700 px)

```text
┌──────────────────────┐
│ HANGAR               │
│ FLUGPLATZ SCHUPFART  │
│ ┌──────────────────┐ │
│ │ Flugzeug 1 von 3 │ │
│ │ [‹]  aircraft [›]│ │
│ └──────────────────┘ │
│ ERSTFLUG 1949        │
│ SUPER CUB            │
│ Langsam und gutmütig.│
│ SPITZE      180 km/h │
├──────────────────────┤
│ [‹ Zurück][Einsteig.›]│  <- stays at the bottom
└──────────────────────┘
```

## In the world

```text
   hangar row (existing building, seen from the apron)
┌──────────────────────────────────────────────────────┐
│                              ┌──────────┐            │
│                              │  HANGAR  │            │
│                              │ ║  ║  ║  │            │
└──────────────────────────────┴──────────┴────────────┘
        Super Cub                 E here
        (stays)              30 m east of the Cub
```

On foot the door glows like the other doors you can enter, with the prompt `E · Betreten`. In the car the prompt is
`E: in den Hangar`. On touch devices the existing E button does the same.

## J list

| Nothing typed | `venom` typed |
|---|---|
| Flugplatz Schupfart | Venom J-1648 |
| Venom J-1648 | Venom (startbereit) |
| **Hangar: Flugzeug auswählen** | |

The rows "… (startbereit)" show up only once something is typed.

## Texts

| | de | en |
|---|---|---|
| Title | Hangar | Hangar |
| Subtitle | Flugplatz Schupfart | Schupfart airfield |
| Counter | Flugzeug 1 von 3 | Aircraft 1 of 3 |
| Year | Erstflug 1949 | First flight 1949 |
| Speed | Spitze | Top speed |
| Primary button | Einsteigen › | Get in › |
| Super Cub | Langsam und gutmütig. Hebt nach wenigen Metern ab und landet fast überall. | Slow and good-natured. Lifts off after a few metres and lands almost anywhere. |
| Venom | Düsenjet der Schweizer Luftwaffe. Braucht die ganze Piste, fliegt dafür Loopings. | A jet of the Swiss Air Force. Needs the whole runway, but flies loops. |
| Hunter | Schneller als die Venom und wendiger in der Rolle. | Faster than the Venom and quicker in the roll. |
