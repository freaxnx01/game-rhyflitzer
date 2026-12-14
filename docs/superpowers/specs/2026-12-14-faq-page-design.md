# FAQ page at rhyflitzer.ch/faq (#2068) — design

## Why

Journalists (the NFZ sent six questions) and first-time players ask the same things again and again. A static,
bilingual FAQ answers them without starting the game and gives press mails a link to point at.

## Design

- **One static file `faq/index.html`**, served at `rhyflitzer.ch/faq/` like `presse/` and `nfz/` (GitHub Pages
  serves the folder index). No build step, no framework, no new dependency.
- **Styling copied from `presse/index.html`** (same dark page, `#ffc61a` accents, Barlow Condensed stack), so the two
  pages read as one site. Questions are native `<details>/<summary>` blocks, grouped under four `<h2>`s (Playing,
  World, Project, Press and schools). No JS needed to open or close them.
- **Two languages in one file.** Each question exists twice: a `<section lang="de">` and a `<section lang="en">`.
  A tiny inline script picks the language like the game does (`localStorage` key `gg-lang`, else `navigator.language`
  starting with `de`), sets `data-lang` on `<html>`, and CSS hides the other section. Without JS both are shown, German
  first, so crawlers and no-JS readers get everything. A visible DE / EN switch (two links, no storage write needed)
  lets a reader override.
- **Own text.** The Blocks FAQ (blocks.manifold3d.ch) only inspired the structure; nothing is copied.
- **Questions** (the issue's list; each answer is 1–3 sentences, facts only, every claim checked against the repo):
  - Playing: cost (free, no account, no ads), requirements (modern browser, phones work, WebGL/GPU), stutter on weak
    devices (settings, close tabs, desktop GPU), progress saved (browser `localStorage` on this device only: chosen
    car, hideout found, settings; no account, clearing site data resets it).
  - World: data origin (OSM, swisstopo, LGL Baden-Württemberg, cantonal Aargau parcels and more; link to the About
    dialog's Data sources tab and to `docs/13-data-sources-by-country.md`), is my house in it (buildings come from OSM
    and swisstopo, the 3D model is generic, heights measured where available; search by jumping to an address), report
    an error (mail to kontakt@rhyflitzer.ch or a GitHub issue), which places exist (Hochrhein: Sisseln, Sisslerfeld,
    Stein, Bad Säckingen and surroundings; Ehrendingen; worlds built in the region editor) and more to follow.
  - Project: who (Andreas Imboden, Sisseln, with his daughter), how built with AI agents (links to the About dialog's
    "How it is built" tab: `ai-instructions`, `agent-workflow` repos), open source (code MIT, link to
    `LICENSE.md`; geodata keeps its own licences; some third-party models are CC BY), pictures and videos (press kit
    says free for coverage of the game; link `/presse/`).
  - Press and schools: contact kontakt@rhyflitzer.ch, press images at `/presse/`, geography lessons (free to use in
    class, link the data sources, contact for questions).
- **Links in.** `presse/index.html` gets a FAQ link in its "Kurz" list; the About dialog's Links grid (the *Game* tab)
  gets a fourth card "FAQ" next to Inspiration / In the press / Videos, via `ABOUT_LINKS.faq`
  (`https://rhyflitzer.ch/faq/`) and the existing `data-link` loop at `game.js:7433`.
- **Contact address in the page.** The press page already ships the plain `mailto:kontakt@rhyflitzer.ch`, so the FAQ
  does the same. (The game's `about.js` joins it in JS only to keep it from crawlers in the game dialog; the static
  press page does not.)

## Assumptions

- **A1** [high] A single bilingual file, not `faq/` plus `faq/en/`. Rejected: two pages. One file keeps DE and EN
  answers side by side so they cannot drift, and `tests/test_faq_page.py` can compare their question sets.
- **A2** [high] Links to the page use the trailing-slash form `https://rhyflitzer.ch/faq/`. The `presse/` and `nfz/`
  pages are folders with an `index.html` (`presse/index.html`, `nfz/index.html`) and `CNAME` is `rhyflitzer.ch`.
- **A3** [med] Language choice follows `i18n.js:10-12`: a stored `gg-lang` wins, else a `de`-prefixed browser language
  gives German and anything else English. The no-JS view shows German first, like `presse/index.html`.
- **A4** [med] The About dialog gets the new link on the *Game* tab (`aboutpanel-game`, `index.html:944-952`) as a
  fourth card. Rejected: a footer link (`index.html:1036`), which is tiny and holds only source and glossary.
- **A5** [low] "Is my house in it?" is answered generally (buildings from OSM and swisstopo, only the Hochrhein and
  Ehrendingen regions, the region editor for other places) with no claim about a specific house. The answer text is
  the agent's wording; the owner may want to adjust the tone.
- **A6** [low] The wording of "stutters on my device" tips (lower the settings, close other tabs, prefer a device with
  a GPU) is generic; the repo has no documented minimum hardware. The answer states none.
- **A7** [med] Licence of pictures and videos: repeats the press page's own statement (free to use for coverage of the
  game) and adds "otherwise ask". No new licence is granted. `README.md:121` says hand-made assets' licence is "to be
  decided", so the answer must not say CC0 or MIT for them.
- **A8** [high] No JS test of the language switch beyond a Playwright smoke check; the page is static.

## Consequences

- `ABOUT_LINKS` grows by one key (`faq`), so `tests/about.test.mjs:7`'s exact key list must be updated.
- `strings.js` gets `aboutLinkFaq` and `aboutFaq` in both languages (en block near `strings.js:698`, de block near
  `strings.js:1812`).
- The new page is indexable by search engines; there is no `robots.txt`/sitemap in the repo, so nothing to update.
- Visit counting: `faq/` has no Umami script (like `presse/`); it will not appear in the game's statistics.

## Out of scope

Screenshots in the FAQ, a search box, a contact form, per-question deep links beyond native `<details id>` anchors,
changing the press page beyond one link.
