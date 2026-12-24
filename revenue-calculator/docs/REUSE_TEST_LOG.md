# Reuse acceptance tests (Section 15)

Results for the Free Business Systems Assessment components reused here: the Zapier → Airtable/Brevo
pattern, the no-cors text/plain POST, and the jsPDF + embedded-fonts PDF approach.

Tested 2026-12-24 in the build environment: headless Chromium (Playwright), Linux.

Status key:
- **Pass**: tested here and passed.
- **Pending**: needs RI's live accounts or real devices; not tested here.

| # | Test | Status | Evidence / what's left |
|---|---|---|---|
| 1 | Zapier hook: one Airtable record; a second POST with the same submission_id updates it | **Pending** (live Zap needed) | Browser side passes: partial then complete carry the same `submission_id`, and reloading the report does not resend. The Zap steps are in `ZAPIER_SETUP.md`; its Code step was run against real T1 payloads (partial and complete) and returned the expected fields. |
| 2 | Long text: a 60,000-character Payload JSON is stored intact | **Pending** (live Airtable needed) | Typical payloads are about 11,000 characters (T1 10.6k, T2 11.5k). The browser caps at 100,000. |
| 3 | Brevo: contact gets every RIC attribute; no consent means no Brevo action | **Pending** (live Brevo needed) | Consent is unticked by default and is sent as `consent_marketing`; the step 5 filter gates Brevo on it. |
| 4 | Bot filter: honeypot or fast submission is dropped | **Pending** (live Zap needed) | Browser side passes: hidden `company_website_2` field (off-screen, `tabindex=-1`, `aria-hidden`), and `honeypot` and `time_on_form_sec` are in every payload. |
| 5 | PDF on iOS Safari 17+, Android Chrome, desktop Chrome, Safari, Firefox, Edge | **Partial**: desktop Chromium passes; the rest are pending | T1 and T2 PDFs generate at 1280 px and 375 px, both standalone and inside a hostile WordPress theme mock. Safari, Firefox, Edge and real phones were not available in this environment. |
| 6 | PDF output: selectable text, embedded fonts, under 1.5 MB | **Pass** | T1: 7 pages, 167 KB. T2: 7 pages, 169 KB. Inter and Space Grotesk embedded as FontFile2. Text extracts with pypdf, and every dollar figure on screen appears in the PDF (T1: 37 of 37, T2: 25 of 25). |
| 7 | Offline submission: results render, the payload queues and sends later | **Pass** | With every POST failing: the report renders, 3 attempts are made, the payload stays in `ric-v1-queue`, and it is delivered on the next page load. A forced 2-failure run delivers on attempt 3 and clears the queue. |

## Other checks run

- **Engine:** 67 Vitest tests pass, including all of T1–T17. Statement coverage 94.6%, line
  coverage 97%.
- **Beacon:** an email typed after Part One, with the page then hidden, sends exactly one partial
  via `sendBeacon`. With no email, nothing is sent.
- **Keyboard:** the questionnaire can be completed keyboard-only (radios, number fields, the
  "I don't know" chip, Next/Back), with a visible focus ring.
- **Contrast:** every text/background pair in the palette and state badges is 5.18:1 or higher.
- **Layout:** no horizontal page scroll at 375 px or 1280 px. The rates table scrolls inside its own
  box on phones.
- **Embed isolation:** inside a mock theme with a 10 px root font, `!important` heading sizes and
  restyled inputs, tables and fieldsets, the calculator keeps its own styling.
- **Bundle:** the main bundle is 107 KB gzipped (budget 200 KB). The PDF code is a separate,
  lazily loaded chunk, and jsPDF loads from the CDN only when Download is tapped.

## Known environment limits

- The build sandbox can't reach `cdn.jsdelivr.net`. In tests, jsPDF 4.2.1 was served from the
  vendored npm copy, and the SRI hash in `runtime.json` was computed from that copy. It has **not**
  been compared against the live jsDelivr file. Check once on the live site that Download works.
  If the hash didn't match, the browser would refuse the script and the page would show "the PDF
  could not be created".
- No live Zapier, Airtable or Brevo accounts were used.
