# Brevo contact attributes

Brevo receives **contact and segmentation attributes only**: no dollar figures, no inputs, no JSON.
The Zap reaches Brevo only when there is an email **and** marketing consent is ticked.

Pre-create these in Brevo (**Contacts → Settings → Contact attributes**) before turning the Zap
on. "Step 1b" means the Code by Zapier step in `ZAPIER_SETUP.md`.

| Attribute | Brevo type | Step 1b output | Values |
|---|---|---|---|
| FIRSTNAME | Text | `first_name` | (existing attribute) |
| COMPANY | Text | `business_name` | |
| RIC_SUBMISSION_ID | Text | `submission_id` | UUID |
| RIC_STATUS | Category | `status` | partial, complete |
| RIC_MODEL | Category | `revenue_model` | ecommerce, events |
| RIC_REVENUE_RANGE | Category | `revenue_range` | under-50k, 50-150k, 150-500k, 500k-1m, 1-5m, 5m-plus |
| RIC_HEADLINE | Category | `headline_id` | P1, P2, P3, P4, P6, P7, P8, P9, F1, F2, F3, F4, F8 |
| RIC_SOLUTION | Category | `solution` | campaign_engine, revenue_engine, custom, diagnostic, optimization |
| RIC_OUTLOOK | Category | `outlook` | supported_conservative, supported_moderate, below_starting_price, not_calculable, not_applicable |
| RIC_READINESS | Category | `readiness` | ready, ready_with_prerequisites, not_ready |
| RIC_NEXT_ACTION | Category | `next_action` | book_diagnostic, join_workshop, book_strategy_session, book_scoping, validate_business_case |
| RIC_COMPLEXITY | Category | `complexity_tier` | unclear, high, moderate, low |
| RIC_DATE | Date | `ric_date` | YYYY-MM-DD from submitted_at |
| RIC_EVENT_CODE | Text | `event_code` | e.g. webinar-2027-02 |

Notes:
- Partial (Part One) payloads have no solution, outlook, readiness, next action or complexity.
  Those attributes arrive blank, so leave "update empty values" **off** in the Brevo step, or a
  partial could blank out values already set. (A partial never follows a complete for the same
  person, but this is a cheap safeguard.)
- Brevo category attributes need every value pre-created. Paste the lists above exactly; the keys
  are lowercase with underscores.
- Lists: "RIC: Snapshot (Part One)" for partial, "RIC: Full report" for complete.
