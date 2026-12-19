# Business Systems Assessment (Resilient Innovation)

A static web app with no backend. A visitor answers 16 scored questions and 8 qualification questions, sees their results right away, and downloads a branded PDF report. With consent, the results are POSTed to a Zapier Catch Hook, which updates Brevo and Airtable. See [ZAPIER_SETUP.md](ZAPIER_SETUP.md).

No API keys are anywhere in this code. Zapier holds the Brevo and Airtable credentials.

## What's here

| Path | What it is |
|---|---|
| `index.html`, `styles.css` | The page. |
| `src/content.js` | All question and results copy (exact approved text). |
| `src/scoring.js` | Pure scoring module: pillar scores, maturity, priority, pathway, webhook payload. |
| `src/config.js` | **The only file you normally edit**: webhook URL, booking URL, case study URLs. |
| `src/app.js` | Question flow, validation, results screen. |
| `src/charts.js` | Radar and gauge as SVG, shared by the screen and the PDF. |
| `src/pdf.js` | In-browser PDF report. |
| `src/webhook.js` | Zapier POST with a single retry. |
| `src/track.js` | `track()` analytics hook. |
| `assets/fonts/` | Inter and Space Grotesk TTFs (from Google Fonts), embedded in the PDF. |
| `assets/ri-logo.png` | **TODO: add your logo here.** Until then a plain "RI" text mark is used. |
| `vendor/` | jsPDF 4.2.1 and svg2pdf.js 2.9.0 (MIT), loaded only when someone downloads the PDF. |
| `tests/` | Unit tests and the two test respondents (fixtures). |
| `samples/` | Sample PDFs: low scorer and high scorer. |
| `dist/ri-assessment-snippet.html` | **The whole assessment as one paste-in HTML block** (built by `npm run build:snippet`). |
| `embed/elementor-embed.html` | The iframe snippet, if you host the folder instead. |

## Run it locally

You need Node.js 18 or newer. There is nothing to install.

```bash
cd assessment
npm run serve        # http://localhost:8080
npm test             # scoring unit tests
```

The page uses ES modules, so open it through the server, not by double-clicking `index.html`.

To rebuild the sample PDFs, install Playwright once, then run the sample script:

```bash
npm i -D playwright && npx playwright install chromium
npm run samples      # writes samples/sample-low-scorer.pdf and sample-high-scorer.pdf
```

## Configuration (`src/config.js`)

| Constant | What to put there |
|---|---|
| `WEBHOOK_URL` | Your Zapier Catch Hook URL (`https://hooks.zapier.com/hooks/catch/…`). While it still starts with `TODO`, nothing is sent and the browser console says so. |
| `BOOKING_URL` | Your booking page. Used by the "Book a call" button and in the PDF. |
| `CASE_STUDY_URLS` | One URL per "Suggested next step" resource. A link that is blank or still `TODO` shows as plain text. |
| `LOGO_URL` | Defaults to `assets/ri-logo.png`. |

The copy lives in `src/content.js`. The empty `MATURITY_DESCRIPTIONS` there are a TODO: when you fill them in, they appear in the PDF's pillar cards and in the "How to read your scores" table.

## Quickest option: paste one HTML block into Elementor

`dist/ri-assessment-snippet.html` is the whole assessment as a single block of HTML. Nothing needs uploading except your logo.

1. **Upload the logo** to the Media Library and copy its file URL.
2. **Open the snippet** `dist/ri-assessment-snippet.html` in a text editor. In the first `<script>` block at the top, fill in:
   - `WEBHOOK_URL`
   - `BOOKING_URL`
   - `LOGO_URL` (the URL you just copied)
   - the case study URLs
3. **Paste the block.** In Elementor, drag an **HTML** widget onto the page and paste the entire file, from the first line to the last.
4. **Check the result.** Update the page, open it in a private window, and complete the assessment once. Confirm the PDF downloads and that Zapier receives the submission.

How it works:
- Every style is scoped to `#ri-assessment`, with a reset, so your theme can't restyle the assessment and the assessment doesn't restyle your page.
- The PDF libraries load from jsDelivr with integrity hashes, and the PDF fonts load from Google Fonts. Both load only when someone clicks Download.

