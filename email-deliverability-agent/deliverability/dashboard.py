"""Writes data/dashboard.html, a page you can open in any browser."""
from html import escape

from .audit import overall
from .store import now

STYLE = """
:root{color-scheme:light dark;--bg:#f6f7f9;--card:#fff;--ink:#1c2430;--dim:#5b6675;--line:#dfe3e8;
--pass:#17734a;--warn:#8a5a00;--fail:#b3261e;--unknown:#5b6675}
@media(prefers-color-scheme:dark){:root{--bg:#14181e;--card:#1d232b;--ink:#e8ebef;--dim:#9aa5b3;--line:#323a45;
--pass:#5fce9a;--warn:#e8b450;--fail:#ff8a80;--unknown:#9aa5b3}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 system-ui,sans-serif}
main{max-width:1000px;margin:auto;padding:32px 20px}h1{font-size:1.6rem;margin:0}h2{font-size:1.15rem;margin:36px 0 12px}
.dim{color:var(--dim)}.stats{display:flex;gap:32px;margin:24px 0;flex-wrap:wrap}.stats b{display:block;font-size:2rem;line-height:1.2}
article{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:18px 20px;margin-bottom:14px}
h3{margin:0;font-size:1.05rem}ul{list-style:none;margin:10px 0 0;padding:0}li{padding:8px 0;border-top:1px solid var(--line)}
code{overflow-wrap:anywhere;font-size:.85rem}.pass{color:var(--pass)}.warn{color:var(--warn)}.fail{color:var(--fail)}.unknown{color:var(--unknown)}
"""
WORD = {"pass": "OK", "warn": "Improve", "fail": "Fix", "unknown": "Not checked"}


def render(store):
    domains, audits, changes = (store.load(n) for n in ("domains", "audits", "changes"))
    e = lambda value: escape(str(value))
    cards, counts = [], {}
    for domain, info in sorted(domains.items()):
        result = audits.get(domain)
        state = overall(result["findings"]) if result else "Not audited yet"
        counts[state] = counts.get(state, 0) + 1
        items = "".join(
            f'<li><strong class="{e(f["status"])}">{WORD[f["status"]]}</strong> {e(f["check"])}: {e(f["title"])}'
            + (f'<br><code class="dim">{e(f["detail"])}</code>' if f["detail"] else "")
            + (f'<br><span class="dim">{e(f["fix"])}</span>' if f["fix"] else "") + "</li>"
            for f in (result or {"findings": []})["findings"])
        checked = f' · checked {e(result["checked_at"])}' if result else ""
        client = f'{e(info["client"])} · ' if info.get("client") else ""
        cards.append(f'<article><h3>{e(domain)}</h3><div class="dim">{client}{e(state)}{checked}</div><ul>{items}</ul></article>')
    waiting = [c for c in changes.values() if c["status"] not in ("verified", "rejected")]
    queue = "".join(
        f'<article><h3>{e(c["kind"])} · {e(c["domain"])}</h3><div class="dim">{e(c["id"])} · {e(c["status"])} · {e(c["risk"])} risk</div>'
        f'<p>{e(c["reason"])}</p><code>Now: {e(c["old"] or "(nothing)")}</code><br><code>New: {e(c["new"] or "(deleted)")}</code></article>'
        for c in waiting) or '<p class="dim">Nothing is waiting.</p>'
    log = "".join(f'<li>{e(a["event"].capitalize())}: {e(a.get("domain", ""))} <span class="dim">{e(a["at"])}</span></li>'
                  for a in store.activity()) or '<li class="dim">No activity yet.</li>'
    healthy = counts.get("Healthy", 0)
    page = (f'<!DOCTYPE html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">'
            f'<title>Deliverability dashboard</title><style>{STYLE}</style><main><h1>Deliverability dashboard</h1>'
            f'<div class="dim">Updated {e(now())}</div><div class="stats"><div><b>{len(domains)}</b>Domains</div>'
            f'<div><b class="pass">{healthy}</b>Healthy</div><div><b class="fail">{len(domains) - healthy}</b>Not healthy yet</div>'
            f'<div><b>{len(waiting)}</b>Open changes</div></div>'
            f'<h2>Open changes</h2>{queue}<h2>Domains</h2>{"".join(cards) or "<p>No domains added yet.</p>"}'
            f'<h2>Activity</h2><ul>{log}</ul></main></html>')
    path = store.root / "dashboard.html"
    path.write_text(page, "utf-8")
    return path
