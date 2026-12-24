# Airtable: Assessments table fields

The calculator writes **one record per submission** to the existing **Assessments** table. Partial
and complete share a Submission ID, so the second write updates the first record. Add only the
fields below that the table doesn't already have, and reuse existing engine fields. Don't create
one record per workflow: a linked Workflow Evaluations table is deferred, and the Payload JSON
holds everything needed to back-fill it later.

"Step 1b" means the Code by Zapier step in `ZAPIER_SETUP.md`.

| Airtable field | Type | Step 1b output | Notes |
|---|---|---|---|
| Submission ID | Single line text (primary lookup) | `submission_id` | Find Record searches this |
| Assessment Type | Single select | `assessment_type` | `revenue_infrastructure_calculator` |
| Assessment Version | Single line text | `assessment_version` | `ric-1.0.0` |
| Library Version | Single line text | `library_version` | |
| Assumptions Version | Single line text | `assumptions_version` | |
| Questionnaire Version | Single line text | `questionnaire_version` | |
| Evaluator Type | Single select | `evaluator_type` | `self` |
| Status | Single select: Partial, Complete | `status` | Map `partial` → Partial, `complete` → Complete. Never moves backward (see the Path A filter) |
| Part Completed | Number | `part_completed` | 1 or 2 |
| Started At | Date/time | `started_at` | ISO-8601 |
| Submitted At | Date/time | `submitted_at` | |
| Email | Email | `email` | Blank for anonymous completes |
| First Name | Single line text | `first_name` | |
| Business Name | Single line text | `business_name` | |
| Marketing Consent | Checkbox | `consent_marketing` | |
| Revenue Model | Single select | `revenue_model` | ecommerce / events |
| Platform | Single select | `platform` | e.g. shopify, stripe_payment_links |
| Email Platform | Single select | `email_platform` | e.g. klaviyo, none |
| Revenue Range | Single select | `revenue_range` | under-50k, 50-150k, 150-500k, 500k-1m, 1-5m, 5m-plus |
| Headline Package | Single line text | `headline_id` | A package ID (P1–P9) or, when nothing is priced, a finding ID (F1, F2, F3, F8, F4) |
| Headline Moderate ($) | Currency | `headline_moderate` | Blank when the headline is a finding |
| Headline Low ($) | Currency | `headline_low` | Conservative scenario |
| Headline High ($) | Currency | `headline_high` | Higher scenario |
| Solution | Single select | `solution` | campaign_engine, revenue_engine, custom, diagnostic, optimization |
| Investment Outlook | Single select | `outlook` | supported_conservative, supported_moderate, below_starting_price, not_calculable, not_applicable |
| Capacity Moderate T12 ($) | Currency | `capacity_moderate_t12` | The capacity package only; never a sum |
| Readiness | Single select | `readiness` | ready, ready_with_prerequisites, not_ready |
| Next Action | Single select | `next_action` | book_diagnostic, join_workshop, book_strategy_session, book_scoping, validate_business_case |
| Complexity Tier | Single select | `complexity_tier` | unclear, high, moderate, low |
| Automation Coverage (%) | Percent | `automation_coverage` | Decimal; Airtable shows 0.3 as 30% |
| Unknown Count | Number | `unknown_count` | |
| Overrides Used | Checkbox | `overrides_used` | |
| UTM Source | Single line text | `utm_source` | |
| UTM Medium | Single line text | `utm_medium` | |
| UTM Campaign | Single line text | `utm_campaign` | |
| Event Code | Single line text | `event_code` | Default `webinar-2027-02`, or `?event_code=` from the page URL |
| Payload JSON | Long text | `payload_json` | The whole payload. Kept under 100,000 characters by the browser (about 11,000 is typical) |
| Previous Assessment ID | Single line text | (not mapped) | Reserved for re-assessments |

For single-select fields, turn on "create new options" in the Zap step, or pre-create the values
listed above.
