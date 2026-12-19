# Zapier setup: Assessment → Brevo + Airtable

One Zap does all of this:

```
Webhooks by Zapier (Catch Hook)
  → Filter: consent is true
  → Formatter: date to YYYY-MM-DD
  → Formatter: Lookup Tables for Brevo categories (see Step 4)
  → Brevo: Create or Update Contact (+ add to list)
  → Airtable: Create Record
  → Filter: readiness = Ready
  → Email by Zapier: alert to you
```

Build it in the order below. **Create the Brevo attributes and the Airtable table first (Steps 0a and 0b).** Zapier can only map to fields that already exist.

---

## Step 0a: Brevo attributes (do this first)

In Brevo, go to **Contacts → Settings → Contact attributes → Add a new attribute** and create each attribute below exactly as written: upper case, underscores, no spaces.

| Attribute | Type |
|---|---|
| RIA_OVERALL | Number |
| RIA_STRATEGY | Number |
| RIA_REVENUE | Number |
| RIA_SYSTEMS | Number |
| RIA_OPERATIONS | Number |
| RIA_NOT_SURE | Number |
| RIA_MATURITY | Category |
| RIA_PRIORITY | Category |
| RIA_PRIORITY_2 | Category |
| RIA_COMPLEXITY | Category |
| RIA_READINESS | Category |
| RIA_PATHWAY | Category |
| ORG_TYPE | Category |
| TEAM_SIZE | Category |
| RIA_SCOPE | Category |
| PLATFORMS | Text |
| RIA_NOTE | Text |
| RIA_DATE | Date |
| RIA_RESULTS_URL | Text |

**Name rules:** Brevo attribute names use upper-case letters, digits and underscores, and start with a letter. All of these names are short (14 characters or fewer). Don't rename them after the Zap is built: Zapier maps by name, and a renamed attribute silently stops updating.

**Check before creating ORG_TYPE and TEAM_SIZE:** Brevo may already have built-in or older attributes with those names. If one exists with a different type, either reuse it with the values below or name yours `RIA_ORG_TYPE` / `RIA_TEAM_SIZE` and map to those.

### Category values (create the options in exactly this order)

Brevo stores every category option as **a number plus a label**. Create the options in the order shown so the numbers match the Lookup Tables in Step 4. Type labels **exactly** as written, including ampersands, commas and the en dashes (–) in team sizes. The app sends these strings character for character.

**RIA_MATURITY**
| # | Label |
|---|---|
| 1 | Foundational |
| 2 | Developing |
| 3 | Established |
| 4 | Advanced |

**RIA_PRIORITY** and **RIA_PRIORITY_2** (same options for both)
| # | Label |
|---|---|
| 1 | Strategy & Offer |
| 2 | Revenue & Customer Journey |
| 3 | Systems, Data & Integration |
| 4 | Operations & Scale |

**RIA_COMPLEXITY**
| # | Label |
|---|---|
| 1 | Solo |
| 2 | Small |
| 3 | Mid |
| 4 | Enterprise |

**RIA_READINESS**
| # | Label |
|---|---|
| 1 | Exploring |
| 2 | Evaluating |
| 3 | Ready |

**RIA_PATHWAY**
| # | Label |
|---|---|
| 1 | Nurture |
| 2 | Comprehensive Diagnostic |
| 3 | Foundation |
| 4 | Build-Out |
| 5 | Optimization |

**ORG_TYPE**
| # | Label |
|---|---|
| 1 | Small business |
| 2 | Nonprofit |
| 3 | Higher education |
| 4 | K-12 |
| 5 | Government |
| 6 | Enterprise / multi-location |
| 7 | Other |

**TEAM_SIZE** (the ranges use an en dash – not a hyphen -)
| # | Label |
|---|---|
| 1 | Just me |
| 2 | 2–10 |
| 3 | 11–50 |
| 4 | 51–250 |
| 5 | 250+ |

**RIA_SCOPE**
| # | Label |
|---|---|
| 1 | Whole organization |
| 2 | A department |
| 3 | A specific initiative |

### The list

Go to **Contacts → Lists → Create a list** and name it `Assessment – Completed` (with an en dash). Note its list ID, which appears in the list's URL.

---

## Step 0b: Airtable table

Create a table named **Assessments** with these fields:

| Field | Type | Webhook field |
|---|---|---|
| Email | Email (primary field, or make "Name" the primary) | `contact__email` |
| First name | Single line text | `contact__first_name` |
| Last name | Single line text | `contact__last_name` |
| Organization | Single line text | `contact__organization` |
| Role | Single line text | `contact__role` |
| Submitted at | Date (include time) | `submitted_at` |
| Consent | Checkbox | `consent` |
| Overall | Number (integer) | `scores__overall` |
| Strategy | Number | `scores__strategy` |
| Revenue | Number | `scores__revenue` |
| Systems | Number | `scores__systems` |
| Operations | Number | `scores__operations` |
| Maturity | Single select | `maturity` |
| Priority | Single select | `priority` |
| Priority 2 | Single select | `priority_2` |
| Strongest | Single select | `strongest` |
| Not sure count | Number | `not_sure_count` |
| Visibility flag | Checkbox | `visibility_flag` |
| Complexity | Single select | `complexity` |
| Readiness | Single select | `readiness` |
| Pathway | Single select | `pathway` |
| Org type | Single select | `qual__org_type` |
| Team size | Single select | `qual__team_size` |
| Scope | Single select | `qual__scope` |
| Platforms | Long text (or Multiple select) | `qual__platforms` |
| Timeline | Single select | `qual__timeline` |
| Budget | Single select | `qual__budget` |
| Note | Long text | `qual__note` |
| Answers (JSON) | Long text | `answers_json` |
| Results link | URL | `results_url` |

For single-select fields, add the options exactly as listed in Step 0a, so a new value never fails to match. Single line text everywhere is the simpler, more forgiving choice.

---

## Step 1: Webhooks by Zapier → Catch Hook

1. Create a Zap. For the trigger, choose **Webhooks by Zapier → Catch Hook**.
2. Leave "Pick off a Child Key" blank and click Continue.
3. **Copy the webhook URL** and paste it into `WEBHOOK_URL` in `src/config.js`.
4. Open the assessment (locally or on the site), complete it with **consent ticked**, then click **Test trigger** in Zapier. You should see fields such as `contact__email`, `scores__overall` and `answers__S1__label`.
   - If you see only a `querystring` field and no data, see Troubleshooting.

## Step 2: Filter (consent)

Add **Filter by Zapier**: only continue if `consent` (Boolean) **is true**.

(The app already sends nothing without consent. This filter is a second safeguard.)

## Step 3: Formatter: date for Brevo

Brevo date attributes need `YYYY-MM-DD`. The webhook sends a full ISO timestamp.

Add **Formatter by Zapier → Date / Time → Format**:
- Input: `submitted_at`
- To format: `YYYY-MM-DD`
- To timezone: your timezone

## Step 4: Formatter: Lookup Tables for Brevo categories

Brevo's API sets a category attribute by its **option number**, not its label. Sending the label text is the most common reason category fields stay blank or the step errors. For each category attribute, add one **Formatter by Zapier → Utilities → Lookup Table** step:
- Lookup Key: the webhook field, for example `maturity`.
- Lookup Table: each label from Step 0a on the left, its number on the right.
- Fallback Value: leave blank.

You need 9 lookups:

| Lookup | Webhook field |
|---|---|
| RIA_MATURITY | `maturity` |
| RIA_PRIORITY | `priority` |
| RIA_PRIORITY_2 | `priority_2` |
| RIA_COMPLEXITY | `complexity` |
| RIA_READINESS | `readiness` |
| RIA_PATHWAY | `pathway` |
| ORG_TYPE | `qual__org_type` |
| TEAM_SIZE | `qual__team_size` |
| RIA_SCOPE | `qual__scope` |

Before building all nine, **test with one.** Map the label text straight into RIA_MATURITY in Step 5 and run a test:
- If the Brevo contact shows "Foundational", Zapier's Brevo action is translating labels for you, and you can skip the lookups.
- If the field is empty or the step errors, use the lookups.

Using Text attributes instead of Category avoids all of this, at the cost of Brevo's dropdown filtering.

## Step 5: Brevo → Create or Update Contact

Choose **Brevo → Create or Update Contact**. Do not use "Add contact": that action fails with "Contact already exist" for repeat visitors.

Then set the fields:
- **Email:** `contact__email`
- **List:** `Assessment – Completed`
- **Update existing contact:** yes
- **Attributes:** map each one as below.

| Brevo attribute | Map from |
|---|---|
| FIRSTNAME | `contact__first_name` |
| LASTNAME | `contact__last_name` |
| RIA_OVERALL | `scores__overall` |
| RIA_STRATEGY | `scores__strategy` |
| RIA_REVENUE | `scores__revenue` |
| RIA_SYSTEMS | `scores__systems` |
| RIA_OPERATIONS | `scores__operations` |
| RIA_NOT_SURE | `not_sure_count` |
| RIA_MATURITY … RIA_SCOPE (all 9 categories) | the matching Lookup Table output (or the label, if your one-attribute test passed) |
| PLATFORMS | `qual__platforms` (arrives comma-separated) |
| RIA_NOTE | `qual__note` |
| RIA_DATE | Formatter date output from Step 3 |
| RIA_RESULTS_URL | `results_url` |

