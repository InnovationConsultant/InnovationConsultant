import argparse
import os
import sys
from pathlib import Path

from . import dashboard
from .audit import audit, clean_domain
from .changes import ChangeRefused, Changes
from .cloudflare import DnsApiError
from .dnsq import Resolver
from .message import check_file
from .store import Store

MARK = {"pass": "OK     ", "warn": "IMPROVE", "fail": "FIX    ", "unknown": "UNKNOWN"}


def load_env(path):
    if not path.exists():
        return
    for line in path.read_text("utf-8").splitlines():
        key, eq, value = line.strip().partition("=")
        value = value.strip().strip("\"'")
        if eq and value and not key.startswith("#"):
            os.environ.setdefault(key.strip(), value)


def show(findings):
    for f in findings:
        f = f if isinstance(f, dict) else vars(f)
        print(f"  {MARK[f['status']]} {f['check']}: {f['title']}")
        if f["detail"]:
            print(f"          {f['detail']}")
        if f["fix"]:
            print(f"          To do: {f['fix']}")


def show_change(c):
    print(f"\nChange {c['id']} [{c['status']}] {c['domain']} - {c['risk']} risk")
    print(f"  Why:    {c['reason']}\n  Risk:   {c['risk_reason']}\n  Record: {c['type']} {c['name']}")
    print(f"  Now:    {c['old'] or '(nothing)'}\n  New:    {c['new'] or '(deleted)'}")


def run_audit(store, domain):
    known = store.load("domains")
    result = audit(domain, Resolver(), known.get(domain, {}).get("selectors", []))
    if domain in known:
        audits = store.load("audits")
        audits[domain] = result
        store.save("audits", audits)
        store.log("audit: " + result["overall"].lower(), domain=domain)
    return result


def worsened(before, after):
    """Checks that got worse. A failed lookup is not a change for the worse."""
    rank = {"pass": 0, "warn": 1, "fail": 2}

    def worst(result):
        out = {}
        for f in result["findings"]:
            if f["status"] == "unknown":
                out[f["check"]] = None
            elif out.get(f["check"], 0) is not None:
                out[f["check"]] = max(out.get(f["check"], 0), rank[f["status"]])
        return out

    old, new = worst(before), worst(after)
    return [c for c, r in new.items() if r is not None and old.get(c) is not None and r > old[c]]


def approve(changes, change_id):
    if not sys.stdin.isatty():
        raise ChangeRefused("Approval must be typed by a person in a terminal")
    change = changes.get(change_id)
    if change["status"] != "pending":
        raise ChangeRefused(f"This change is {change['status']}, not pending")
    show_change(change)
    wanted = change["domain"] if change["risk"] == "high" else "yes"
    if input(f"\nType '{wanted}' to approve, or press Enter to cancel: ").strip().lower() != wanted:
        print("Cancelled. Nothing was changed.")
        return 1
    change = changes.apply(change_id)
    if change["status"] == "verified":
        print("Done. Public DNS shows the change.")
    elif change["status"] == "applied":
        print(f"Saved at Cloudflare. Public DNS does not show it yet; later run: verify {change_id}")
    else:
        print("\nEnter this at your DNS host:")
        if not change["new"]:
            print(f"  Delete the {change['type']} record {change['name']} with value:\n  {change['old']}")
        else:
            print(f"  {'Edit the existing' if change['old'] else 'Add a new'} record\n  Type:  {change['type']}")
            print(f"  Name:  {change['name']}   (some hosts add the domain for you; then leave it off)")
            print(f"  Value: {change['new']}")
        print(f"Then run: verify {change_id}")
    return 0


def main(argv=None):
    parser = argparse.ArgumentParser(prog="python -m deliverability", description="Email deliverability agent")
    sub = parser.add_subparsers(dest="command", required=True)
    p = sub.add_parser("audit", help="check a domain, or every registered domain")
    p.add_argument("domain", nargs="?")
    p = sub.add_parser("add", help="register or update a domain")
    p.add_argument("domain")
    p.add_argument("--client", help="client name for the dashboard")
    p.add_argument("--dns", choices=["cloudflare", "manual"], help="who applies changes (default: manual)")
    p.add_argument("--selector", action="append", default=[], help="DKIM selector (repeatable)")
    p = sub.add_parser("fix", help="AI: investigate a domain and propose fixes")
    p.add_argument("domain")
    p.add_argument("--note", default="", help="facts to give the agent, e.g. which services send your mail")
    p = sub.add_parser("ask", help="AI: ask the agent anything about your setup")
    p.add_argument("question")
    sub.add_parser("changes", help="list open changes")
    for name, text in (("approve", "approve and apply a change"), ("reject", "reject a change"),
                       ("verify", "check that public DNS shows a change"), ("rollback", "propose undoing a change")):
        sub.add_parser(name, help=text).add_argument("id")
    sub.add_parser("check", help="check a .html or .eml file before sending").add_argument("file")
    sub.add_parser("monitor", help="audit everything and report what got worse")
    sub.add_parser("dashboard", help="write the dashboard page")
    args = parser.parse_args(argv)

    load_env(Path(__file__).resolve().parent.parent / ".env")
    store = Store()
    changes = Changes(store, Resolver)
    try:
        return dispatch(args, store, changes)
    except (ChangeRefused, DnsApiError, ValueError, FileNotFoundError) as exc:
        print(f"Stopped: {exc}", file=sys.stderr)
        return 1


