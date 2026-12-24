"""SPF, DKIM, DMARC and MX checks. Plain rules, no AI."""
import base64
import ipaddress
import re
from dataclasses import asdict, dataclass
from datetime import datetime, timezone

COMMON_SELECTORS = (
    "google", "selector1", "selector2", "brevo1", "brevo2", "mail", "default",
    "k1", "k2", "k3", "s1", "s2", "zoho", "fm1", "fm2", "fm3", "pm", "resend",
    "mandrill", "dkim", "smtp",
)
SPF_LOOKUPS = {"include", "a", "mx", "ptr", "exists"}
SPF_MECHANISMS = SPF_LOOKUPS | {"ip4", "ip6", "all"}
DOMAIN_RE = re.compile(r"^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$")


@dataclass
class Finding:
    check: str
    status: str  # pass, warn, fail, unknown
    title: str
    detail: str = ""
    fix: str = ""


def clean_domain(text):
    domain = text.strip().lower().rstrip(".")
    if not DOMAIN_RE.match(domain):
        raise ValueError(f"'{text}' is not a valid domain name, expected something like example.com")
    return domain


def is_spf(value):
    return value.lower() == "v=spf1" or value.lower().startswith("v=spf1 ")


def is_dmarc(value):
    return re.match(r"v\s*=\s*DMARC1\s*(;|$)", value.strip()) is not None


def parse_tags(value):
    tags = {}
    for part in value.split(";"):
        key, eq, val = part.partition("=")
        if eq:
            tags[key.strip().lower()] = val.strip()
    return tags


# ---------------------------------------------------------------- SPF

class _SpfWalk:
    def __init__(self, resolver):
        self.resolver = resolver
        self.lookups = 0
        self.void = 0
        self.problems = []
        self.errors = []

    def _count(self, name, rtype):
        """Query a name that receivers would query, noting empty answers."""
        answer = self.resolver.query(name, rtype)
        if answer.status == "error":
            self.errors.append(f"could not look up {name}")
        elif answer.missing:
            self.void += 1
        return answer

    def walk(self, domain, record, path):
        redirect, has_all = None, False
        for term in record.split()[1:]:
            modifier = re.match(r"^([a-z][a-z0-9_.-]*)=(.*)$", term, re.I)
            if modifier:
                if modifier[1].lower() == "redirect":
                    redirect = modifier[2]
                continue
            match = re.match(r"^[+?~-]?([a-z0-9]+)(?::([^/]+|.*:.*))?(/.*)?$", term, re.I)
            kind = match[1].lower() if match else ""
            if kind not in SPF_MECHANISMS:
                self.problems.append(f"'{term}' in {domain} is not valid SPF")
                continue
            if kind == "all":
                has_all = True
                break  # receivers ignore everything after "all"
            if kind in ("ip4", "ip6"):
                try:
                    network = ipaddress.ip_network((match[2] or "") + (match[3] or ""), strict=False)
                    valid = network.version == int(kind[2])
                except ValueError:
                    valid = False
                if not valid:
                    self.problems.append(f"'{term}' in {domain} is not a valid address")
                continue
            self.lookups += 1
            target = match[2] or domain
            if "%" in target or self.lookups > 60:
                continue  # macros depend on the message being checked
            if kind == "include":
                self._follow(target, path, "include")
            elif kind in ("a", "mx"):
                answer = self._count(target, "A" if kind == "a" else "MX")
                if kind == "a" and answer.missing and self.resolver.query(target, "AAAA").status == "ok":
                    self.void -= 1
        if redirect and not has_all:
            self.lookups += 1
            if "%" not in redirect:
                self._follow(redirect, path, "redirect")

    def _follow(self, target, path, kind):
        target = target.lower().rstrip(".")
        if target in path:
            self.problems.append(f"{kind} loop through {target}")
            return
        answer = self._count(target, "TXT")
        if answer.status == "error":
            return
        records = [r for r in answer.records if is_spf(r)]
        if len(records) != 1:
            self.problems.append(f"{kind} {target} has {len(records)} SPF records, it needs exactly one")
            return
        self.walk(target, records[0], path | {target})


