# Eyedropper on Mapillary images for "My house" (#2411)

Status: **draft, two decisions open** (see "Open decisions"). Written unattended; no implementation plan exists yet.

## Intent

In the editor's done card the player colours their own house by hand or with an eyedropper on a photo they load
(#1340). Most people have no photo at hand. The editor should offer street-level images of the picked building from
Mapillary and let the same eyedropper read colours from them.

## Goals

- After picking a house, the player sees up to 3 nearby Mapillary images likely to show it, and picks colours from them.
- Creator and a link to the image on Mapillary are shown next to the image, with the licence (CC BY-SA 4.0).
- Without a usable image the editor says so. The own-photo input always stays.

## Non-goals

- No facade texture from Mapillary, no change to the game, to `my=` or to the world file.
- No storing of images, in the browser or on the server. No automatic colour detection.
- No occlusion test or blur detection: the player sees the image and judges it.

## Open decisions (a human must answer these)

1. **Token route.** Recommended: through the build service, the token in a Docker secret. It keeps the repo rule "no keys
   in client JS" and can be undone. The alternative puts Mapillary's client token into the public page; a published
   token cannot be unpublished, only revoked. The service route needs the operator to provision a secret and redeploy.
2. **Privacy promise.** `README.md` and the editor's `myHouseHint` say the player's house choices do not go to the
   server. A lookup sends the house's position to our service, which asks Mapillary for that area (or, with a client
   token, sends it from the browser straight to Mapillary, with the player's IP address). Recommended: accept it, behind
   an explicit button "Show street photos" with a line saying what is sent, and reword both texts. The issue says
   "after clicking the own house, the editor also shows"; an automatic lookup would send the position without asking.

## Approaches

| | Token | Image pixels | Verdict |
|---|---|---|---|
| **A. Service looks up and relays the image** | secret on the server | same CORS rules as our other API answers, so the canvas is readable | **recommended** |
| B. Service looks up, browser loads the thumbnail | secret on the server | works only if the image host sends CORS headers | not verified |
| C. Browser does both with a client token | public | as B | breaks the repo rule |

The canvas eyedropper calls `getImageData`, which throws on a cross-origin image loaded without CORS headers. A does not
depend on how the image host behaves. Its cost is image traffic through the VPS, bounded below.

## Design (approach A, if both recommendations are accepted)

### Service (`service/rhyflitzer_api/`)

- New module `streetphotos.py`; the HTTP `get` is injected as in `preview.Names`, so tests make no network call.
- Setting `mapillary_token_file` from `MAPILLARY_TOKEN_FILE`, like `altcha_secret_file`. Missing or empty: both routes
  answer `503 street-photos-unavailable`, and everything else in the service works as before.
- `GET /api/streetphotos?at=<E>,<N>` (LV95, must lie in Switzerland) returns
  `{"photos": [{id, creator, capturedAt, distance, link}]}`, at most 3, best first. An empty list means no coverage.
- `GET /api/streetphotos/<id>` returns the image bytes for a numeric id, `Cache-Control: no-store`. The service asks
  Mapillary for that id's thumbnail URL itself. **It never accepts a URL from the client**, fetches https only,
  follows no redirect, requires an image content type and caps the size.
- Upstream fields: only ones `pipeline/facades.py` already uses (`FIELDS`), with the same `OAuth` header.
- Limits: per client and for all clients together, plus a cap on simultaneous upstream calls, following `Limiter` and
  `Names`. Every upstream call has a timeout. Failures answer `502`, distinct from "no coverage".
- Nothing is written to disk. The position, the image id and the client address are not logged.

### Choosing images (pure function)

Search a box of about 40 m around the building. Drop panoramas and records without position or compass angle. Drop
images whose compass angle points more than 45° away from the building, or that were taken less than 4 m from its
centre. Sort by distance, then newer first. Keep at most one per sequence, so three frames of one drive do not fill
the list. The 40 m, 45° and 4 m values are starting points to check against real houses.

### Editor

- A button in `#mhrows`, above the own-photo input. Pressing it looks up the picked building's centre.
- Results are shown one at a time in the existing `#mhcanvas` with previous/next, so `pickFromPhoto` and `averageColour`
  stay as they are. The image is drawn at most `PHOTO_MAX` wide, like an own photo.
- Beside it: "Photo: <creator>, <year>, Mapillary, CC BY-SA 4.0" with a link to the image. Rendered with `textContent`;
  the link is built from the numeric id, never taken from the response.
- Loading an own photo replaces the Mapillary image and hides its credit.
- Selecting another house, Clear or leaving the done card drops the image and ignores answers still in flight.
- Messages (en and de): looking, no photo of this house, photos unavailable. Each points to the own photo.
- When photos are shown, a hint says they may be old, blurry or show another side.
- Nothing about the lookup goes to Umami.

### Texts and credits

README privacy section (de, en), `myHouseHint`, the Mapillary rows in `docs/13-data-sources-by-country.md` and
`CREDITS.md`, `service/README.md` (secret, compose lines, operator checklist), CHANGELOG.

## Tests

- `service/tests/test_streetphotos.py`: selection, bad input, missing token, upstream failure, limits, non-image and
  oversized answers, and that neither the token nor the position appears in a response or a log line.
- `tests/editor-api.test.mjs`: URL builders and strict parsing of the answer. `tests/editor-strings.test.mjs` covers en/de.
- `tests/test_editor_myhouse.py` (GPU runners only): stubbed API; pick a colour from a photo, credit and link, no
  coverage, service error, a late answer after switching houses, own photo still works.

## Not verified

Web access was denied in this run and no token was available, so these are assumptions: Mapillary's terms for client
tokens, its rate limits, whether its image host sends CORS headers, and coverage of residential streets. Before
planning, a maintainer with the token should look up a handful of real houses to see whether coverage is worth it.
