# Config guide: how RI changes rates, prices, copy and library entries

Everything the engine uses lives in `src/config/`. The engine (`src/engine/`) holds no rates,
thresholds, prices, workflow lists or labels. It does name the specific inputs and workflows its
formulas and finding rules are defined on: EC5 in the P1 formula, FD1 in rule F1, C1 for the
effectiveness check. Changing what those rules mean is a code change, not a config change.

| File | What it holds |
|---|---|
| `library.v1.0.0.json` | The Workflow Library: 27 workflows, stages, applicability rules, stage action text |
| `assumptions.v1.0.0.json` | The financial assumptions register (A1–A16), source labels, adjustment bounds |
| `packages.v1.0.0.json` | Opportunity packages P1–P10, dependency gates, status and note copy |
| `questionnaire.v1.0.0.json` | Every question, option, hint, data-collection action and validation rule |
| `services.v1.0.0.json` | Services and reference prices, complexity, readiness and next-action rules, reason copy |
| `findings.v1.0.0.json` | Foundational finding templates, headline ranking, build-list rules and labels |
| `runtime.json` | Not versioned methodology: webhook URL, privacy URL, booking links, PDF asset URLs |

## Versioning rule

When you change any methodology file, **don't edit it in place**. Instead:

1. Copy it to the next version, for example `assumptions.v1.0.0.json` → `assumptions.v1.1.0.json`.
2. Change the version field inside the file (`"assumptions_version": "1.1.0"`).
3. Point the import in `src/engine/config.ts` at the new file.
4. Run `npm test`. If an expected value in `tests/` changes, decide whether that's intended, and
   update the test with a comment saying why.
5. If the calculator's behaviour changed, bump `ASSESSMENT_VERSION` in `src/engine/config.ts`
   (for example `ric-1.1.0`).
6. Rebuild: `npm run build` and `npm run build:snippet`. Re-paste the snippet.

Old files stay in the repo so any past payload's four version stamps can be traced back.

Use semantic versions:
- patch (1.0.1): copy fixes
- minor (1.1.0): a rate or price change
- major (2.0.0): a schema change

## Common changes

**Change a scenario rate.** In `assumptions.*.json`, edit `values.conservative`, `moderate` or
`higher`. Units:

| unit | Stored as | Example |
|---|---|---|
| `pct` | decimal | 0.02 = 2% |
| `relative_pct` | decimal | 0.10 = +10% relative |
| `points` | percentage points | 4 = +4 points |
| `count` | plain number | 1 |

`min`, `max` and `step` bound the "Adjust assumptions" panel. **The current bounds are draft
values; RI should set them.**

**Verify A1 (pre-launch gate).** If the Klaviyo 2024 source and its denominator are verified, set
`"verified": true` on A1. The P1 label then reads "Published benchmark", and C1 can be evaluated
as Effective or Underperforming. If they can't be verified, set:

```json
"type": "ri_scenario",
"value_types": null,
"label_override": "Hypothetical scenario"
```

**Change a service price.** In `services.*.json` → `services.<key>`, edit `price` (used for the
outlook comparison) **and** `price_label` (the text shown). Keep both in step.

**Add booking links.** In `runtime.json` → `service_urls`, or in the snippet's settings block.
`TODO` shows the button as "link coming soon".

**Change copy.** Finding text, stage actions, reasons, status explanations and next-action text
are all in config. `{placeholders}` in braces are filled by the engine; keep them.

**Add a workflow.** Add a record to `library.*.json` → `workflows` with a new, never-used ID. To
remove one, set `"status": "retired"`; never delete or reuse an ID. If it belongs to a package,
add it to that package's `supporting` (and `core` if it's a core workflow) in `packages.*.json`.
Package tiers use the `supporting` order as the tie-break.

**Turn on the P9 proxy.** In `assumptions.*.json`, set A11 `"enabled": true`. P9 then models
with A1's values and the label "Proxy: not an event benchmark".

## Draft content to review (marked in the files' `_note` fields)

- Workflow `plain_name` and one-line `description` for each library row
- `stage_actions` text: one template per state, the same across stages
- Data-collection actions for every input except EC7, which the spec supplied
- Solution reason bullets, outlook, readiness and status explanation text
- A9 mapping: single/annual and paid experiences count as "annual types" (k = 1); recurring
  community and workshops/programs count as "recurring" (k = 2)
- EC10 "Some products" is treated like "Yes" for the `consumable` and restock rules
- Adjustment bounds (min/max/step) for each user-adjustable assumption
