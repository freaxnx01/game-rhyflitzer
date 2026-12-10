# Outreach kit: swisstopo, heise, browser game portals (#1173)

## Intent

The NFZ article (19 Nov 2026, listed on `presse/index.html`) was the first coverage. The
next step is to tell more people about the game: swisstopo, heise and browser game portals.
The owner sends every message and every portal submission. The repo supplies everything
those messages need, so sending them is copy, paste and check.

## Goals

- One document, `docs/14-outreach.md`, holding the whole kit:
  - a per-target table: target, channel, language, utm link, licence verdict, status;
  - a pitch text for each target, German and English where the target reads both;
  - the screenshots to attach, picked from what `presse/index.html` already offers;
  - the licence check against portals that run ads.
- One **utm link per channel**, in the existing pattern (`nfz/index.html:10`:
  `?utm_source=nfz&utm_medium=artikel`), so Umami's `utm_source` breakdown
  (`analytics.js:5`, `analytics.js:40`) shows what each channel brings.
- A row in the existing tracker style (`docs/07-brands-and-permissions.md`), so the status
  of each target (draft / sent / answered / listed / declined) is kept in one place.

## Non-goals

- Sending anything. No mail, no portal account, no upload. That is the owner's step.
- New redirect pages like `/nfz/`. A full utm link works in a mail or a submission form.
  A short link can come later for a target that prints it (a magazine).
- Portal SDKs (CrazyGames, Poki), ads, monetisation, an itch.io build zip.
- Changing the game or the press page.

## Anti-goals

- A pitch that reads like marketing copy. The pitch is short, personal and factual:
  a private, non-commercial game about real places, built from open Swiss geodata,
  made with a child.
- A portal listing that breaks the CC BY-NC-SA 4.0 licence of three car models.

## Constraints

- **Licence.** Three car models are CC BY-NC-SA 4.0 (`README.md:130`, `:136`, `:138`:
  Hatchback, Rhy Bubble, Rhy Coupé). `README.md:130`: "the game must stay
  non-commercial (no paid release, no paid downloads)". The NC term forbids use
  "primarily intended for or directed towards commercial advantage or monetary
  compensation". Uploading the game's files to a portal that earns from ads around or in
  the game, or shares ad revenue, hands NC assets to a commercial use. Linking to
  `rhyflitzer.ch` does not.
- **Mail style** (owner's rules): German with real umlauts; formal `Sie` for swisstopo and
  heise, capitalised; no em dash in mail texts (plain hyphen); open with a `TL;DR:`
  paragraph, keep it under a screen; list what is asked of the recipient.
- **Data facts** in the pitch match `docs/02-data-sources.md` and `CREDITS.md`
  (swissALTI3D, swissBUILDINGS3D, SWISSIMAGE, Siegfried map). Attribution wording as in
  `CREDITS.md`.
- Personal details only as already published on `presse/index.html` (name, village,
  contact address `kontakt@rhyflitzer.ch`).

## Approaches

1. **Docs-only kit in one file (chosen).** `docs/14-outreach.md` next to
   `07-brands-and-permissions.md`, same numbered-doc convention. Cheap, reviewable,
   the owner reads one file.
2. **Kit plus redirect pages per channel** (`/swisstopo/`, `/heise/`, like `/nfz/`).
   Nicer links, but they are new public URLs, only worth it for print. Rejected for now.
3. **Kit as a section of `presse/index.html`.** Public, but pitch drafts and the licence
   verdict are internal notes, not press material. Rejected.

## Design

### Targets and utm tags

`utm_medium` names the kind of channel, `utm_source` the channel, lowercase, no dots:

| Target | utm_source | utm_medium | Language | Channel |
|---|---|---|---|---|
| swisstopo (showcase / social) | `swisstopo` | `geodaten` | de | public contact of swisstopo; the doc names it as "verify before sending" if the agent cannot confirm the address |
| heise online (news tip) | `heise` | `artikel` | de | heise tip form / redaktion address, same rule |
| heise Download | `heise-download` | `katalog` | de | software submission form, same rule; check browser games are accepted at all |
| itch.io | `itchio` | `portal` | en | own project page, "external link / no payments" |
| Newgrounds | `newgrounds` | `portal` | en | link post only (see licence) |
| CrazyGames | `crazygames` | `portal` | en | listed as blocked by licence (see below) |
| Poki | `poki` | `portal` | en | listed as blocked by licence |
| GamesHub | `gameshub` | `portal` | en | identify which site is meant; verdict "unknown" until then |

Link form: `https://rhyflitzer.ch/?utm_source=<source>&utm_medium=<medium>`.

### Licence verdict per portal

- **Allowed: link-out only.** The listing points at `rhyflitzer.ch`; no game files are
  uploaded or embedded by the portal. itch.io (payments off, no donations), Newgrounds
  link post, heise Download catalogue entry (link).
- **Blocked:** ad-revenue portals that host the build or require their SDK and revenue
  share (CrazyGames, Poki). Unblocking needs either the three NC cars removed from the
  hosted build or written permission from the model authors. Out of scope here.
- **Unknown:** GamesHub until the site is identified.
- Each verdict carries one line of reason and the "not legal advice" note that
  `07-brands-and-permissions.md` already uses.

### Pitches

- swisstopo (de): which of their open datasets the game uses and for what. The Siegfried
  map and SWISSIMAGE HIST 1946 are a tracing reference only, no imagery is shipped
  (`CREDITS.md:3`); the pitch must say so and must not claim the map is shown in the game.
  Ask whether it fits their showcase or social channels.
- heise (de): news tip: a free 3D browser game built from open swisstopo data, playable on
  a phone, private project with a child; link and press page.
- Portals (en): one short store blurb (≤ 300 characters) plus a longer description
  (≤ 1200 characters), shared by all portal targets.

### Screenshots

Per target 2-3 images by file name from `docs/gallery/` as listed on
`presse/index.html` ("Aus dem Spiel" first, then the aerial shots). swisstopo gets the
shots where terrain and buildings carry the picture (aerial / Holzbrücke views).

## Left to the builder

- Exact wording of the pitches within the constraints above.
- Which gallery images to pick.
- Whether to add a one-line pointer to the new doc from `docs/07-brands-and-permissions.md`.
