import base64
import contextlib
import io
import json
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from unittest import mock

from deliverability import agent, cli, dashboard
from deliverability.audit import audit, check_dkim, check_dmarc, check_spf, clean_domain, grade_dkim
from deliverability.changes import ChangeRefused, Changes
from deliverability.cloudflare import Cloudflare
from deliverability.dnsq import Answer, Resolver, txt_value
from deliverability.message import check_eml, check_html
from deliverability.store import Store

D = "client.test"
KEY = "v=DKIM1; k=rsa; p=" + base64.b64encode(b"x" * 294).decode()


class FakeDns:
    def __init__(self, zone=None, broken=()):
        self.zone, self.broken = zone or {}, broken

    def query(self, name, rtype):
        if name in self.broken:
            return Answer("error", error="timeout")
        values = self.zone.get((name, rtype))
        return Answer("ok", list(values)) if values else Answer("nxdomain")


class FakeCloudflare(Cloudflare):
    """Real client code over an in-memory API that also feeds the fake DNS."""

    def __init__(self, dns):
        super().__init__("token")
        self.dns, self.rows, self.writes = dns, {}, []
        for (name, rtype), values in dns.zone.items():
            for value in values:
                self._add({"type": rtype, "name": name, "content": f'"{value}"' if rtype == "TXT" else value})

    def _add(self, row):
        row["id"] = str(len(self.rows) + 1)
        self.rows[row["id"]] = row

    def _call(self, method, path, query=None, body=None):
        if path == "/zones":
            return [{"id": "z"}] if query["name"] == D else []
        if method == "GET":
            return [dict(r) for r in self.rows.values() if (r["name"], r["type"]) == (query["name"], query["type"])]
        self.writes.append((method, body))
        if method == "POST":
            self._add(dict(body))
        elif method == "PATCH":
            self.rows[path.split("/")[-1]].update(body)
        else:
            del self.rows[path.split("/")[-1]]
        self.dns.zone = {}
        for row in self.rows.values():
            self.dns.zone.setdefault((row["name"], row["type"]), []).append(self.value(row))


def worst(findings):
    return {f.status for f in findings}


class SpfTests(unittest.TestCase):
    def spf(self, *records, **extra):
        zone = {(D, "TXT"): records, **{(k.replace("_", ".") + ".test", "TXT"): [v] for k, v in extra.items()}}
        return check_spf(D, FakeDns(zone))

    def test_good(self):
        found = self.spf("v=spf1 ip4:1.2.3.0/24 ip6:2001:db8::/32 include:a.test ~all", a="v=spf1 ip4:9.9.9.9 -all")
        self.assertEqual(worst(found), {"pass"})
        self.assertIn("1 of 10", found[0].title)

    def test_missing_duplicate_and_lookup_failure_differ(self):
        self.assertEqual(self.spf("other")[0].title, "No SPF record")
        self.assertIn("2 SPF", self.spf("v=spf1 ~all", "v=spf1 -all")[0].title)
        self.assertEqual(worst(check_spf(D, FakeDns(broken=[D]))), {"unknown"})

    def test_nested_lookups_over_limit(self):
        inner = "v=spf1 " + " ".join(f"exists:%{{i}}.x{i}.test" for i in range(10)) + " -all"
        self.assertIn("11 DNS lookups", self.spf("v=spf1 include:a.test ~all", a=inner)[0].title)

    def test_errors(self):
        for record in ("v=spf1 +all", "v=spf1 all", "v=spf1 inlcude:a.test ~all", "v=spf1 ip4:1.2.3.400 ~all",
                       "v=spf1 include:gone.test ~all", f"v=spf1 include:{D} ~all"):
            self.assertIn("fail", worst(self.spf(record)), record)

    def test_terms_after_all_are_ignored(self):
        self.assertIn("0 of 10", self.spf("v=spf1 ~all include:gone.test")[0].title)