Gotchas:
- **One assessment per page.** Only paste the snippet once on a page.
- **Your WordPress role.** It must be allowed to post scripts (`unfiltered_html`). Administrators on a normal, single-site install can. If the scripts vanish after saving, that's the cause.
- **Optimization plugins** (WP Rocket "Delay JavaScript", Autoptimize, LiteSpeed and similar) can delay or combine inline scripts and break the page. If the Start button does nothing, exclude this page or the `RI_ASSESSMENT_CONFIG` script from those features.
- **Settings live in the pasted block.** After changing code in `src/`, run `npm run build:snippet` and paste the new file. Keep your settings from the old block.

## Alternative: upload the folder and embed with an iframe

Instead of pasting the snippet, you can upload the app as files and show it in an **iframe**. The iframe fully isolates it from your theme.

1. **Set the config.** Fill in `WEBHOOK_URL` and `BOOKING_URL` in `src/config.js`, and drop your logo in at `assets/ri-logo.png`.
2. **Upload the folder.** Upload these items from `assessment/` to your web host, keeping the folder structure: `index.html`, `styles.css`, `src/`, `assets/`, `vendor/`. A folder such as `public_html/ri-assessment/` works, uploaded through your host's File Manager or SFTP. You don't need `tests/`, `scripts/`, `samples/` or `embed/` on the server.
   Check that `https://resinnovation.org/ri-assessment/index.html` opens and works on its own.
   (Any static host works too, such as GitHub Pages or Netlify. Hosting on your own domain keeps everything first-party.)
3. **Add the widget.** In Elementor, edit the page, drag in an **HTML** widget, and paste the full contents of `embed/elementor-embed.html`.
4. **Point the snippet at your copy.** If you used a different folder, change the URL in both places in the snippet.
5. **Set the layout.** In the section's layout settings, set Content Width to Full Width or Boxed (1140px). The iframe resizes its own height automatically.
6. **Publish and test.** Publish, then complete the assessment once and check that:
   - the PDF downloads
   - "Book a call" opens in a new tab
   - Zapier shows the test submission

Notes:
- Don't add a `sandbox` attribute to the iframe. It would block the PDF download and the new-tab links.
- Some security plugins send `X-Frame-Options: SAMEORIGIN`. That's fine when the assessment is on the same domain. If you host it elsewhere, allow framing from resinnovation.org.

## Analytics

`track(event, params)` in `src/track.js` emits four events:

| Event | When it fires | Params |
|---|---|---|
| `assessment_start` | Start button pressed | none |
| `step_complete` | Each of the 5 steps completed | `{ step, step_name }` |
| `assessment_submit` | Results shown | `{ overall, maturity, priority, consent }` |
| `pdf_download` | Report downloaded | `{ overall }` |
| `results_link_open` | Someone opened a personal results link | `{ overall }` |

Inside the iframe, each event is posted to the parent page. The Elementor snippet forwards it to `gtag()` if GA4 is installed on the WordPress page. To wire GA4 later, install GA4 on the site and register these as custom events. No change is needed here.

## How the data is sent

- The webhook only fires when the consent box is ticked. Without consent, nothing is sent, but the person still sees results and can download the PDF.
- The JSON is sent as `text/plain`, which avoids the CORS preflight request that Zapier hooks reject. Zapier still parses the fields.
- If the network request fails, it retries once after 2 seconds, then logs the error to the console. Results are always shown regardless.
- The submit button is disabled after the first click.
- `results_url` is a personal link (`?ria=…`) that reopens the person's results and PDF button on the same page. Use it in your Brevo email; see ZAPIER_SETUP.md, Step 5b. When the app runs in an iframe, set `RESULTS_PAGE_URL` to the WordPress page that holds the iframe.
- The payload matches the brief's shape, plus one extra field, `answers_json` (the `answers` object as a string). Zapier flattens nested JSON, and Airtable needs the raw answers in one field.

## Browser support

Tested in Chromium, by keyboard only, at 375px and 1280px. It targets current Chrome, Safari (15.4 and later) and Firefox (121 and later), but Safari and Firefox still need a manual check before launch.
