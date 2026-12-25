"""Keeps a plain-text version of the theses and check-ins inside index.html.

The page draws its theses with JavaScript from content/theses.json. Search engines, AI assistants reading a link, and
readers with JavaScript switched off would see none of them, so this writes the same content into the page's HTML, between
the marked places. In a normal browser the page's own script replaces it before anyone sees it.

update.py runs this at the start of every update, so an edit to content/theses.json, content/checkins.json or
portfolio/ reaches the text within a couple of hours. By hand:  python scripts/text_version.py
Do not edit the text between the markers in index.html: it is written over. If the markers are not there, nothing happens.
"""
import csv
import json
import re
from datetime import date
from html import escape
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PAGE = ROOT / "index.html"
PLACES = ("theses", "check-ins")


def t(s):
    return escape(str(s), quote=False)


def paragraphs(text):
    return "\n".join(f"<p>{t(p.strip())}</p>" for p in re.split(r"\n\s*\n", str(text or "")) if p.strip())


def nice(iso):
    d = date.fromisoformat(iso)
    return f"{d:%B} {d.day}, {d.year}"


def rows(path):
    try:
        with open(ROOT / path, encoding="utf-8", newline="") as f:
            return list(csv.DictReader(f))
    except OSError:
        return []


def short(name):
    return re.sub(r"\s*\(.*\)", "", name).strip()


def theses():
    content = json.loads((ROOT / "content" / "theses.json").read_text(encoding="utf-8"))
    holdings, trades = rows("portfolio/holdings.csv"), rows("portfolio/trades.csv")
    sold = {r["symbol"] for r in trades if r["action"].strip().lower() == "sell" and not (r.get("share") or "").strip()}
    bought = {r["symbol"] for r in trades if r["action"].strip().lower() == "buy"}
    order = list(dict.fromkeys([h["thesis"] for h in holdings] + list(content)))
    out = ["<p>Each thesis below has its idea in short, the full write-up and its sources. The portfolio's current value and "
           "returns are drawn by the page's script; the figures behind them are in data/latest.json and data/performance.csv.</p>"]
    for name in order:
        c = content.get(name) or {}
        mine = [h for h in holdings if h["thesis"] == name]
        out.append(f"<h3>{t(name)}</h3>")
        if mine:
            weight = round(sum(float(h["weight"] or 0) for h in mine), 1)
            held = [h for h in mine if h["symbol"] not in sold and (float(h["weight"] or 0) > 0 or h["symbol"] in bought)]
            out.append(f"<p>Starting weight: {weight:g}% of the portfolio. Companies held: "
                       f"{t(', '.join(short(h['name']) for h in held))}.</p>")
        ideas = [x if isinstance(x, dict) else {"text": x} for x in c.get("tldr") or []]
        ideas = [x for x in ideas if x.get("text")]
        if ideas:
            out.append("<h4>The idea</h4>")
            out += [f"<p>{t(x['label']) + ': ' if x.get('label') else ''}{t(x['text'])}</p>" for x in ideas]
        if c.get("summary"):
            out += ["<h4>Write-up</h4>", paragraphs(c["summary"])]
        changes = [x for x in c.get("changes") or [] if x and x.get("date")]
        if changes:
            out.append("<h4>Changes in holdings</h4>")
            out += [f"<p>{nice(x['date'])}: {t(x.get('text') or '')}</p>" for x in sorted(changes, key=lambda x: x["date"], reverse=True)]
        sources = [x if isinstance(x, dict) else {"text": x} for x in c.get("sources") or []]
        sources = [x for x in sources if x.get("text")]
        if sources:
            out += ["<h4>Sources</h4>", "<ul>"] + [f"<li>{t(x['text'])}</li>" for x in sources] + ["</ul>"]
    return "\n".join(out)


def checkins():
    items = json.loads((ROOT / "content" / "checkins.json").read_text(encoding="utf-8"))
    out = []
    for x in sorted((x for x in items if x and x.get("date")), key=lambda x: x["date"], reverse=True):
        out.append(f"<h3>{nice(x['date'])}</h3>")
        out.append(paragraphs(x.get("text")) or "<p>Coming soon.</p>")
    return "\n".join(out)


def write():
    page = new = PAGE.read_text(encoding="utf-8")
    for place, build in zip(PLACES, (theses, checkins)):
        start, end = f"<!-- {place} as text: start -->", f"<!-- {place} as text: end -->"
        if new.count(start) != 1 or new.count(end) != 1:
            print(f"Text version: index.html has no place marked for the {place}; left as it is.")
            continue
        body = f'{start}\n<div class="no-js text-version">\n{build()}\n</div>\n{end}'
        new = new[:new.index(start)] + body + new[new.index(end) + len(end):]
    if new == page:
        print("Text version of the theses: already up to date")
        return False
    PAGE.write_text(new, encoding="utf-8")
    print("Text version of the theses: updated in index.html")
    return True


if __name__ == "__main__":
    write()
