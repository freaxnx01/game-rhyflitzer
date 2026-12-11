# Sissler Post article Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A ready-to-submit German article draft for the Sissler Post about Sisseln 1952 and „Sisslerfeld morgen", plus the short link `rhyflitzer.ch/sisslerpost` that counts readers' visits in Umami.

**Architecture:** The short link is a static redirect page copied from `nfz/index.html` with its own UTM source. The article is a Markdown file under `docs/marketing/`; a fast pytest keeps the printed URL in the article and the redirect page in sync.

**Tech Stack:** Static HTML, Markdown, pytest, Playwright (existing short-link test).

**Spec:** `docs/superpowers/specs/2026-12-11-sissler-post-article-design.md`

## Global Constraints

- The article is German with real umlauts (`ä ö ü`), `ss` instead of `ß`, readers addressed with „Sie".
- Every feature the article names must be backed by `CHANGELOG.md` or the code; „Sisslerfeld morgen" is described as imagined/planned, never as decided.
- Short link: path `/sisslerpost/`, target `../?utm_source=sisslerpost&utm_medium=artikel` (same shape as `nfz/index.html:9-11`).
- Printed URL in the article: `rhyflitzer.ch/sisslerpost`.
- No game code changes; no new motifs in `docs/gallery/shots.json`; `presse/index.html` is not touched (the article is not published yet).
- CHANGELOG entry timestamp: `TZ=Europe/Zurich date '+%F %H:%M'`; bold 1–3 keywords.

## Review Focus

- A reader types the URL with a trailing hash or without the trailing slash: `/sisslerpost` must still land on the game — GitHub Pages redirects the bare path to `/sisslerpost/`, and the page forwards `location.hash` like `/nfz/` does (kept by copying it).
- The article mentions <kbd>Ctrl</kbd>+<kbd>Y</kbd>, but many village readers play on a phone: the article must say the 1952 switch needs a keyboard (covered by the article test in Task 2).
- The future mode is only on the start screen of the Hochrhein region: the article must name where to find it (covered by the article test in Task 2).

---

### Task 1: Short link /sisslerpost/

**Files:** `sisslerpost/index.html`, `tests/test_short_links.py`, `tests/test-map.json`, `CHANGELOG.md`

**Interfaces:**
- Produces: the URL path `/sisslerpost/` → `/?utm_source=sisslerpost&utm_medium=artikel`, used by Task 2's article text.

- [ ] **Step 1: Write the failing test** in `tests/test_short_links.py`, next to the NFZ test and reusing its `STUB` and route pattern:

```python
def test_sisslerpost_short_link_forwards_to_the_game_with_utm_tags(server):
    with sync_playwright() as p:
        b = p.chromium.launch()
        page = b.new_page()
        page.route(lambda url: url.startswith(server) and urlsplit(url).path == "/",
                   lambda r: r.fulfill(status=200, content_type="text/html", body=STUB))
        page.goto(f"{server}/sisslerpost/")
        page.wait_for_function("() => document.title === 'landed'", timeout=30000)
        assert page.url == f"{server}/?utm_source=sisslerpost&utm_medium=artikel"
        b.close()
```

- [ ] **Step 2: Run it (foreground) and see it fail**

Run: `pytest tests/test_short_links.py -k sisslerpost -v`
Expected: FAIL (404 page never gets the title `landed`, timeout).