If your Brevo account has organization and job title attributes (for example COMPANY and JOB_TITLE), map `contact__organization` and `contact__role` to them too.

## Step 5b: Put the results link in the email

Every submission sends `results_url`, a personal link such as
`https://resinnovation.org/your-assessment-page/?ria=WzEs…` (usually 150–300 characters).
Opening it shows that person's results screen, with the **Download my report (PDF)** and **Book a call** buttons, so the email only needs this one link.

**Steps:**
1. In Brevo, create the RIA_RESULTS_URL attribute (Text) and map it in the Brevo step (both are listed above).
2. In your Brevo email (template or automation), add a button:
   - Text: "View your results"
   - Link: `{{ contact.RIA_RESULTS_URL }}`
3. Send the email from a Brevo automation:
   - Trigger: "Contact added to list: Assessment – Completed".
   - The attribute is saved in the same step that adds the contact to the list, so it's there when the email sends.
4. **Test once end to end.** Submit the assessment with your own email and confirm:
   - the Brevo contact shows the whole link (nothing cut off at the end)
   - the email button opens your results
   - the PDF downloads from that page

What to know about these links:
- **Who can see them:** anyone with the link can see those results. That's the same as forwarding the PDF.
- **What's in them:** the respondent's answers, name, organization, role and scope. Never their email address or other details.
- **Lifetime:** links can't be revoked, and they don't expire.
- **Same page:** the link opens the same WordPress page as the assessment. No extra page or upload is needed. If you move the assessment to a new address, old links stop working unless you redirect the old address.
- **Short alternative:** if Brevo ever cuts the link short, add a **URL Shortener by Zapier** step on `results_url` first, then send the short link.

## Step 6: Airtable → Create Record

Choose **Airtable → Create Record**, base → table **Assessments**, and map each field as listed in Step 0b.

## Step 7 (optional): Alert when readiness = Ready

1. Add **Filter by Zapier**: `readiness` (Text) **exactly matches** `Ready`. This filter only stops the steps after it, so Brevo and Airtable have already run.
2. Add **Email by Zapier → Send Outbound Email**:
   - To: your address
   - Subject: `Assessment: {{contact__organization}} is Ready ({{pathway}})`
   - Body: name, email, role, overall score, priority, timeline, budget and note.

Turn the Zap **on**. A Zap that is off does not store submissions for later; they are lost.

---

## What commonly breaks this connection

1. **Category label mismatch.** Brevo ignores or rejects a value that doesn't match an option exactly. Watch:
   - "2–10" with an en dash versus "2-10" with a hyphen
   - "Strategy & Offer" with the ampersand
   - "Systems, Data & Integration" with its comma
   - trailing spaces

   Fix by copying labels from this file, or use the Lookup Tables in Step 4.
2. **Number versus label for categories.** See Step 4.
3. **Email already exists.** Use **Create or Update Contact**, not "Add contact".
4. **Date format.** RIA_DATE must be `YYYY-MM-DD` (Step 3).
5. **Attribute renamed or not created before mapping.** Create the attributes first, then click "Refresh fields" in the Zapier Brevo step.
6. **Blocklisted or unsubscribed contacts.** Brevo updates their attributes and list membership, but they won't receive marketing email. That is expected.
7. **Webhook URL changed.** Duplicating or rebuilding the Zap creates a new Catch Hook URL. Update `WEBHOOK_URL` and re-upload `src/config.js`.
8. **API key in the browser.** Never call `api.brevo.com` from front-end code:
   - The key would be public.
   - Brevo's "authorized IPs" setting blocks visitors' browsers.
   - The browser's CORS rules block the call.

   This app only talks to Zapier.

## Troubleshooting the Catch Hook

- **No data, or only `querystring`, in the trigger test.** Make sure the test submission happened *after* you clicked Test trigger, with consent ticked. If the fields still don't parse:
  1. Switch the trigger to **Catch Raw Hook**.
  2. Add a **Code by Zapier (JavaScript)** step with `return JSON.parse(inputData.raw_body);`, taking `raw_body` as input.
  3. Map from that step instead.
- **You want to see what was sent.** Open the browser DevTools Network tab. The request goes to `hooks.zapier.com` with the JSON body. The app can't read Zapier's reply, by design (`no-cors`), so it never reports Zapier errors to the visitor.