class DkimDmarcTests(unittest.TestCase):
    def test_dkim_grades(self):
        self.assertEqual(grade_dkim("s", KEY).status, "pass")
        self.assertEqual(grade_dkim("s", "p=" + base64.b64encode(b"x" * 162).decode()).status, "warn")
        self.assertEqual(grade_dkim("s", "p=").status, "warn")
        self.assertEqual(grade_dkim("s", "p=!!!").status, "fail")

    def test_dkim_missing(self):
        self.assertEqual(worst(check_dkim(D, FakeDns())), {"warn"})  # cannot prove absence
        self.assertEqual(worst(check_dkim(D, FakeDns(), ["mine"])), {"fail"})

    def test_dkim_wildcard_revocation_is_not_noise(self):
        dns = mock.Mock(query=lambda name, rtype: Answer("ok", ["v=DKIM1; p="]))
        self.assertEqual(len(check_dkim(D, dns)), 1)
        self.assertEqual(len(check_dkim(D, dns, ["mine"])), 1)

    def dmarc(self, *records, domain=D, **kw):
        return check_dmarc(domain, FakeDns({(f"_dmarc.{D}", "TXT"): records}, **kw))

    def test_dmarc(self):
        self.assertEqual(worst(self.dmarc(f"v=DMARC1; p=reject; rua=mailto:a@{D}")), {"pass"})
        self.assertEqual(worst(self.dmarc(f"v=DMARC1; p=none; rua=mailto:a@{D}")), {"warn"})
        self.assertEqual(worst(self.dmarc("v=DMARC1; p=bogus")), {"fail"})
        self.assertEqual(worst(self.dmarc("v=DMARC1; p=none", "v=DMARC1; p=reject")), {"fail"})
        self.assertEqual(worst(self.dmarc()), {"fail"})
        self.assertEqual(worst(self.dmarc(broken=[f"_dmarc.{D}"])), {"unknown"})

    def test_dmarc_inherited_uses_subdomain_policy(self):
        found = self.dmarc(f"v=DMARC1; p=reject; sp=none; rua=mailto:a@{D}", domain="news." + D)
        self.assertIn("p=none", found[0].title)

    def test_external_reports_need_permission(self):
        self.assertIn("has not agreed", self.dmarc("v=DMARC1; p=reject; rua=mailto:a@other.test")[0].title)

    def test_domain_and_txt_parsing(self):
        self.assertEqual(clean_domain(" Example.COM. "), "example.com")
        for bad in ("localhost", "a b.com", "http://x.com", "me@x.com"):
            self.assertRaises(ValueError, clean_domain, bad)
        self.assertEqual(txt_value(r'"v=DMARC1\; p=no" "ne"'), "v=DMARC1; p=none")

    def test_resolver_reports_network_failure_as_error(self):
        with mock.patch("urllib.request.urlopen", side_effect=OSError("down")):
            self.assertEqual(Resolver().query("x.test", "TXT").status, "error")


class MessageTests(unittest.TestCase):
    def test_html(self):
        titles = " | ".join(f.title for f in check_html(
            '<meta name="importance"><script>x</script><a href="http://bit.ly/x">bank.com</a><img src="a.png">'))
        for expected in ("block", "https", "shorteners", "different site", "unsubscribe", "alt text", "Priority"):
            self.assertIn(expected, titles)
        good = "<p>" + "word " * 40 + '</p><a href="https://client.test/unsubscribe">Unsubscribe</a>'
        self.assertEqual(worst(check_html(good)), {"pass"})
        self.assertIn("Too large", check_html(good + " " * 110_000)[0].title)

    def test_eml(self):
        raw = (b"Authentication-Results: mx.google.com; dkim=pass header.i=@esp.test; spf=fail; dmarc=fail\r\n"
               b"DKIM-Signature: v=1; a=rsa-sha256; d=esp.test; bh=x\r\nFrom: A <a@client.test>\r\n"
               b"Date: Mon, 01 Jan 2024 00:00:00 +0000\r\nMessage-ID: <1@x>\r\nContent-Type: text/html\r\n\r\n<p>Hi</p>")
        found = {f.title: f.status for f in check_eml(raw)}
        self.assertEqual(found["DKIM passed at the receiver"], "pass")
        self.assertEqual(found["SPF result: fail"], "fail")
        self.assertEqual(found["DKIM signature belongs to another domain"], "fail")
        self.assertIn("No plain-text version", found)


