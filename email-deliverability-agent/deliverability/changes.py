"""Proposed DNS changes: propose, approve, apply, verify, roll back.

These limits are enforced here in code, not by asking the AI nicely:
  * only registered domains, and only SPF, DKIM and DMARC records
  * a change that would produce a broken record is refused
  * nothing is applied unless the live record still matches the proposal
  * the old records are saved to disk before anything is written
"""
import json
import time
import uuid

from .audit import check_spf, clean_domain, grade_dkim, grade_dmarc, is_dmarc, is_spf, parse_tags
from .cloudflare import Cloudflare
from .dnsq import Overlay
from .store import now

STRENGTH = {"none": 0, "quarantine": 1, "reject": 2}


class ChangeRefused(Exception):
    pass


def record_kind(domain, name, rtype):
    """Return SPF, DKIM or DMARC, or refuse anything else."""
    if rtype == "TXT" and name == domain:
        return "SPF"
    if rtype == "TXT" and name == f"_dmarc.{domain}":
        return "DMARC"
    suffix = f"._domainkey.{domain}"
    if rtype in ("TXT", "CNAME") and name.endswith(suffix) and name != suffix:
        return "DKIM"
    raise ChangeRefused(f"{rtype} {name} is outside what this tool may change (SPF, DKIM and DMARC of {domain})")


def live_values(resolver, kind, name, rtype):
    answer = resolver.query(name, rtype)
    if answer.status == "error":
        raise ChangeRefused(f"Could not read the live record for {name}: {answer.error}")
    return [v for v in map(lambda r: normal(rtype, r), answer.records) if relevant(kind, v)]


def normal(rtype, value):
    value = value.strip()
    return value.rstrip(".").lower() if rtype == "CNAME" else value


def relevant(kind, value):
    return {"SPF": is_spf, "DMARC": is_dmarc}.get(kind, lambda _: True)(value)


def check_new_value(domain, kind, name, rtype, new, resolver):
    """Refuse a new value that would itself be broken."""
    if '"' in new or "\\" in new or any(ord(c) < 32 or ord(c) > 126 for c in new):
        raise ChangeRefused("The value has characters that do not belong in this record")
    if rtype == "CNAME":
        try:
            clean_domain(new.replace("_", "x"))
        except ValueError as exc:
            raise ChangeRefused(str(exc)) from exc
        findings = []
    elif not relevant(kind, new):
        raise ChangeRefused(f"That is not a valid {kind} record")
    elif kind == "SPF":
        findings = check_spf(domain, Overlay(resolver, domain, [new]))
    elif kind == "DMARC":
        findings = grade_dmarc(domain, new, resolver)
    else:
        findings = [grade_dkim(name.split(".")[0], new)]
    bad = [f.title + (f": {f.detail}" if f.detail else "") for f in findings if f.status in ("fail", "unknown")]
    if bad:
        raise ChangeRefused("The new record would not pass its own check. " + "; ".join(bad))


def risk_of(kind, old, new):
    """Return (level, why). Anything that could stop real mail is high."""
    if old and not new:
        return "high", "Deletes a live record."
    if kind == "SPF":
        if not old:
            return "high", "First SPF record: any sending service left out of it may start failing."
        lost = [t for t in old.split() if t.lower() not in new.lower().split()]
        if lost:
            return "high", "Removes or changes: " + ", ".join(lost) + ". Mail sent through those may fail."
    if kind == "DKIM" and old:
        return "high", "Replaces a live signing key. Mail signed with the old key will fail."
    if kind == "DMARC":
        before, after = (parse_tags(v).get("p", "none").lower() if v else "none" for v in (old, new))
        if STRENGTH.get(after, 0) > STRENGTH.get(before, 0):
            return "high", f"Tightens the policy from {before} to {after}. Real mail that fails checks will be filtered or rejected."
        if STRENGTH.get(after, 0) < STRENGTH.get(before, 0):
            return "high", f"Weakens the policy from {before} to {after}."
        settings = [{k: v for k, v in parse_tags(value).items() if k != "rua"} for value in (old, new)]
        if old and settings[0] != settings[1]:
            return "high", "Changes existing DMARC settings."
    return "low", "Adds to the setup without removing anything that works today."