def check_spf(domain, resolver):
    answer = resolver.query(domain, "TXT")
    if answer.status == "error":
        return [Finding("SPF", "unknown", "SPF could not be checked", answer.error)]
    records = [r for r in answer.records if is_spf(r)]
    if not records:
        return [Finding("SPF", "fail", "No SPF record", "Receivers cannot tell which servers may send for this domain.",
                        "Publish one SPF record that lists every service that sends mail for you.")]
    if len(records) > 1:
        return [Finding("SPF", "fail", f"{len(records)} SPF records", " | ".join(records),
                        "Merge them into one record. With more than one, SPF fails for all mail.")]
    record = records[0]
    walk = _SpfWalk(resolver)
    walk.walk(domain, record, {domain})
    out = []
    if walk.problems:
        out.append(Finding("SPF", "fail", "SPF record has errors", "; ".join(walk.problems),
                           "Correct or remove the parts listed."))
    if walk.lookups > 10:
        out.append(Finding("SPF", "fail", f"SPF needs {walk.lookups} DNS lookups (limit 10)", record,
                           "Remove services you no longer use, or move some to a subdomain."))
    elif walk.lookups >= 9:
        out.append(Finding("SPF", "warn", f"SPF uses {walk.lookups} of 10 DNS lookups", record,
                           "Adding another service could break it."))
    if walk.void > 2:
        out.append(Finding("SPF", "fail", f"{walk.void} SPF lookups return nothing (limit 2)", record,
                           "Remove entries that point at names that no longer exist."))
    ending = re.search(r"(?:^|\s)([+?~-]?)all(?:\s|$)", record, re.I)
    if ending and ending[1] in ("", "+"):
        out.append(Finding("SPF", "fail", "SPF allows anyone to send as you", record, "End the record with ~all or -all."))
    elif ending and ending[1] == "?":
        out.append(Finding("SPF", "warn", "SPF ends in ?all, which is neutral", record, "End the record with ~all or -all."))
    elif not ending and "redirect=" not in record.lower():
        out.append(Finding("SPF", "warn", "SPF has no ending rule", record, "End the record with ~all or -all."))
    if re.search(r"\sptr\b", record, re.I):
        out.append(Finding("SPF", "warn", "SPF uses the discouraged 'ptr' rule", record, "Replace ptr with include, ip4 or ip6."))
    if walk.errors:
        out.append(Finding("SPF", "unknown", "Part of SPF could not be checked", "; ".join(walk.errors)))
    return out or [Finding("SPF", "pass", f"Valid, {walk.lookups} of 10 lookups used", record)]


# ---------------------------------------------------------------- DKIM

def grade_dkim(selector, value):
    tags = parse_tags(value)
    if "p" not in tags:
        return Finding("DKIM", "fail", f"Selector '{selector}' is not a valid key", value[:120], "Copy the key again from your sending service.")
    key = re.sub(r"\s", "", tags["p"])
    if not key:
        return Finding("DKIM", "warn", f"Selector '{selector}' is revoked (empty key)", "", "Remove it if nothing signs with it any more.")
    try:
        size = len(base64.b64decode(key, validate=True))
    except ValueError:
        return Finding("DKIM", "fail", f"Selector '{selector}' has a damaged key", key[:60] + "...", "Copy the key again from your sending service.")
    if tags.get("k", "rsa").lower() == "ed25519":
        return Finding("DKIM", "pass", f"Selector '{selector}' found (Ed25519)")
    # Encoded RSA public keys are about 140-162 bytes at 1024 bits and 270-294 at 2048.
    if size < 135:
        return Finding("DKIM", "fail", f"Selector '{selector}' key is shorter than 1024 bits", "", "Create a 2048-bit key in your sending service.")
    if size < 260:
        return Finding("DKIM", "warn", f"Selector '{selector}' key is shorter than 2048 bits", "", "Move to a 2048-bit key if your sending service offers one.")
    return Finding("DKIM", "pass", f"Selector '{selector}' found, 2048 bits or more")


def check_dkim(domain, resolver, selectors=()):
    out, errors = [], []
    for selector in dict.fromkeys([*selectors, *COMMON_SELECTORS]):
        answer = resolver.query(f"{selector}._domainkey.{domain}", "TXT")
        expected = selector in selectors
        if answer.status == "error":
            errors.append(selector)
            if expected:
                out.append(Finding("DKIM", "unknown", f"Selector '{selector}' could not be checked", answer.error))
            elif len(errors) >= 3 and not out:
                return [Finding("DKIM", "unknown", "DKIM could not be checked", answer.error)]
            continue
        # A wildcard TXT record can answer for any selector, so look for a key.
        keys = [r for r in answer.records if "p" in parse_tags(r)]
        if keys and not expected and not parse_tags(keys[0])["p"]:
            continue  # a guessed name with a revoked key says nothing useful
        if keys:
            out.append(grade_dkim(selector, keys[0]))
        elif expected:
            out.append(Finding("DKIM", "fail", f"Selector '{selector}' has no key", f"{selector}._domainkey.{domain}",
                               "Publish the DKIM record shown in your sending service."))
    if out:
        return out
    if errors:
        return [Finding("DKIM", "unknown", "DKIM could only be partly checked", "No answer for: " + ", ".join(errors))]
    return [Finding("DKIM", "warn", "No DKIM key found under common names",
                    "DNS has no way to list selectors, so one may still exist under another name.",
                    "Look up the selector in your sending service, then run: add DOMAIN --selector NAME")]


