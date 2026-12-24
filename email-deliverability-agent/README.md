# Email Deliverability Agent

Checks the records that decide whether your email is trusted (SPF, DKIM, DMARC), works out what is wrong,
proposes the exact fix, and applies it once you approve.

**Diagnose → propose → you approve → apply → verify → monitor**

## The easy way: Studio

Download `studio.html` and double-click it. Enter a domain, paste an email, and it checks both and writes the code to use.
Nothing to install and no keys. The email stays in your browser; only the domain name is looked up.
Studio does not use AI or change DNS. The commands below do.

## Set up the full agent

You need Python 3.10 or newer. In a terminal, from this folder:

```bash
python3 -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env               # Windows: copy .env.example .env
```

Checking domains needs no keys. Open `.env` and add:

- `ANTHROPIC_API_KEY` for the AI commands (`fix`, `ask`). Create one at https://platform.claude.com. Usage is billed.
- `CLOUDFLARE_API_TOKEN` to let approved changes be made for you on Cloudflare. Limit it to DNS editing on the zones you manage.

## Use it

```bash
python -m deliverability audit example.com             # check any domain right now

python -m deliverability add example.com --client "Acme" --dns cloudflare --selector google
python -m deliverability fix example.com --note "We send with Google Workspace and Brevo. Reports go to dmarc@example.com"
python -m deliverability changes                       # what is waiting for you
python -m deliverability approve CHANGE_ID             # shows before and after, then asks

python -m deliverability check newsletter.html         # check an email before sending
python -m deliverability check received.eml            # check one that arrived
python -m deliverability monitor                       # check every domain, report what got worse
python -m deliverability dashboard                     # write data/dashboard.html
```

Also: `ask "question"`, `reject ID`, `verify ID`, `rollback ID`.

Domains that are not on Cloudflare use `--dns manual` (the default). `approve` then prints exactly what to
enter at your DNS host, and `verify` confirms it afterwards.

To monitor every day, schedule `python -m deliverability monitor` with cron or Windows Task Scheduler.
It exits with code 2 when a domain needs action, which other tools can use to alert you.

## Safety

- The AI has no way to approve or apply a change. Approval is typed by a person, and risky changes need the domain name typed out.
- It can only touch SPF, DKIM and DMARC records of domains you registered.
- It refuses a new record that would fail its own check, and stops if the live record has changed since the proposal.
- On Cloudflare, existing records are saved to `data/backups/` before a change.
- A change is called verified only after public DNS shows it.
- `data/` (client details, history, backups) and `.env` (keys) are ignored by git. Keep it that way.

The AI commands send the domain's DNS records, registered domain list and any email files you ask about to Claude.
To have it check an email, put the file in `data/messages/`. Model: Claude Opus, which needs 30-day data retention.

## What it does not do yet

Inbox placement tests, blocklists, Google Postmaster and Microsoft SNDS reputation, bounce and complaint rates,
DMARC report reading, and automatic changes at DNS hosts other than Cloudflare. "Healthy" means the records and mail
setup are right. It does not promise the inbox.

## Tests

```bash
python -m unittest
```