def dispatch(args, store, changes):
    domains = store.load("domains")
    if args.command == "add":
        domain = clean_domain(args.domain)
        info = domains.setdefault(domain, {"client": "", "dns": "manual", "selectors": []})
        if args.client is not None:
            info["client"] = args.client
        if args.dns:
            info["dns"] = args.dns
        info["selectors"] = sorted({*info["selectors"], *(s.lower() for s in args.selector)})
        store.save("domains", domains)
        print(f"Registered {domain} (DNS: {info['dns']}, selectors: {', '.join(info['selectors']) or 'none given'})")
    elif args.command in ("audit", "monitor"):
        one = getattr(args, "domain", None)
        targets = [clean_domain(one)] if one else sorted(domains)
        if not targets:
            print("No domains yet. Run: add example.com")
            return 1
        problems = False
        for domain in targets:
            before = store.load("audits").get(domain)
            result = run_audit(store, domain)
            print(f"\n{domain}: {result['overall']}")
            if args.command == "audit":
                show(result["findings"])
                continue
            worse = worsened(before, result) if before else []
            if worse:
                print("  GOT WORSE: " + ", ".join(worse))
                store.log("got worse: " + ", ".join(worse), domain=domain)
            show([f for f in result["findings"] if f["status"] in ("fail", "unknown")])
            problems |= bool(worse) or result["overall"] in ("Action required", "Incomplete")
        if args.command == "monitor":
            print(f"\nDashboard: {dashboard.render(store)}")
            return 2 if problems else 0
    elif args.command in ("fix", "ask"):
        return run_agent(args, store, changes, domains)
    elif args.command == "changes":
        rows = [c for c in store.load("changes").values() if c["status"] not in ("verified", "rejected")]
        for change in rows:
            show_change(change)
        print("\nNext: approve ID, or reject ID" if rows else "No open changes.")
    elif args.command == "approve":
        return approve(changes, args.id)
    elif args.command == "reject":
        changes.reject(args.id)
        print("Rejected.")
    elif args.command == "verify":
        done = changes.verify(args.id)["status"] == "verified"
        print("Verified in public DNS." if done else "Not visible in public DNS yet. DNS can take a while; try again later.")
        return 0 if done else 1
    elif args.command == "rollback":
        change = changes.rollback(args.id)
        show_change(change)
        print(f"\nTo undo, run: approve {change['id']}")
    elif args.command == "check":
        show(check_file(args.file))
    elif args.command == "dashboard":
        print(f"Open this file in your browser: {dashboard.render(store)}")
    return 0


def run_agent(args, store, changes, domains):
    try:
        import anthropic
    except ImportError:
        print("The AI commands need one package. Run: pip install -r requirements.txt", file=sys.stderr)
        return 1
    from . import agent

    if args.command == "fix":
        domain = clean_domain(args.domain)
        if domain not in domains:
            raise ChangeRefused(f"Register it first: add {domain}")
        request = f"Investigate {domain}, and propose the corrections that are safe to make."
        if args.note:
            request += f"\n\nFacts from the user: {args.note}"
    else:
        request = args.question
    before = set(store.load("changes"))
    try:
        client = anthropic.Anthropic()
        if not (client.api_key or client.auth_token or client.credentials):
            print("The AI commands need a Claude API key. Add ANTHROPIC_API_KEY to .env", file=sys.stderr)
            return 1
        code = agent.run(request, store, changes, Resolver, client)
    except anthropic.AuthenticationError:
        print("Claude did not accept the API key. Check ANTHROPIC_API_KEY in .env", file=sys.stderr)
        return 1
    except anthropic.RateLimitError:
        print("Claude is rate limiting this account. Wait a minute and try again.", file=sys.stderr)
        return 1
    except anthropic.APIStatusError as exc:
        print(f"Claude returned an error ({exc.status_code}): {exc.message}", file=sys.stderr)
        return 1
    except anthropic.APIConnectionError:
        print("Could not reach Claude. Check your internet connection.", file=sys.stderr)
        return 1
    except anthropic.AnthropicError as exc:
        print(f"Claude could not start: {exc}\nSet ANTHROPIC_API_KEY in .env", file=sys.stderr)
        return 1
    # Shown from the saved queue, not from what the AI said about it.
    new = [c for key, c in store.load("changes").items() if key not in before]
    for change in new:
        show_change(change)
    if new:
        print("\nNothing has been changed yet. To apply one, run: approve ID")
    return code
