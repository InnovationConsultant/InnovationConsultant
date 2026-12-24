"""The small part of Cloudflare's DNS API that this tool needs."""
import json
import os
import urllib.error
import urllib.parse
import urllib.request

from .dnsq import txt_value

API = "https://api.cloudflare.com/client/v4"


class DnsApiError(Exception):
    pass


class Cloudflare:
    def __init__(self, token=None):
        self.token = token or os.environ.get("CLOUDFLARE_API_TOKEN")
        if not self.token:
            raise DnsApiError("CLOUDFLARE_API_TOKEN is not set. Add it to .env first.")

    def _call(self, method, path, query=None, body=None):
        url = API + path + ("?" + urllib.parse.urlencode(query) if query else "")
        request = urllib.request.Request(
            url, method=method, data=json.dumps(body).encode() if body is not None else None,
            headers={"Authorization": f"Bearer {self.token}", "Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(request, timeout=30) as response:
                reply = json.load(response)
        except urllib.error.HTTPError as exc:
            raise DnsApiError(f"Cloudflare refused {method} ({exc.code}): {exc.read().decode('utf-8', 'replace')[:500]}") from exc
        except (OSError, ValueError) as exc:
            raise DnsApiError(f"Could not complete the Cloudflare request: {exc}") from exc
        if not reply.get("success"):
            raise DnsApiError(f"Cloudflare reported an error: {reply.get('errors')}")
        return reply["result"]

    def zone(self, domain):
        labels = domain.split(".")
        for start in range(len(labels) - 1):
            found = self._call("GET", "/zones", {"name": ".".join(labels[start:])})
            if found:
                return found[0]["id"]
        raise DnsApiError(f"This Cloudflare token cannot see a zone for {domain}")

    def records(self, zone, name, rtype):
        return self._call("GET", f"/zones/{zone}/dns_records", {"name": name, "type": rtype, "per_page": 100})

    @staticmethod
    def value(record):
        if record["type"] == "TXT":
            return txt_value(record["content"])
        return record["content"].rstrip(".").lower()

    @staticmethod
    def _body(rtype, name, content):
        if rtype == "TXT":  # one TXT string holds at most 255 characters
            content = " ".join(f'"{content[i:i + 255]}"' for i in range(0, len(content), 255))
        body = {"type": rtype, "name": name, "content": content, "ttl": 1}
        if rtype == "CNAME":
            body["proxied"] = False  # a proxied DKIM record does not work
        return body

    def create(self, zone, rtype, name, content):
        return self._call("POST", f"/zones/{zone}/dns_records", body=self._body(rtype, name, content))

    def update(self, zone, record_id, rtype, name, content):
        body = self._body(rtype, name, content)
        del body["ttl"]  # keep the existing setting
        return self._call("PATCH", f"/zones/{zone}/dns_records/{record_id}", body=body)

    def delete(self, zone, record_id):
        return self._call("DELETE", f"/zones/{zone}/dns_records/{record_id}")
