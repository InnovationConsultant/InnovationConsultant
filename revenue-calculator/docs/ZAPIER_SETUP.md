# Zapier setup: Revenue Infrastructure Calculator

The browser only POSTs JSON to a Zapier **Catch Raw Hook**. Zapier holds the Airtable and Brevo
credentials. There are no API keys anywhere in the front end.

The hook URL is not a secret (anyone can read it in the page source), so the Zap defends itself
with the filter in step 2.

## How the browser sends

| What | When | Notes |
|---|---|---|
| `status: "partial"` | "Email me this snapshot" after Part One (email required), or on page hide after Part One results were viewed and an email was typed (`navigator.sendBeacon`) | Never sent without an email. |
| `status: "complete"` | When the full report renders, with or without contact details. Sent again if the respondent adds or changes their email on the report. | Anonymous completes still create an Airtable record; the Brevo steps are skipped by the filter. |

- One `submission_id` (UUID v4) is created when the questionnaire starts. It is saved with the
  autosave and is the same for partial and complete.
- The body is sent as `text/plain` with `mode: "no-cors"` (no CORS preflight). Catch Raw Hook receives the body unchanged.
- A failed POST is retried 3 times with backoff (1.5 s, 3 s). Anything still undelivered stays in
  `localStorage` (`ric-v1-queue`) and is sent on the next visit or when the browser comes back
  online. Results never wait for the webhook.
- A complete payload replaces a queued partial for the same submission.

## The Zap

### 1. Trigger: Webhooks by Zapier → **Catch Raw Hook**
Use *Catch Raw Hook*, not *Catch Hook*: you need the untouched body for the Payload JSON field.
Copy the hook URL into the embed's settings block (`webhook_url`), then send one test from the
calculator.

### 1b. Code by Zapier → Run JavaScript
Input data: `raw` = the trigger's **Raw Body**. Paste:

```js
const p = JSON.parse(inputData.raw || '{}');
const rec = p.recommendation || {};
const cov = p.coverage || {};
const head = p.headline || {};
const src = p.source || {};
const c = p.contact || {};
const cap = (p.packages || []).find(x => x.id === rec.capacity_package);
const capT12 = cap && cap.capacity && cap.capacity.T12 ? cap.capacity.T12.moderate : null;
const auto = cov.automation || [0, 0];
const prof = p.profile || {};
return {
  payload_version: p.payload_version || '', honeypot: p.honeypot || '', time_on_form_sec: p.time_on_form_sec || 0,
  submission_id: p.submission_id, status: p.status, part_completed: p.part_completed,
  assessment_type: p.assessment_type, assessment_version: p.assessment_version, library_version: p.library_version,
  assumptions_version: p.assumptions_version, questionnaire_version: p.questionnaire_version, evaluator_type: p.evaluator_type,
  started_at: p.started_at, submitted_at: p.submitted_at,
  email: c.email || '', first_name: c.first_name || '', business_name: c.business_name || '', consent_marketing: c.consent_marketing === true,
  revenue_model: prof.revenue_model || '', platform: prof.platform || '', email_platform: prof.email_platform || '', revenue_range: prof.revenue_range || '',
  headline_id: head.id || '', headline_moderate: head.moderate == null ? '' : Math.round(head.moderate),
  headline_low: head.range_low == null ? '' : Math.round(head.range_low), headline_high: head.range_high == null ? '' : Math.round(head.range_high),
  solution: rec.solution || '', outlook: rec.outlook || '', readiness: rec.readiness || '', next_action: rec.next_action || '',
  complexity_tier: (p.complexity && p.complexity.tier) || '',
  capacity_moderate_t12: capT12 == null ? '' : Math.round(capT12),
  automation_coverage: auto[1] ? auto[0] / auto[1] : '',
  unknown_count: cov.unknown_count == null ? '' : cov.unknown_count,
  overrides_used: Object.keys(p.assumption_overrides || {}).length > 0,
  utm_source: src.utm_source || '', utm_medium: src.utm_medium || '', utm_campaign: src.utm_campaign || '', event_code: src.event_code || '',
  ric_date: (p.submitted_at || '').slice(0, 10),
  payload_json: inputData.raw,
};
```

Every later step maps from this Code step's output. Fields such as `headline_moderate` are only
written to Airtable; none of the dollar fields go to Brevo. Part One (partial) payloads have no
recommendation, so those fields come out blank, which is expected.

### 2. Filter: only continue if…
All of these (fields from step 1b):
- `honeypot` **does not exist** or **is empty**
- `time_on_form_sec` **(Number) greater than or equal to** `20`
- `payload_version` **(Text) exactly matches** `ric-payload-1`

Bots that fill the hidden `company_website_2` field, or submit in under 20 seconds, stop here.

### 3. Airtable: Find Record
- Table: **Assessments**
- Search field: **Submission ID**, value `submission_id`
- Leave "create if not found" **off**; the next step handles both cases.

### 4. Paths
**Path A: found** ("Zap Data Was Found" is true) → **Airtable: Update Record**, using the record ID
from step 3.

**Path B: not found** → **Airtable: Create Record**.

Map the same fields in both (see `AIRTABLE_FIELDS.md`).

**Status never moves backward.** In Path A, put a filter before Update: *only continue if* the found
record's Status is not `Complete`, **or** the incoming `status` is `complete`. A late partial (for
example, a beacon that lands after the complete) then can't overwrite a complete record.

**Payload JSON** gets `payload_json`. The browser keeps the payload under 100,000 characters. If it
would be larger, the browser drops the assumption source labels first.

**Two submissions in the same second** could both miss in Find Record and create two rows. The
browser never sends partial and complete together, so this is unlikely. If it ever happens, add
Zapier's **Delay After Queue** step before step 3.

### 5. Filter: only continue if…
- `email` **exists**
- `consent_marketing` **(Boolean) is true**

No consent means no Brevo action at all. The Airtable record above is still written.

### 6. Brevo: Create or Update Contact
Email `email` (from step 1b). Map only the attributes in `BREVO_ATTRIBUTES.md`. Brevo receives no dollar
figures, no inputs and no JSON.

### 7. Brevo: Add contact to list
Use **Paths** or a lookup on `status`:
- `partial` → list "RIC: Snapshot (Part One)"
- `complete` → list "RIC: Full report"

### 8. Complete only, optional: Brevo transactional email
Filter `status` = `complete`, then **Brevo: Send Transactional Email** with your template ID. The
email holds a summary and a CTA only. There is no PDF attachment: the respondent downloads the PDF
directly from the page. Suggested template params:
- `RIC_HEADLINE`
- `RIC_SOLUTION`
- `RIC_NEXT_ACTION`
- a link back to the calculator page

Use category labels, not dollar amounts.

## Testing checklist (Section 15)
Record results in `REUSE_TEST_LOG.md`:
1. Send a test payload: one Airtable record. Send again with the same `submission_id`: the same
   record updates.
2. Paste a 60,000-character Payload JSON test: it is stored intact (Long text holds 100,000).
3. With consent, the Brevo contact has every RIC_* attribute. Without consent, no Brevo action.
4. Set `honeypot` to any text, or `time_on_form_sec` to 5: the filter stops the run.