- [ ] **Step 3: Create `sisslerpost/index.html`** as a copy of `nfz/index.html` with `nfz` → `sisslerpost` in both UTM URLs and the comment rewritten for the Sissler Post article (village paper of Sisseln, #1310).

- [ ] **Step 4: Map the file** — add `"sisslerpost/index.html": ["test_short_links.py"],` to `tests/test-map.json` next to the `nfz/index.html` entry.

- [ ] **Step 5: Run the short-link tests (foreground)**

Run: `pytest tests/test_short_links.py -v`
Expected: both tests PASS.

- [ ] **Step 6: CHANGELOG** — under `[Unreleased]`, newest first, e.g.:
`- \`<timestamp>\` Short link **rhyflitzer.ch/sisslerpost** for the article in the **Sissler Post**: easy to type from the village paper, it opens the game and the visit counts as coming from the Sissler Post in the anonymous stats.`

- [ ] **Step 7: Commit**

```bash
git add sisslerpost/index.html tests/test_short_links.py tests/test-map.json CHANGELOG.md
git commit -m "feat(site): short link /sisslerpost for the Sissler Post article (#1310)"
```

### Task 2: Article draft

**Files:** `docs/marketing/2026-12-sissler-post-artikel.md`, `tests/test_sissler_post_article.py`, `tests/test-map.json`

**Interfaces:**
- Consumes: the printed URL `rhyflitzer.ch/sisslerpost` from Task 1.

- [ ] **Step 1: Write the failing test** `tests/test_sissler_post_article.py` (fast, no browser):

```python
"""#1310: the Sissler Post article draft names the short link that exists, and tells phone readers what needs a keyboard."""
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ARTICLE = ROOT / "docs" / "marketing" / "2026-12-sissler-post-artikel.md"


def test_article_prints_the_short_link_that_exists():
    text = ARTICLE.read_text(encoding="utf-8")
    assert "rhyflitzer.ch/sisslerpost" in text
    assert (ROOT / "sisslerpost" / "index.html").is_file()


def test_article_covers_1952_and_the_future_mode():
    text = ARTICLE.read_text(encoding="utf-8")
    assert "1952" in text and "Sisslerfeld morgen" in text
    assert "Ctrl" in text and "Tastatur" in text      # the switch needs a keyboard
    assert "Hochrhein" in text                         # where the future mode is offered


def test_article_uses_swiss_spelling():
    text = ARTICLE.read_text(encoding="utf-8")
    assert "ß" not in text
    assert not any(w in text for w in ("Haeuser", "fuer", "Bruecke", "ueber"))
```

- [ ] **Step 2: Run it and see it fail**

Run: `pytest tests/test_sissler_post_article.py -v`
Expected: FAIL with `FileNotFoundError`.

- [ ] **Step 3: Write the article** `docs/marketing/2026-12-sissler-post-artikel.md`. Structure: a short header note (draft for the Sissler Post, #1310, to be sent by the author, not yet published); title; lead (2–3 sentences); body ~2500–3500 characters; box „Selber ausprobieren" (`rhyflitzer.ch/sisslerpost`, free, in the browser, also on the phone; 1952 with <kbd>Ctrl</kbd>+<kbd>Y</kbd> on a keyboard; „Sisslerfeld morgen" on the start screen in the Hochrhein region); author line (Andreas Imboden, Sisseln, with his daughter; `kontakt@rhyflitzer.ch`); image suggestions (existing `docs/gallery/dampflok-sisseln-3840.jpg`, `docs/gallery/felder-luftbild-3840.jpg`, plus two to be taken by hand: Sisseln in 1952, and the Südspange in „Sisslerfeld morgen"); credit line copied from `presse/index.html` („Bildnachweis"). Facts only from `CHANGELOG.md` entries for 1952 (houses gone per the federal building register, lost houses back from the 1946 aerial photo and the Siegfriedkarte, Sisslerfeld as farmland without DSM chimney and water tower, no Südspange/motorway/Fridolinsbrücke, no Postauto stops) and for „Sisslerfeld morgen" (guided drive to the finished Südspange and the imagined Bachem halls, the planned Rhine crossings, the Seilbahn across the Rhine; no clock, no score). Tone: a neighbour telling about a hobby project, not an advert.

- [ ] **Step 4: Map the file** — add `"docs/marketing/2026-12-sissler-post-artikel.md": ["test_sissler_post_article.py"],` to `tests/test-map.json`.

- [ ] **Step 5: Run the tests**

Run: `pytest tests/test_sissler_post_article.py tests/test_short_links.py -v`
Expected: all PASS.

- [ ] **Step 6: Commit**

```bash
git add docs/marketing/2026-12-sissler-post-artikel.md tests/test_sissler_post_article.py tests/test-map.json
git commit -m "docs(marketing): Sissler Post article draft on Sisseln 1952 and the future mode (#1310)"
```
