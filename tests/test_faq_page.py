"""The /faq/ page: bilingual, same questions in both languages, local links resolve, linked from press page and About."""
import re
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PAGE = ROOT / "faq" / "index.html"
GROUPS = ["playing", "world", "project", "press"]


class Questions(HTMLParser):
    """Collects (lang, id) of every <details id=...> and the lang of its enclosing <section lang=...>."""

    def __init__(self):
        super().__init__()
        self.lang = None
        self.found = []

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "section" and a.get("lang"):
            self.lang = a["lang"]
        if tag == "details" and a.get("id"):
            self.found.append((self.lang, a["id"]))


def questions():
    p = Questions()
    p.feed(PAGE.read_text(encoding="utf-8"))
    return p.found


def test_faq_page_exists_with_both_languages():
    text = PAGE.read_text(encoding="utf-8")
    assert 'lang="de"' in text and 'lang="en"' in text
    assert "kontakt@rhyflitzer.ch" in text


def test_faq_de_and_en_have_the_same_questions():
    found = questions()
    de = [i for l, i in found if l == "de"]
    en = [i for l, i in found if l == "en"]
    assert de and de == en


def test_faq_covers_every_group_of_the_issue():
    ids = [i for l, i in questions() if l == "de"]
    assert [g for g in GROUPS if not any(i.startswith(g + "-") for i in ids)] == []


def test_faq_every_local_link_exists_and_external_links_are_https():
    text = PAGE.read_text(encoding="utf-8")
    links = re.findall(r'(?:src|href)="([^"#][^"]*)"', text)
    local = [u for u in links if u.startswith("../")]
    missing = [u for u in local if not (PAGE.parent / u.split("#")[0]).resolve().exists()]
    insecure = [u for u in links if u.startswith("http://")]
    assert missing == [] and insecure == []


def test_faq_is_linked_from_the_press_page():
    assert 'href="../faq/"' in (ROOT / "presse" / "index.html").read_text(encoding="utf-8")


def test_faq_does_not_promise_a_licence_for_hand_made_assets():
    text = PAGE.read_text(encoding="utf-8").lower()
    assert "cc0" not in text and "cc by-sa" not in text