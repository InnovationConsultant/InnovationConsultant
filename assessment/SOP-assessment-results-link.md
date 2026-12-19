# SOP: Personal results link, Zapier delivery and Elementor embed for a browser-based assessment

**Who this is for:** an AI coding assistant (or developer) updating an existing assessment, quiz or calculator. Visitors answer questions in the browser, see results on screen and can download a PDF. Results go to Zapier and on to Brevo (CRM and email) and Airtable.

**What it fixes:** the follow-up email has no way to send the person back to their own results or PDF.

**How:** make the app produce a **personal results link**, send it to Zapier as a field, and put it in the email as a button. No server, file storage or paid tool is needed.

Work through Part A. Do Parts B and C only if the symptoms they describe apply. Finish with Part D, the acceptance tests, and report results honestly. If a test can't be run, say so; don't claim it passed.

---

## Constraints (do not break these)

1. **No backend.** The app is static HTML, CSS and JS embedded in WordPress (Elementor). It cannot store data on a server.
2. **No API keys in front-end code.** Never call Brevo, Airtable or any other API with a key from the browser. Only Zapier is called, through a Catch Hook URL, which is not a secret key.
3. **No new paid tools.** The stack is WordPress, Zapier, Brevo and Airtable.
4. **Don't change the assessment.** Questions, answer order, scoring and copy stay exactly as they are. This SOP only adds a link and delivery plumbing.
5. **Privacy.** The results link must **never** contain the email address, phone number or anything not needed to redraw the results.

---

## Part A: Personal results link (required)

### How it works

When the person submits, the app encodes the minimum data needed to redraw their results into a URL parameter on **the same page**:

```
https://example.org/assessment-page/?ria=<token>
```

When anyone opens that URL, the app reads the token, recalculates the scores **with the app's existing scoring code** and goes straight to the results screen, including the PDF download button. The PDF is generated in the browser exactly as before.

The link is sent to Zapier as `results_url`, saved to a Brevo text attribute, and used in the email.

### Why this design

| Option | Verdict |
|---|---|
| Encode the results in the URL (this SOP) | Free and reliable, needs no storage, and the PDF is identical. Trade-off: anyone with the link can see those results, like a forwarded PDF, and links can't be revoked. |
| Upload a PDF to the WordPress Media Library or Google Drive through Zapier | Fragile: Zapier struggles to turn base64 into a file. Every respondent's report also ends up at a public URL. Avoid. |
| Store results in Airtable and read them back on a results page | Needs a server, or an API key in the browser. Not allowed. |

### Step A1: Add a pure encode/decode module