class Changes:
    def __init__(self, store, resolver_factory, provider_factory=Cloudflare, sleep=time.sleep):
        self.store = store
        self.resolver = resolver_factory
        self.provider = provider_factory
        self.sleep = sleep

    def get(self, change_id):
        change = self.store.load("changes").get(change_id)
        if not change:
            raise ChangeRefused(f"No change with id {change_id}")
        return change

    def _save(self, change, event):
        everything = self.store.load("changes")
        everything[change["id"]] = change
        self.store.save("changes", everything)
        self.store.log(event, domain=change["domain"], change=change["id"], record=f"{change['type']} {change['name']}")
        return change

    def propose(self, domain, name, rtype, old, new, reason, _rollback=False):
        domain = clean_domain(domain)
        if domain not in self.store.load("domains"):
            raise ChangeRefused(f"{domain} is not registered. A person must run: add {domain}")
        name, rtype = name.strip().lower().rstrip("."), rtype.strip().upper()
        old, new = normal(rtype, old), normal(rtype, new)
        kind = record_kind(domain, name, rtype)
        if old == new:
            raise ChangeRefused("The old and new values are the same")
        resolver = self.resolver()
        live = live_values(resolver, kind, name, rtype)
        if old and old not in live:
            raise ChangeRefused(f"The old value does not match live DNS. Live now: {live or 'nothing'}")
        if not old and live:
            raise ChangeRefused(f"A record already exists, so pass it as the old value: {live}")
        level, why = risk_of(kind, old, new)
        if new and not _rollback:
            check_new_value(domain, kind, name, rtype, new, resolver)
        if _rollback:
            level, why = "high", "Restores an earlier record without checking that it is valid."
        return self._save({
            "id": uuid.uuid4().hex[:8], "status": "pending", "domain": domain, "kind": kind, "type": rtype,
            "name": name, "old": old, "new": new, "reason": reason.strip(), "risk": level, "risk_reason": why,
            "created_at": now(),
        }, "change proposed")

    def reject(self, change_id):
        change = self.get(change_id)
        if change["status"] not in ("pending", "applying", "waiting for you"):
            raise ChangeRefused(f"This change is already {change['status']}")
        change["status"] = "rejected"
        return self._save(change, "change rejected")

    def rollback(self, change_id):
        change = self.get(change_id)
        if change["status"] not in ("applied", "verified"):
            raise ChangeRefused("Only an applied change can be rolled back")
        return self.propose(change["domain"], change["name"], change["type"], change["new"], change["old"],
                            f"Roll back change {change_id}", _rollback=True)

    def apply(self, change_id):
        """Carry out a change that a person has just approved."""
        change = self.get(change_id)
        if change["status"] != "pending":
            raise ChangeRefused(f"This change is {change['status']}, not pending")
        if self.store.load("domains")[change["domain"]]["dns"] != "cloudflare":
            change["status"] = "waiting for you"
            return self._save(change, "change approved, to be entered by hand")

        provider = self.provider()
        zone = provider.zone(change["domain"])
        before = provider.records(zone, change["name"], change["type"])
        matching = [r for r in before if relevant(change["kind"], provider.value(r))]
        target = [r for r in matching if provider.value(r) == change["old"]]
        if change["old"] and len(target) != 1:
            raise ChangeRefused("The record at Cloudflare no longer matches this proposal. Nothing was changed.")
        if not change["old"] and matching:
            raise ChangeRefused("A record now exists at Cloudflare. Nothing was changed.")

        folder = self.store.root / "backups"
        folder.mkdir(exist_ok=True)
        backup = folder / f"{change['id']}-{change['domain']}.json"
        backup.write_text(json.dumps({"saved_at": now(), "zone": zone, "records": before}, indent=2), "utf-8")
        change["backup"] = str(backup)
        # Recorded first, so a crash mid-write is never mistaken for "not started".
        change["status"] = "applying"
        self._save(change, "change approved")

        if not change["new"]:
            provider.delete(zone, target[0]["id"])
        elif change["old"]:
            provider.update(zone, target[0]["id"], change["type"], change["name"], change["new"])
        else:
            provider.create(zone, change["type"], change["name"], change["new"])

        after = [provider.value(r) for r in provider.records(zone, change["name"], change["type"])]
        if (change["new"] and change["new"] not in after) or (change["old"] and change["old"] in after):
            raise ChangeRefused(f"Cloudflare does not show the change after writing it. Check by hand. Backup: {backup}")
        change["status"], change["applied_at"] = "applied", now()
        self._save(change, "change applied")
        return self.verify(change_id, attempts=4)

    def verify(self, change_id, attempts=1):
        """Mark a change verified only when public DNS shows it."""
        change = self.get(change_id)
        if change["status"] not in ("applied", "applying", "waiting for you", "verified"):
            raise ChangeRefused(f"This change is {change['status']}, so there is nothing to verify")
        for attempt in range(attempts):
            if attempt:
                self.sleep(15)
            live = live_values(self.resolver(), change["kind"], change["name"], change["type"])
            if (not change["new"] or change["new"] in live) and (not change["old"] or change["old"] not in live):
                change["status"], change["verified_at"] = "verified", now()
                return self._save(change, "change verified in public DNS")
        return change
