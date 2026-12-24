"""Pre-send checks for an .html template or a received .eml file.

Links are read, never opened: opening them could trigger an unsubscribe.
"""
import ipaddress
import re
from email import policy
from email.parser import BytesParser
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit

from .audit import Finding

SHORTENERS = {"bit.ly", "tinyurl.com", "t.co", "goo.gl", "ow.ly", "is.gd", "buff.ly", "rebrand.ly", "cutt.ly"}
GMAIL_CLIP = 102 * 1024


class _Reader(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links, self.images, self.tags, self.meta = [], [], set(), []
        self.text = []
        self._href = None
        self._link_text = []
        self._skip = 0

    def handle_starttag(self, tag, attrs):
        attrs = {k: v or "" for k, v in attrs}
        if attrs.get("type", "").lower() != "application/ld+json":  # Gmail structured data
            self.tags.add(tag)
        if tag in ("style", "script", "title"):
            self._skip += 1
        elif tag == "a" and attrs.get("href"):
            self._href, self._link_text = attrs["href"].strip(), []
        elif tag == "img":
            self.images.append(attrs)
        elif tag == "meta":
            self.meta.append(attrs.get("name", "").lower())

    def handle_endtag(self, tag):
        if tag in ("style", "script", "title"):
            self._skip = max(0, self._skip - 1)
        elif tag == "a" and self._href is not None:
            self.links.append((self._href, "".join(self._link_text).strip()))
            self._href = None

    def handle_data(self, data):
        if self._skip:
            return
        self.text.append(data)
        if self._href is not None:
            self._link_text.append(data)


def _host(url):
    try:
        return (urlsplit(url).hostname or "").lower()
    except ValueError:
        return ""


def related(a, b):
    """True when the names match or one is a subdomain of the other."""
    return a == b or a.endswith("." + b) or b.endswith("." + a)


def check_html(html, has_unsubscribe_header=False):
    reader = _Reader()
    reader.feed(html)
    reader.close()
    out = []

    def add(status, title, detail="", fix=""):
        out.append(Finding("HTML", status, title, detail, fix))

    size = len(html.encode("utf-8", "surrogateescape"))
    if size > GMAIL_CLIP:
        add("fail", f"Too large: {size // 1024} KB", "Gmail clips messages over about 102 KB, which can hide your unsubscribe link.", "Shorten the HTML.")
    risky = reader.tags & {"script", "form", "iframe", "object", "embed"}
    if risky:
        add("fail", "Uses tags that mail apps block", ", ".join(sorted(risky)), "Remove them and link to a web page instead.")
    web = [(u, t) for u, t in reader.links if u.lower().startswith(("http://", "https://"))]
    insecure = sorted({u for u, _ in web if u.lower().startswith("http://")})
    if insecure:
        add("warn", f"{len(insecure)} link(s) are not https", ", ".join(insecure[:5]), "Use https links.")
    short = sorted({u for u, _ in web if _host(u) in SHORTENERS})
    if short:
        add("fail", "Uses public link shorteners", ", ".join(short[:5]), "Link to the real address. Spammers share these shorteners.")
    for url, text in web:
        host = _host(url)
        try:
            ipaddress.ip_address(host)
            add("fail", "Links to a bare IP address", url, "Use a domain name.")
        except ValueError:
            pass
        shown = re.fullmatch(r"(?:https?://)?((?:[a-z0-9-]+\.)+[a-z]{2,})(?:/\S*)?", text, re.I)
        if shown and host and not related(shown[1].lower().removeprefix("www."), host.removeprefix("www.")):
            add("warn", "Link text shows a different site than it opens", f"shows {text}, opens {host}",
                "Use descriptive text, or a click-tracking domain under your own domain.")
    placeholder = [t or u for u, t in reader.links if u in ("#", "") or "example.com" in _host(u)]
    if placeholder:
        add("warn", "Placeholder links", ", ".join(placeholder[:5]), "Fill in the real addresses.")
    if not any("unsub" in (u + t).lower() or "opt out" in t.lower() or "opt-out" in t.lower() for u, t in reader.links):
        add("warn" if has_unsubscribe_header else "fail", "No unsubscribe link in the body", "", "Marketing mail needs a visible unsubscribe link.")
    no_alt = [i.get("src", "")[:80] for i in reader.images
              if "alt" not in i and i.get("width") != "1" and i.get("height") != "1"]
    if no_alt:
        add("warn", f"{len(no_alt)} image(s) without alt text", ", ".join(no_alt[:5]), "Describe each image.")
    words = len(" ".join(reader.text).split())
    if reader.images and words < 20:
        add("warn", "Mostly images", f"{words} words of text", "Add real text. Many mail apps hide images at first.")
    if {"importance", "priority", "x-priority"} & set(reader.meta):
        add("warn", "Priority meta tags do nothing", "Mail providers do not use them for inbox placement.", "Remove them.")
    return out or [Finding("HTML", "pass", "No problems found in the HTML")]


def check_eml(raw):
    message = BytesParser(policy=policy.default).parsebytes(raw)
    out = []

    def add(status, title, detail="", fix=""):
        out.append(Finding("Headers", status, title, detail, fix))

    for header in ("From", "Date", "Message-ID"):
        if not message[header]:
            add("fail", f"Missing {header} header", "", "Your sending service should add this.")
    unsubscribe = message["List-Unsubscribe"]
    if not unsubscribe:
        add("warn", "No List-Unsubscribe header", "Gmail and Yahoo require one-click unsubscribe on bulk marketing mail.", "Turn it on in your sending service.")
    elif "https:" not in unsubscribe.lower() or not message["List-Unsubscribe-Post"]:
        add("warn", "Unsubscribe header is not one-click", str(unsubscribe), "It needs an https link and a List-Unsubscribe-Post header.")
    # The topmost header is the one added last, by the receiving provider.
    results = message.get_all("Authentication-Results")
    if results:
        top = str(results[0])
        for method in ("spf", "dkim", "dmarc"):
            verdicts = [v.lower() for v in re.findall(rf"\b{method}=(\w+)", top)]
            if not verdicts:
                add("warn", f"{method.upper()} result not reported by the receiver")
            elif "pass" in verdicts:
                add("pass", f"{method.upper()} passed at the receiver")
            else:
                add("fail", f"{method.upper()} result: {verdicts[0]}", top[:300])
    else:
        add("unknown", "No authentication results", "Export the copy that arrived in an inbox, not the one in Sent.")
    from_header = message["From"]
    from_domain = from_header.addresses[0].domain.lower() if from_header and from_header.addresses else ""
    signers = [m[1].lower() for s in message.get_all("DKIM-Signature", [])
               if (m := re.search(r"(?:^|;)\s*d=\s*([^;\s]+)", str(s)))]
    if from_domain and signers and not any(related(from_domain, s) for s in signers):
        add("fail", "DKIM signature belongs to another domain", f"From uses {from_domain}, signed by {', '.join(signers)}",
            "Authenticate your own domain in the sending service.")
    plain, html = message.get_body(("plain",)), message.get_body(("html",))
    if html is not None and plain is None:
        add("warn", "No plain-text version", "", "Send a text version alongside the HTML.")
    if html is not None:
        out += check_html(html.get_content(), bool(unsubscribe))
    return out


def check_file(path):
    path = Path(path)
    raw = path.read_bytes()
    if path.suffix.lower() == ".eml":
        return check_eml(raw)
    if path.suffix.lower() in (".html", ".htm"):
        return check_html(raw.decode("utf-8", "replace"))
    raise ValueError("Give a .html or .eml file")
