"""Public DNS lookups over HTTPS, using only the standard library.

A lookup that failed is never reported as "record missing": callers get
status "error" and must treat the result as unknown.
"""
import json
import re
import urllib.parse
import urllib.request
from dataclasses import dataclass, field

ENDPOINTS = ("https://dns.google/resolve", "https://cloudflare-dns.com/dns-query")
TYPES = {"A": 1, "CNAME": 5, "MX": 15, "TXT": 16, "AAAA": 28}


@dataclass
class Answer:
    status: str  # "ok", "nodata", "nxdomain" or "error"
    records: list = field(default_factory=list)
    error: str = ""

    @property
    def missing(self):
        return self.status in ("nodata", "nxdomain")


def txt_value(data):
    """Join the quoted chunks of a TXT record into the value receivers see."""
    data = data.strip()
    if data.startswith('"'):
        data = "".join(re.findall(r'"((?:[^"\\]|\\.)*)"', data))
    return re.sub(r"\\(.)", r"\1", data)


class Resolver:
    def __init__(self, timeout=10):
        self.timeout = timeout
        self.cache = {}

    def query(self, name, rtype):
        key = (name.lower().rstrip("."), rtype)
        if key not in self.cache:
            answer = self._fetch(*key)
            if answer.status == "error":
                return answer  # do not remember failures
            self.cache[key] = answer
        return self.cache[key]

    def _fetch(self, name, rtype):
        errors = []
        for endpoint in ENDPOINTS:
            url = endpoint + "?" + urllib.parse.urlencode({"name": name, "type": rtype})
            request = urllib.request.Request(url, headers={"Accept": "application/dns-json"})
            try:
                with urllib.request.urlopen(request, timeout=self.timeout) as response:
                    body = json.load(response)
            except (OSError, ValueError) as exc:
                errors.append(f"{urllib.parse.urlsplit(endpoint).hostname}: {exc}")
                continue
            code = body.get("Status")
            if code == 3:
                return Answer("nxdomain")
            if code != 0:
                errors.append(f"{urllib.parse.urlsplit(endpoint).hostname}: DNS status {code}")
                continue
            data = [a["data"] for a in body.get("Answer", []) if a.get("type") == TYPES[rtype]]
            if rtype == "TXT":
                data = [txt_value(d) for d in data]
            return Answer("ok", data) if data else Answer("nodata")
        return Answer("error", error="; ".join(errors))


class Overlay:
    """A resolver that pretends one name already has new TXT values."""

    def __init__(self, base, name, values):
        self.base, self.name, self.values = base, name.lower(), values

    def query(self, name, rtype):
        if rtype == "TXT" and name.lower().rstrip(".") == self.name:
            return Answer("ok", self.values) if self.values else Answer("nodata")
        return self.base.query(name, rtype)