class ChangeTests(unittest.TestCase):
    old = "v=spf1 include:a.test ~all"
    new = "v=spf1 include:a.test ip4:1.2.3.4 ~all"

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.store = Store(folder.name)
        self.store.save("domains", {D: {"client": "<b>Acme</b>", "dns": "cloudflare", "selectors": []}})
        self.dns = FakeDns({(D, "TXT"): ["site-verification=1", self.old], ("a.test", "TXT"): ["v=spf1 ip4:9.9.9.9 -all"]})
        self.cf = FakeCloudflare(self.dns)
        self.changes = Changes(self.store, lambda: self.dns, lambda: self.cf, sleep=lambda _: None)
        # a.test lives outside the client's zone, so it must survive zone rebuilds
        original = self.dns.query
        self.dns.query = lambda n, t: Answer("ok", ["v=spf1 ip4:9.9.9.9 -all"]) if n == "a.test" else original(n, t)

    def propose(self, **kw):
        args = {"domain": D, "name": D, "rtype": "TXT", "old": self.old, "new": self.new, "reason": "why", **kw}
        return self.changes.propose(**args)

    def test_apply_verify_and_rollback(self):
        change = self.propose()
        self.assertEqual((change["risk"], self.cf.writes), ("low", []))
        done = self.changes.apply(change["id"])
        self.assertEqual(done["status"], "verified")
        self.assertEqual(self.dns.zone[(D, "TXT")], ["site-verification=1", self.new])
        with open(done["backup"], encoding="utf-8") as handle:
            self.assertIn(self.old, handle.read())
        undo = self.changes.rollback(change["id"])
        self.assertEqual(undo["risk"], "high")
        self.changes.apply(undo["id"])
        self.assertIn(self.old, self.dns.zone[(D, "TXT")])

    def test_refusals(self):
        for bad in ({"domain": "other.test", "name": "other.test"}, {"name": "www." + D}, {"rtype": "MX"},
                    {"name": "_dmarc.other.test"}, {"old": ""}, {"old": "v=spf1 -all"}, {"new": "v=spf1 +all"},
                    {"new": "hello"}, {"new": self.new + '" "x'}, {"new": "v=spf1 include:gone.test ~all"}, {"new": self.old}):
            with self.assertRaises(ChangeRefused, msg=bad):
                self.propose(**bad)
        self.assertEqual(self.store.load("changes"), {})

    def test_risk(self):
        self.assertEqual(self.propose(new="v=spf1 ip4:1.2.3.4 ~all")["risk"], "high")
        dmarc = {"name": f"_dmarc.{D}", "old": ""}
        self.assertEqual(self.propose(**dmarc, new=f"v=DMARC1; p=none; rua=mailto:a@{D}")["risk"], "low")
        self.assertEqual(self.propose(**dmarc, new=f"v=DMARC1; p=reject; rua=mailto:a@{D}")["risk"], "high")

    def test_stops_when_live_record_moved(self):
        change = self.propose()
        self.cf.rows["2"]["content"] = '"v=spf1 -all"'
        self.assertRaises(ChangeRefused, self.changes.apply, change["id"])
        self.assertEqual(self.cf.writes, [])

    def test_not_verified_until_public(self):
        change = self.propose()
        with mock.patch.object(self.dns, "query", lambda n, t: Answer("ok", [self.old])):
            self.assertEqual(self.changes.apply(change["id"])["status"], "applied")
        self.assertRaises(ChangeRefused, self.changes.apply, change["id"])

    def test_manual_host(self):
        domains = self.store.load("domains")
        domains[D]["dns"] = "manual"
        self.store.save("domains", domains)
        self.assertEqual(self.changes.apply(self.propose()["id"])["status"], "waiting for you")
        self.assertEqual(self.cf.writes, [])

    def test_long_dkim_is_split_and_read_back(self):
        change = self.propose(name=f"new._domainkey.{D}", old="", new=KEY)
        self.assertEqual(self.changes.apply(change["id"])["status"], "verified")
        self.assertIn('" "', self.cf.writes[0][1]["content"])

    def test_approval_needs_a_person(self):
        change = self.propose(new="v=spf1 ip4:1.2.3.4 ~all")
        with contextlib.redirect_stdout(io.StringIO()):
            with mock.patch("sys.stdin.isatty", return_value=False, create=True):
                self.assertRaises(ChangeRefused, cli.approve, self.changes, change["id"])
            with mock.patch("sys.stdin", mock.Mock(isatty=lambda: True)), mock.patch("builtins.input", return_value="yes"):
                self.assertEqual(cli.approve(self.changes, change["id"]), 1)  # high risk needs the domain typed
        self.assertEqual(self.cf.writes, [])

    def test_dashboard_escapes(self):
        self.store.save("audits", {D: audit(D, self.dns)})
        page = dashboard.render(self.store).read_text("utf-8")
        self.assertIn("&lt;b&gt;Acme", page)
        self.assertNotIn("<b>Acme", page)

    def test_worsened_ignores_failed_lookups(self):
        def result(status):
            return {"findings": [{"check": "SPF", "status": status}]}
        self.assertEqual(cli.worsened(result("pass"), result("fail")), ["SPF"])
        self.assertEqual(cli.worsened(result("pass"), result("unknown")), [])
        self.assertEqual(cli.worsened(result("unknown"), result("fail")), [])

    def test_agent_loop_can_propose_but_not_apply(self):
        """Runs the real SDK against a local stand-in for the Claude API."""
        import anthropic

        steps = [("audit_domain", {"domain": D}),
                 ("propose_dns_change", {"domain": D, "name": D, "record_type": "TXT", "old_value": self.old,
                                         "new_value": self.new, "reason": "Add the server"})]
        seen = []

        class Handler(BaseHTTPRequestHandler):
            def do_POST(self):
                seen.append(json.loads(self.rfile.read(int(self.headers["Content-Length"]))))
                turn = len(seen) - 1
                if turn < len(steps):
                    content, stop = [{"type": "tool_use", "id": f"t{turn}", "name": steps[turn][0], "input": steps[turn][1]}], "tool_use"
                else:
                    content, stop = [{"type": "text", "text": "Proposed."}], "end_turn"
                body = json.dumps({"id": "m", "type": "message", "role": "assistant", "model": agent.MODEL, "content": content,
                                   "stop_reason": stop, "stop_sequence": None,
                                   "usage": {"input_tokens": 1, "output_tokens": 1}}).encode()
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, *_):
                pass

        server = HTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        client = anthropic.Anthropic(api_key="test", base_url=f"http://127.0.0.1:{server.server_port}", max_retries=0)
        with contextlib.redirect_stdout(io.StringIO()):
            code = agent.run("Fix it", self.store, self.changes, lambda: self.dns, client)
        self.assertEqual(code, 0)
        self.assertEqual([c["status"] for c in self.store.load("changes").values()], ["pending"])
        self.assertEqual(self.cf.writes, [])
        names = {t["name"] for t in seen[0]["tools"]}
        self.assertFalse({n for n in names if "apply" in n or "approve" in n})
        self.assertIn("Valid, 1 of 10", json.dumps(seen[1]["messages"]))


if __name__ == "__main__":
    unittest.main()
