# Revenue Infrastructure Calculator (ric-1.0.0)

A free, public, two-part calculator for e-commerce and event businesses, built by Resilient
Innovation and powered by The Boiler Room methodology.
- **Part One** sizes revenue opportunities from a few numbers.
- **Part Two** checks which workflows are in place and produces a build list, a recommendation and
  a branded PDF.

It is a static front end with no backend: TypeScript, Vite and Vitest. Submissions POST to a Zapier
Catch Raw Hook, and Zapier holds every Airtable and Brevo credential.

## Commands

```bash
npm install
npm test                # engine tests (Section 14 T1–T17, plus extra paths)
npm run coverage        # engine coverage
npm run dev             # local dev server
npm run build           # dist/: ric-calculator.js + ric-calculator.css + lazy PDF chunk + index.html
npm run build:snippet   # dist/ric-elementor-snippet.html: one block for an Elementor HTML widget
```

## Embedding in WordPress

**Option A: single block (recommended, same as the Free Assessment).** Run `npm run build:snippet`,
open `dist/ric-elementor-snippet.html`, and fill in the settings block at the top:
- `webhook_url`
- `privacy_url`
- the booking links

Then paste the whole file into one Elementor **HTML** widget. All CSS is scoped under `#ric-app`.

**Option B: iframe.** Upload `dist/` to a folder on your site, for example `/tools/ric/`. Set the
same values in `index.html` with a `window.RIC_CONFIG = {...}` script before the bundle, then
paste `embed/iframe-embed.html` into an Elementor HTML widget. The frame resizes itself via
`postMessage`, and UTM parameters on the host page pass through.

**Shortcode-loaded script.** Upload `ric-calculator.js` and `ric-calculator.css` to the media
library and output them from a shortcode with `<div id="ric-app"></div>`. This behaves the same as
Option A.

## Layout

```
src/engine/    pure functions: inputs, applicability, classify, packages, cashflow, findings,
               buildlist, recommend, payload, index (runAssessment)
src/config/    versioned JSON: library, assumptions, packages, questionnaire, services, findings,
               plus runtime.json
src/ui/        screens, autosave, results, inline SVG charts, scoped CSS
src/pdf/       the PDF document, drawn from the same Result object as the screen
src/integrations/submit.ts   Zapier POST, retry with backoff, localStorage queue, sendBeacon
tests/         Vitest fixtures (tests/fixtures/*.json) and tests
docs/          ZAPIER_SETUP, AIRTABLE_FIELDS, BREVO_ATTRIBUTES, CONFIG_GUIDE, REUSE_TEST_LOG
embed/         iframe embed snippet
```

## Where the build differs from the spec, and why

1. **T2 P6 and T14 P2 revenue.** The spec's expected revenue multiplies ticket and buyer counts
   that were already rounded to 2 decimals. Section 6.2 says values stay unrounded internally, so
   the engine does that, and the tests assert the exact values:

   | Case | Spec | Engine (exact) |
   |---|---|---|
   | T2 P6 conservative | $1,903.55 | $1,903.49 |
   | T2 P6 moderate | $3,764.75 | $3,764.52 |
   | T2 P6 higher | $7,362.85 | $7,362.58 |
   | T14 P2 conservative | $2,327.0 | $2,327.17 |
   | T14 P2 moderate | $5,770.1 | $5,770.23 |
   | T14 P2 higher | $11,383.5 | $11,383.55 |

   Ticket and buyer counts match the spec to ±0.01, and every displayed (nearest-$100) figure is
   the same either way.
2. **Build-list tie-break.** T1 expects "R2 and CD4 … in library order", but in library order CD4
   comes before R2. The engine breaks ties by the package's supporting-workflow order
   (CD2, R2, R1, CD4), which gives the expected R2 → CD4.
3. **Enablement and performance in Tiers 2–3.** To get T1's expected list ("Later: RA1, RA2";
   projected automation 15/20), enablement workflows enter the build list only through dependency
   gates, foundational findings or Tier 4 measurement. Performance packages (P5) aren't in Tier 3.
   Verify actions skip enablement rows. Both rules are config settings in `findings.*.json`.
4. **T2 findings.** T2 lists F2 and F3. F4 (D5 = 0), F5 (P9 not modeled), F6 (5 manual) and F7
   also trigger under the stated rules, so they are shown too. F2 and F3 are the ones that lead
   the build list (Tier 0).
5. **Manual count (F6, non-revenue value)** excludes enablement rows. E1 manual has its own benefit
   line.
6. **Population zero.** A package whose population input is 0 is not modeled, with no dollar
   value. This is how T4's P2 works, and it is applied to every package.
7. **T12 outlook.** For the high tier, the outlook compares capacity with the Custom Systems price
   ($5,000), so T12 shows `below_starting_price`.
8. **Part One snapshot** runs the engine with every applicable workflow treated as Missing, matching
   the banner "assumes the related workflows are not already automated".

## Open items for RI

- **Zapier hook URL:** set `webhook_url` in the snippet settings block. The Zap steps are in
  `docs/ZAPIER_SETUP.md`.
- **Privacy policy URL:** set `privacy_url`. It is shown next to every email field.
- **Service booking links:** Campaign Engine, Revenue Engine, Custom, Diagnostic, Workshop. Until
  then the buttons read "link coming soon". The strategy session uses your Google Calendar link.
- **Draft copy and bounds** listed at the end of `docs/CONFIG_GUIDE.md`.
- **Pre-launch gates** (spec Section 18): verify A1; approve the scenario rates; legal review of the
  disclaimer and consent text (the consent wording is a draft); whether scoping conversations are
  free.
- **Device checks still pending:** iOS Safari, Android Chrome, desktop Safari, Firefox, Edge. Also
  the live Zapier, Airtable and Brevo tests in `docs/REUSE_TEST_LOG.md`.
