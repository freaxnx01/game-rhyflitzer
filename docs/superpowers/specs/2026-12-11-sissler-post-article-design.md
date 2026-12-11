# Sissler Post article on Sisseln 1952 and „Sisslerfeld morgen" — design (#1310)

## Intent

A piece for the **Sissler Post**, the village paper of Sisseln, that tells local readers about the game through
the two features most tied to their own village: the **1952 time layer** (#530, <kbd>Ctrl</kbd>+<kbd>Y</kbd>) and
the future mode **„Sisslerfeld morgen"** (#582). The NFZ article (2026-11-19, linked on `presse/index.html`) reached
the region; this one aims at the village itself, where "what did my street look like" and "what is planned on the
Sisslerfeld" are the hooks.

## Goals

- A ready-to-submit German article draft in the repo that the author (Andreas Imboden) can send to the Sissler Post
  editors with at most light edits.
- A short link `rhyflitzer.ch/sisslerpost` that is easy to type from print and counts the visits as coming from the
  Sissler Post in Umami, exactly like `/nfz/` does for the NFZ (`nfz/index.html:9-11`).
- A short list of suggested images, so the editors have something to print.

## Non-goals

- Submitting the article. Sending it to the paper is an outward-facing step the author does by hand.
- Listing the article under „In den Medien" on `presse/index.html` — that happens only once it is published.
- New gallery motifs in `docs/gallery/shots.json`: it holds 17 of the allowed 8–18 motifs (`scripts/shots.py:46`), and
  `scripts/shots.py` has no field for the 1952 or future state.
- Any game change.

## Anti-goals

- Claims the game does not back up. Every feature the article names must be in `CHANGELOG.md` or the code.
- Marketing tone that would read as an advert in a village paper; it should read as a neighbour telling about a hobby
  project.

## Approaches

1. **Article draft + short link (chosen).** A Markdown draft under `docs/marketing/` plus `/sisslerpost/` mirroring
   `/nfz/`. Cheap, testable, matches what was done for the NFZ (#676).
2. Draft only, no short link. Simpler, but then visits from the paper are indistinguishable from others, which the
   NFZ precedent shows the author wants.
3. Draft + short link + new press images of 1952 and the future mode via `scripts/shots.py`. Needs a new shots field
   and breaks the 18-motif cap; the images are better taken by hand at the time of submission, as the
   `docs/gallery/spieler/` shots were.

## Design

- `docs/marketing/2026-12-sissler-post-artikel.md`: German, real umlauts, `ss` not `ß` (Swiss), readers addressed
  with „Sie". Title, lead, body, a „Selber ausprobieren" box, author line, image suggestions.
  Length about 2500–3500 characters of body text.
  Content, sourced from `CHANGELOG.md`:
  - what the game is (the „Kurz" block of `presse/index.html`), free in the browser, also on the phone;
  - **1952**: <kbd>Ctrl</kbd>+<kbd>Y</kbd> on a keyboard switches Sisseln back to around 1952 — houses built later
    vanish (federal building register), lost houses come back (1946 aerial photo, Siegfriedkarte), the Sisslerfeld is
    farmland again without DSM chimney and water tower, the Südspange, motorway and Fridolinsbrücke are gone;
    a second press brings today back;
  - **„Sisslerfeld morgen"**: on the start screen in the Hochrhein region, a guided drive to the finished
    Südspange and the imagined Bachem halls, with the planned Rhine crossings and the Seilbahn ride across the
    Rhine; clearly labelled as imagined/planned, not decided;
  - how to play: `rhyflitzer.ch/sisslerpost`;
  - contact: `kontakt@rhyflitzer.ch`; image credit line as on `presse/index.html`.
- `sisslerpost/index.html`: copy of `nfz/index.html` with `utm_source=sisslerpost`, `utm_medium=artikel`.
- `tests/test_short_links.py`: a test for the new link, same shape as the NFZ test; `tests/test-map.json` maps the
  new file to it.
- `tests/test_sissler_post_article.py`: a fast test that the draft exists and names the short link, so the printed
  URL and the redirect cannot drift apart.
- `CHANGELOG.md`: one `[Unreleased]` entry for the short link, as the NFZ link had.

## Left to the builder

Wording of the article within the facts above; which existing press images to suggest (e.g. `dampflok-sisseln`,
`felder-luftbild`) plus a note that a 1952 and a „Sisslerfeld morgen" screenshot are to be taken by hand.
