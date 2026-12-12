(function () {
  "use strict";

  var STRINGS = {
    de: {
      title: "Neuigkeiten",
      close: "Schliessen",
      none: "Keine Release-Notes verfügbar.",
      fresh: "NEU"
    },
    en: {
      title: "What's new",
      close: "Close",
      none: "No release notes available.",
      fresh: "NEW"
    }
  };

  var PANEL_ID = "gg-release-notes";
  var DEFAULT_URL = "release-notes.json";

  // Open-panel state. `url` is what the current panel was opened with, so a
  // late-arriving fetch for a panel the player already closed (or reopened
  // against another game's notes) is dropped instead of rendered.
  var panel = null;
  var dialogBody = null;
  var heading = null;
  var closeBtn = null;
  var shown = { url: null, data: null, seen: null };

  function lang() {
    return STRINGS[window.GG_LANG] ? window.GG_LANG : "en";
  }

  function t(key) {
    return STRINGS[lang()][key];
  }

  // Entries written before the bilingual rule only have one language; fall
  // back rather than render an empty bullet.
  function pick(entry) {
    return entry[lang()] || entry.en || entry.de || "";
  }

  // Numeric X.Y.Z compare, pre-release suffix ignored: "0.4.0" > "0.3.9".
  function newer(a, b) {
    var pa = String(a).split("-")[0].split(".");
    var pb = String(b).split("-")[0].split(".");
    for (var i = 0; i < 3; i++) {
      var na = parseInt(pa[i], 10) || 0;
      var nb = parseInt(pb[i], 10) || 0;
      if (na !== nb) return na > nb;
    }
    return false;
  }

  // Escape everything first, then turn only the changelog's own markup back
  // into elements. Never `innerHTML` of raw release text.
  function render(text) {
    return String(text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;")
      .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/&lt;kbd&gt;(.+?)&lt;\/kbd&gt;/g, "<kbd>$1</kbd>");
  }

  // Per notes file, not one shared key: every game-* repo is served from the
  // same github.freaxnx01.ch origin and one repo may ship two games.
  function seenKey(url) {
    return "gg-notes-seen:" + new URL(url, location.href).href;
  }

  function readSeen(url) {
    try {
      return localStorage.getItem(seenKey(url));
    } catch (e) {
      return null;
    }
  }

  function writeSeen(url, version) {
    try {
      localStorage.setItem(seenKey(url), version);
    } catch (e) {}
  }

  function el(tag, css) {
    var node = document.createElement(tag);
    if (css) node.style.cssText = css;
    return node;
  }

  function labels() {
    heading.textContent = t("title");
    closeBtn.textContent = t("close");
    closeBtn.setAttribute("aria-label", t("close"));
  }

  function fill() {
    dialogBody.textContent = "";

    var releases = (shown.data && shown.data.releases) || [];
    if (!releases.length) {
      var note = el("p", "margin:0;color:#c6cbd9");
      note.textContent = t("none");
      dialogBody.appendChild(note);
      return;
    }

    for (var i = 0; i < releases.length; i++) {
      var rel = releases[i];
      // Nothing stored yet (first visit) marks only the newest release, so a
      // first-time player does not get every release flagged as new.
      var fresh = shown.seen ? newer(rel.version, shown.seen) : i === 0;

      var head = el("h3", "margin:1.2em 0 .4em;font-size:1em;color:#8fd8e8");
      if (i === 0) head.style.marginTop = "0";
      head.textContent = "v" + rel.version + (rel.date ? " - " + rel.date : "");
      if (fresh) {
        var badge = el(
          "span",
          "margin-left:.6em;padding:.1em .45em;border-radius:3px;background:#8fd8e8;color:#10131a;font-size:.72em;letter-spacing:.06em"
        );
        badge.textContent = t("fresh");
        head.appendChild(badge);
      }
      dialogBody.appendChild(head);

      var list = el("ul", "margin:0;padding-left:1.2em");
      var entries = rel.entries || [];
      for (var j = 0; j < entries.length; j++) {
        var item = el("li", "margin:.35em 0;line-height:1.45");
        if (entries[j].time) {
          var time = el("span", "color:#8a90a2;margin-right:.4em");
          time.textContent = entries[j].time;
          item.appendChild(time);
        }
        var text = el("span");
        text.innerHTML = render(pick(entries[j]));
        item.appendChild(text);
        list.appendChild(item);
      }
      dialogBody.appendChild(list);
    }
  }

  function close() {
    if (!panel) return;
    window.removeEventListener("keydown", onKeydown, true);
    if (panel.parentNode) panel.parentNode.removeChild(panel);
    panel = null;
    dialogBody = null;
    heading = null;
    closeBtn = null;
    shown.url = null;
  }

  // Capturing, on window: Esc closes the panel, and no key reaches the game
  // while it is open — a game whose controls are Space/Enter/arrows would
  // otherwise keep playing behind the dialog.
  function onKeydown(e) {
    if (!panel) return;
    if (e.key === "Escape" || e.key === "Esc") close();
    e.stopPropagation();
  }

  function build() {
    panel = el(
      "div",
      "position:fixed;top:0;left:0;right:0;bottom:0;z-index:2147483000;background:rgba(8,10,16,.76);display:flex;align-items:center;justify-content:center;padding:4vmin"
    );
    panel.id = PANEL_ID;
    panel.addEventListener("click", function (e) {
      if (e.target === panel) close();
    });

    var dialog = el(
      "div",
      "box-sizing:border-box;width:100%;max-width:38em;max-height:80vh;overflow:auto;padding:1.3em 1.5em;border:1px solid #5a6072;border-radius:8px;background:#161a24;color:#e6e9f0;font:14px/1.5 system-ui,-apple-system,sans-serif;text-align:left;box-shadow:0 12px 40px rgba(0,0,0,.5)"
    );
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("aria-labelledby", PANEL_ID + "-title");

    var bar = el(
      "div",
      "display:flex;align-items:baseline;justify-content:space-between;gap:1em"
    );
    heading = el("h2", "margin:0;font-size:1.15em;color:#8fd8e8");
    heading.id = PANEL_ID + "-title";
    closeBtn = el(
      "button",
      "background:none;border:1px solid #5a6072;border-radius:4px;padding:.2em .7em;color:#8fd8e8;font:inherit;cursor:pointer"
    );
    closeBtn.type = "button";
    closeBtn.addEventListener("click", close);
    bar.appendChild(heading);
    bar.appendChild(closeBtn);

    dialogBody = el("div", "margin-top:.9em");

    dialog.appendChild(bar);
    dialog.appendChild(dialogBody);
    panel.appendChild(dialog);
    document.body.appendChild(panel);

    window.addEventListener("keydown", onKeydown, true);
    labels();
    closeBtn.focus();
  }

  function open(url) {
    var target = url || DEFAULT_URL;
    close();
    build();
    shown.url = target;
    shown.data = null;
    shown.seen = readSeen(target);

    fetch(target, { cache: "no-cache" })
      .then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      })
      .then(function (data) {
        if (!panel || shown.url !== target) return;
        shown.data = data;
        fill();
        if (data && data.current) writeSeen(target, data.current);
      })
      .catch(function () {
        if (!panel || shown.url !== target) return;
        shown.data = null;
        fill();
      });
  }

  // Delegated on `document`, like i18n.js: in a dc-tool game the version
  // badge lives inside a framework-managed #game-nav whose DOM subtree is
  // recreated periodically, dropping any listener bound to the node itself.
  document.addEventListener("click", function (e) {
    var hit = e.target.closest && e.target.closest("[data-gg-release-notes]");
    if (!hit) return;
    // The badge may keep its CHANGELOG href as a no-JS fallback.
    e.preventDefault();
    open(hit.getAttribute("data-gg-release-notes") || DEFAULT_URL);
    if (typeof hit.blur === "function") hit.blur();
  });

  window.addEventListener("gg-langchange", function () {
    if (!panel) return;
    labels();
    fill();
  });

  window.ggOpenReleaseNotes = open;
})();