Create `results-link.js` (or the equivalent in the app's structure). Adapt the `QUESTIONS` list and the answer codes to this app. The rules:

- **Token contents:** a **version number** first, so the format can change later.
- **Answers:** encoded compactly, one character per question where possible. For example `0`–`3` for scored options and a letter for special answers such as "Not sure". Store the answer *choices*, never the computed scores: scores are recalculated on open, so they can't be tampered with and always match the current scoring code.
- **Other fields:** include only what the results screen or PDF displays, such as first name, last name, organization, role, scope and submission date. **Never the email.**
- **Encoding:** JSON, then UTF-8, then base64url (URL-safe, no padding). Names with accents, `&`, `/`, `?` or `#` must survive.
- **On open:** validate everything. Anything malformed returns `null`.
- **Other URL parameters:** keep them, because some WordPress sites need `?page_id=`. Strip tracking parameters (`utm_*`, `gclid`, `fbclid`, `msclkid`, `mc_cid`, `mc_eid`) and any `#hash`.

Reference implementation (ES module; works in browsers and Node 18+):

```js
// results-link.js
import { QUESTIONS } from './content.js'; // the app's ordered list of scored questions: [{ id }, ...]

export const RESULTS_PARAM = 'ria';
const VERSION = 1;
const MAX_TEXT = 200;

// Map stored answer values <-> one-character codes. ADAPT to this app's answer values.
const toCode = (v) => (v === 'NS' ? 'N' : v === 'ONE' ? 'O' : String(v));
const fromCode = (c) => (c === 'N' ? 'NS' : c === 'O' ? 'ONE' : Number(c));
const VALID_CODES = /^[0-3NO]+$/; // ADAPT

function base64url(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function unbase64url(s) {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}
const ymd = (d) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;

export function encodeResults({ answers, contact, scope = '', date = new Date() }) {
  const codes = QUESTIONS.map((q) => toCode(answers[q.id])).join('');
  return base64url(JSON.stringify([
    VERSION, codes, scope, ymd(date),
    contact.first_name, contact.last_name, contact.organization, contact.role, // NO email
  ]));
}

export function decodeResults(token) {
  try {
    const [v, codes, scope, d, first, last, org, role] = JSON.parse(unbase64url(String(token)));
    if (v !== VERSION || typeof codes !== 'string' || codes.length !== QUESTIONS.length) return null;
    if (!VALID_CODES.test(codes) || !/^\d{8}$/.test(d)) return null;
    const answers = {};
    QUESTIONS.forEach((q, i) => { answers[q.id] = fromCode(codes[i]); });
    const text = (s) => String(s ?? '').slice(0, MAX_TEXT);
    const date = new Date(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8));
    if (Number.isNaN(date.getTime())) return null;
    return {
      answers, date, scope: text(scope),
      contact: { first_name: text(first), last_name: text(last), organization: text(org), role: text(role), email: '' },
    };
  } catch {
    return null;
  }
}

export function resultsUrl(pageUrl, data) {
  const u = new URL(pageUrl);
  u.hash = '';
  for (const k of [...u.searchParams.keys()]) {
    if (k === RESULTS_PARAM || /^utm_/i.test(k) || ['gclid', 'fbclid', 'msclkid', 'mc_cid', 'mc_eid'].includes(k)) {
      u.searchParams.delete(k);
    }
  }
  u.searchParams.set(RESULTS_PARAM, encodeResults(data));
  return u.href;
}
```

If the app stores something other than one short value per question, such as free text, sliders or multi-selects, encode it compactly. Keep the full URL **under about 400 characters**. Free-text answers usually don't belong in the link; leave them out unless the results screen needs them.

If the app isn't built with modules, put the same functions in its single script, unchanged in behavior.

### Step A2: Build the link at submit, and send it

In the submit handler, after scoring and before sending to Zapier:

```js
state.date = new Date();
state.resultsUrl = resultsUrl(CONFIG.RESULTS_PAGE_URL || window.location.href, {
  answers: state.answers, contact: state.contact, scope: state.scope, date: state.date,
});
// Optional but recommended: put the link in the address bar so a refresh or bookmark keeps the results.
try { history.replaceState(null, '', state.resultsUrl); } catch {}
```

Then add `results_url: state.resultsUrl` to the JSON sent to Zapier. Keep every existing field and add this one.

Add a config constant `RESULTS_PAGE_URL`, empty by default:
- **Empty:** the link uses the page the app is running on. That's correct when the code is pasted straight into the WordPress page.
- **Set it** to the WordPress page's URL when the app runs inside an **iframe**. Otherwise links would point at the bare iframe file.

Use the **same** `state.date` for the PDF's date, so a PDF downloaded later from the link shows the submission date, not today.

### Step A3: Open straight to results from a link

At startup, before the first render:

```js
function loadFromLink() {
  const token = new URLSearchParams(location.search).get(RESULTS_PARAM);
  if (!token) return false;
  const data = decodeResults(token);
  if (!data) { console.warn('[results link] invalid link; showing start screen'); return false; }
  try {
    state.evaluation = score(data.answers); // the app's EXISTING scoring function
  } catch (err) {
    console.warn('[results link] could not score', err);
    return false;
  }
  Object.assign(state.contact, data.contact);
  state.answers = data.answers;
  state.scope = data.scope;
  state.date = data.date;
  state.submitted = true;   // blocks any re-submit
  state.step = RESULTS_STEP;
  track('results_link_open', { overall: state.evaluation.overall });
  return true;
}
loadFromLink();
render();
```

Requirements:
- **No re-sending.** Opening a link must **never** send anything to Zapier again.
- **Bad links:** a damaged or edited link falls back to the normal start screen. Never show a blank page or an error.
- **Missing details:** if the results screen or PDF uses fields that aren't in the link (such as qualification answers used for internal routing), make them optional or hide them on link-opened results. Don't put them into the link.

### Step A4: Unit tests

Add tests (Node's built-in `node --test` is enough) covering:
1. **Round trip:** encode then decode returns identical answers, names, scope and date, and recalculated scores equal the originals.
2. **Email excluded:** the decoded token contains no email address.
3. **Special characters:** accents, `&`, `'`, `/`, `?`, `#` in names survive.
4. **Tracking parameters:** `utm_*` and `fbclid` are removed, while `page_id` is kept.
5. **Length:** a long organization name still gives a URL under about 400 characters.
6. **Bad tokens:** empty, garbage, truncated tokens and out-of-range codes all return `null`.
7. **Payload:** the Zapier payload contains `results_url`.

### Step A5: Zapier, Brevo and email setup (for the human)

1. **Brevo:** create a contact attribute **RIA_RESULTS_URL**, type **Text**. Use a different name if this tool's attributes use another prefix; keep it consistent.
2. **Zapier:** in the Brevo "Create or Update Contact" step, click **Refresh fields** and map `results_url` to `RIA_RESULTS_URL`.
3. **Airtable** (if used): add a **Results link** field (type URL) mapped from `results_url`.
4. **Email:** in the Brevo email, add a **"View your results"** button linking to `{{ contact.RIA_RESULTS_URL }}`. Send it from a Brevo automation triggered by "contact added to list [the assessment's list]". The attribute is saved in the same step as the list add, so it is present when the email sends.
5. **Test with a real address.** Confirm the whole link is stored in Brevo (nothing cut off) and the email button opens the results. If Brevo ever truncates it, add a **URL Shortener by Zapier** step and map the short link instead.

---

## Part B: Data isn't reaching Zapier or Brevo (only if that's happening)

The usual causes, in order:

1. **Calling Brevo's API directly from the browser.** This exposes the key, Brevo's authorized-IP setting blocks visitors' browsers, and CORS blocks the request. **Fix:** remove the call and any key; send to the Zapier Catch Hook instead.
2. **CORS preflight rejected by Zapier.** Setting `Content-Type: application/json`, or any custom header, makes the browser send an OPTIONS preflight, which Zapier hooks reject. **Fix:** send the JSON string with **no headers**. The browser then sends it as `text/plain`, a "simple request" with no preflight, and Zapier's Catch Hook still parses the JSON into fields:

   ```js
   async function sendToZapier(payload) {
     const body = JSON.stringify(payload);
     const post = () => fetch(CONFIG.WEBHOOK_URL, { method: 'POST', mode: 'no-cors', body, keepalive: true, credentials: 'omit' });
     try { await post(); }
     catch (e) {
       await new Promise((r) => setTimeout(r, 2000));
       try { await post(); } catch (e2) { console.error('[webhook] failed after retry', e2); }
     }
   }
   ```
   `no-cors` means the response can't be read. Retrying only when the request *throws*, which means a network failure, means a request Zapier did receive is never sent twice.
3. **Duplicate submissions.** Disable the submit button on the first click, and guard with a `submitted` flag.
4. **Consent.** If there's a consent checkbox, send nothing when it's unticked, and add a Zapier Filter "consent is true" as a second safeguard.
5. **Brevo-side mismatches** (fix these in Zapier, not the code):
   - Use **Create or Update Contact**, not "Add contact": the latter errors with "contact already exists" for repeat visitors.
   - **Category** attributes must receive a value that matches an option exactly, watching en dashes versus hyphens, ampersands and commas. The Brevo API may expect the option's **number** rather than its label; test one category field first, and use Formatter Lookup Tables (label to number) if needed.
   - **Date** attributes need `YYYY-MM-DD`; use a Formatter Date/Time step.
   - Create attributes in Brevo **before** mapping, then click "Refresh fields" in Zapier.
6. **Webhook URL out of date.** Rebuilding or duplicating a Zap creates a new Catch Hook URL; update the config constant.

---

## Part C: The tool doesn't show up when pasted into Elementor (only if that's happening)

### C1: Make it work as one pasted HTML block

- **Order:** a short `<script>` first, setting `window.APP_CONFIG = {...}` with the editable settings (webhook URL, booking URL, `RESULTS_PAGE_URL` and so on). Then the `<style>`, the mount `<div>`, and the app script. The app merges `window.APP_CONFIG` over its defaults.
- **Bundle:** one classic, non-module `<script>` (for example esbuild `--bundle --format=iife`). Escape any `</script` inside it.
- **Scope every CSS rule** under the mount element's ID, for example `#my-assessment .btn`:
  - Map `:root` and `body` rules onto the mount element.
  - Convert `rem` to `px`, because themes often change the root font size.
  - Put a reset first: `#my-assessment{all:initial;display:block}`, then `#my-assessment :where(...)` to neutralize theme styles on buttons, inputs, labels, headings, lists and fieldsets (font-size, font-weight, text-transform, letter-spacing, height, padding, border, margin, box-shadow).
- **External assets:** load large libraries (such as a PDF library) from a public CDN, with `integrity` (SRI) and `crossorigin="anonymous"`, and only when they're needed. A small logo can be inlined as a data URI.
- **Mount:** find the mount element with `document.querySelector('[data-…]')`; don't rely on `#app` or `<main>`.
- **Scrolling:** between steps, scroll the mount element into view, with an offset for sticky headers, instead of `window.scrollTo(0, 0)`.

### C2: Make failures visible

- Put a static **"Loading the [tool name]…"** message inside the mount `<div>`. The app replaces it on its first render.
- Wrap the app script in `try { … } catch (err) { show a short visible error message in the mount div; console.error(err) }`.

Then what someone sees on the live page tells you the cause:

| What's on the live page (incognito) | Cause | Fix |
|---|---|---|
| Nothing, not even "Loading…" | The page wasn't saved or published, a page cache is serving an old copy, or the host's firewall (often ModSecurity) blocked saving the scripts. | Publish, purge every cache (plugin, host, Cloudflare), and ask the host about blocked saves. |
| "Loading…" stays | Scripts are stripped or delayed. Causes: a speed plugin (WP Rocket "Delay JavaScript", LiteSpeed, Autoptimize, Perfmatters, Cloudflare Rocket Loader), or a user role without `unfiltered_html`. | Exclude the page or the script from JS delay and combine, then purge the cache. Use an administrator account. |
| A red error message | A real code error. | Fix the error shown. |

Quick check: View Page Source in an incognito window and search for the config variable's name. If it's missing, it's a save or cache problem. If it's there, scripts are being blocked.

---

## Part D: Acceptance tests (run all; report pass, fail or not run)

1. **Unit tests:** the Part A4 tests pass, and every existing test still passes.
2. **End to end** in a real headless browser (for example Playwright), with the **pasted single-block version** placed inside a mock page whose CSS deliberately fights it:
   - The mock theme CSS: Georgia body font, uppercase buttons, `html{font-size:62.5%}`, thick input borders, huge labels.
   - Complete the assessment with consent ticked, and intercept the Zapier request. **Check:** exactly one request, body is JSON, `results_url` is present, no email inside the token.
   - Open `results_url` in a **brand-new browser context**. **Check:** the results screen shows the right name and scores, the PDF downloads with the original submission date, and **zero** new requests go to Zapier.
   - Truncate the token and open it. **Check:** the start screen appears, with no blank page and no uncaught error.
   - Submit without consent. **Check:** zero requests go to Zapier.
   - Make the first Zapier request fail. **Check:** exactly one retry.
3. **Layout:** at 375px and 1280px, no horizontal scrolling, and the theme CSS doesn't change the tool's look.
4. **Keyboard:** the whole flow can be completed with Tab, Space and Enter only.
5. **Code checks:** search the code for API keys and tokens; there must be none.

## What to hand back to the human

- **Files:** the updated pasted HTML block, and any updated source files.
- **Exact field names:** the field sent to Zapier (`results_url`) and the Brevo attribute to create.
- **Their setup steps:** a short list of steps for them, covering Part A5, plus Part B5 if relevant.
- **Test results:** each Part D item as passed, failed or not run (with the reason). Don't round "not run" up to "passed".
- **Open questions:** anything that needs their decision, especially any extra field that would have to go into the link.