# ---------------------------------------------------------------- DMARC

def grade_dmarc(domain, record, resolver, inherited_from=None):
    tags = parse_tags(record)
    policy = tags.get("p", "").lower()
    if inherited_from:
        policy = tags.get("sp", policy).lower()
    if policy not in ("none", "quarantine", "reject"):
        return [Finding("DMARC", "fail", "DMARC policy is missing or invalid", record, "Set p= to none, quarantine or reject.")]
    out = []
    source = f" (inherited from {inherited_from})" if inherited_from else ""
    if policy == "none":
        out.append(Finding("DMARC", "warn", "DMARC only monitors (p=none)" + source, record,
                           "Once reports show all your real mail passing, move to p=quarantine, then p=reject."))
    if not inherited_from and policy != "none" and tags.get("sp", "").lower() == "none":
        out.append(Finding("DMARC", "warn", "Subdomains are not protected (sp=none)", record, "Remove sp=none when subdomain mail passes."))
    pct = tags.get("pct", "100")
    if policy != "none" and pct != "100":
        out.append(Finding("DMARC", "warn", f"DMARC policy covers only {pct}% of failing mail", record, "Raise pct to 100 or remove it."))
    addresses = [u.strip() for u in tags.get("rua", "").split(",") if u.strip()]
    if not addresses:
        out.append(Finding("DMARC", "warn", "No DMARC reports are being collected", record, "Add rua=mailto:ADDRESS to see who sends as you."))
    owner = inherited_from or domain
    for address in addresses:
        match = re.match(r"^mailto:[^@\s]+@([^!\s]+)(!\d+[kmgt]?)?$", address, re.I)
        if not match:
            out.append(Finding("DMARC", "fail", "DMARC report address is invalid", address, "Use the form rua=mailto:name@example.com"))
            continue
        target = match[1].lower()
        if target == owner or target.endswith("." + owner) or owner.endswith("." + target):
            continue
        permit = resolver.query(f"{owner}._report._dmarc.{target}", "TXT")
        if permit.status == "error":
            out.append(Finding("DMARC", "unknown", f"Could not check whether {target} accepts your reports", permit.error))
        elif not any(is_dmarc(r) for r in permit.records):
            out.append(Finding("DMARC", "warn", f"{target} has not agreed to receive your DMARC reports", address,
                               f"Publish TXT {owner}._report._dmarc.{target} = v=DMARC1"))
    return out or [Finding("DMARC", "pass", f"Enforced (p={policy})" + source, record)]


def check_dmarc(domain, resolver):
    labels = domain.split(".")
    for start in range(len(labels) - 1):
        candidate = ".".join(labels[start:])
        answer = resolver.query(f"_dmarc.{candidate}", "TXT")
        if answer.status == "error":
            return [Finding("DMARC", "unknown", "DMARC could not be checked", answer.error)]
        records = [r for r in answer.records if is_dmarc(r)]
        if len(records) > 1:
            return [Finding("DMARC", "fail", f"{len(records)} DMARC records", " | ".join(records), "Keep exactly one. With more, receivers ignore them all.")]
        if records:
            return grade_dmarc(domain, records[0], resolver, candidate if start else None)
    return [Finding("DMARC", "fail", "No DMARC record", "Gmail and Yahoo require one from bulk senders.",
                    f"Publish TXT _dmarc.{domain} = v=DMARC1; p=none; rua=mailto:ADDRESS")]


def check_mx(domain, resolver):
    answer = resolver.query(domain, "MX")
    if answer.status == "error":
        return [Finding("MX", "unknown", "Mail servers could not be checked", answer.error)]
    hosts = [r.split()[-1].rstrip(".").lower() for r in answer.records]
    if not any(hosts):
        return [Finding("MX", "warn", "This domain cannot receive mail", "Replies and bounces have nowhere to go.",
                        "Add your mailbox provider's MX records if people should be able to reply.")]
    return [Finding("MX", "pass", "Can receive mail", ", ".join(sorted(hosts)))]


def overall(findings):
    statuses = {f["status"] if isinstance(f, dict) else f.status for f in findings}
    for status, label in (("fail", "Action required"), ("unknown", "Incomplete"), ("warn", "Needs attention")):
        if status in statuses:
            return label
    return "Healthy"


def audit(domain, resolver, selectors=()):
    domain = clean_domain(domain)
    findings = [*check_spf(domain, resolver), *check_dkim(domain, resolver, selectors),
                *check_dmarc(domain, resolver), *check_mx(domain, resolver)]
    return {
        "domain": domain,
        "checked_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "overall": overall(findings),
        "findings": [asdict(f) for f in findings],
    }
