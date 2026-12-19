// Builds dist/ri-assessment-snippet.html: the whole assessment as one block of
// HTML to paste into an Elementor "HTML" widget (no iframe, no uploads needed
// except the logo). Run: npm run build:snippet
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SCOPE = '#ri-assessment';

// Public copies of the PDF libraries (byte-identical to vendor/, so the SRI
// hashes below are computed from the local files) and the Google Fonts TTFs.
const CDN = {
  jspdf: 'https://cdn.jsdelivr.net/npm/jspdf@4.2.1/dist/jspdf.umd.min.js',
  svg2pdf: 'https://cdn.jsdelivr.net/npm/svg2pdf.js@2.9.0/dist/svg2pdf.umd.min.js',
};
const FONTS = {
  'Inter-Regular.ttf': 'https://fonts.gstatic.com/s/inter/v21/UcCO3FwrK3iLTeHuS_nVMrMxCp50SjIw2boKoduKmMEVuLyfMZg.ttf',
  'Inter-SemiBold.ttf': 'https://fonts.gstatic.com/s/inter/v21/UcCO3FwrK3iLTeHuS_nVMrMxCp50SjIw2boKoduKmMEVuGKYMZg.ttf',
  'SpaceGrotesk-Medium.ttf': 'https://fonts.gstatic.com/s/spacegrotesk/v22/V8mQoQDjQSkFtoMM3T6r8E7mF71Q-gOoraIAEj7aUUsj.ttf',
  'SpaceGrotesk-Bold.ttf': 'https://fonts.gstatic.com/s/spacegrotesk/v22/V8mQoQDjQSkFtoMM3T6r8E7mF71Q-gOoraIAEj4PVksj.ttf',
};

const sri = async (file) => `sha384-${createHash('sha384').update(await readFile(join(ROOT, file))).digest('base64')}`;

// ---- CSS: scope every rule under #ri-assessment, rem → px -------------------
function scopeSelector(sel) {
  sel = sel.trim();
  if ([':root', 'html', 'body', '#app', 'main'].includes(sel)) return SCOPE;
  if (sel === '*' || sel.startsWith('*::')) return `${SCOPE} ${sel}`;
  return `${SCOPE} ${sel}`;
}
function scopeCss(css) {
  css = css.replace(/\/\*[\s\S]*?\*\//g, '');
  let out = '', i = 0;
  while (i < css.length) {
    const open = css.indexOf('{', i);
    if (open === -1) break;
    const head = css.slice(i, open).trim();
    // find the matching close brace
    let depth = 1, j = open + 1;
    while (depth && j < css.length) { if (css[j] === '{') depth++; else if (css[j] === '}') depth--; j++; }
    const body = css.slice(open + 1, j - 1);
    if (head.startsWith('@media') || head.startsWith('@supports')) out += `${head}{${scopeCss(body)}}\n`;
    else if (head.startsWith('@')) out += `${head}{${body}}\n`;
    else out += `${head.split(',').map(scopeSelector).join(',')}{${body.trim()}}\n`;
    i = j;
  }
  return out;
}
const remToPx = (css) => css.replace(/(-?\d*\.?\d+)rem\b/g, (_, n) => `${+(n * 16).toFixed(2)}px`);

// Neutralise common theme / Elementor styles on the elements we use.
const RESET = `
${SCOPE}{all:initial;display:block;box-sizing:border-box;font:400 16px/1.55 'Inter',system-ui,-apple-system,'Segoe UI',sans-serif;color:#2B3440;text-align:left}
${SCOPE} :where(div,section,nav,ol,ul,li,p,h1,h2,h3,form,fieldset,legend,label,span,strong,a,button,input,textarea,svg){
  font-family:inherit;letter-spacing:normal;text-transform:none;text-shadow:none;text-decoration:none;text-align:inherit;
  line-height:inherit;font-style:normal;float:none;max-height:none;min-height:0;box-shadow:none;background-image:none;
  font-size:inherit;font-weight:inherit;color:inherit;height:auto;width:auto;max-width:none;margin:0;padding:0;border:0;border-radius:0;background-color:transparent;outline:0;position:static;transform:none}
${SCOPE} :where(button,input,textarea){font-size:16px;line-height:1.4;margin:0}
${SCOPE} :where(input[type=radio],input[type=checkbox]){appearance:auto;-webkit-appearance:auto;position:static;opacity:1;clip:auto;border:initial;background:initial;padding:0}
${SCOPE} :where(ul,ol){margin:0;padding:0}
${SCOPE} :where(a){text-decoration:underline}
${SCOPE} :where(svg){max-width:100%}
`;
const ROOT_LAYOUT = `
${SCOPE}{max-width:1040px;margin:0 auto;padding:32px 20px 64px;background:#F4F6EF;outline:none}
@media (max-width:480px){${SCOPE}{padding:20px 14px 48px}}
${SCOPE} .wrap{max-width:none;padding:0}
`;

const rawCss = await readFile(join(ROOT, 'styles.css'), 'utf8');
const css = RESET + remToPx(scopeCss(rawCss)) + ROOT_LAYOUT;

// ---- JS bundle ------------------------------------------------------------------
const result = await build({
  entryPoints: [join(ROOT, 'src/app.js')], bundle: true, format: 'iife', target: 'es2019',
  minify: true, write: false, legalComments: 'none',
});
const js = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');

const logoDataUri = `data:image/png;base64,${(await readFile(join(ROOT, 'assets/ri-logo.png'))).toString('base64')}`;

const pdfAssets = {
  jspdf: CDN.jspdf, svg2pdf: CDN.svg2pdf, fonts: FONTS,
  integrity: { [CDN.jspdf]: await sri('vendor/jspdf.umd.min.js'), [CDN.svg2pdf]: await sri('vendor/svg2pdf.umd.min.js') },
};

const html = `<!-- ============================================================
  Resilient Innovation · Business Systems Assessment
  Paste this WHOLE block into one Elementor "HTML" widget.
  Edit only the settings in the first <script> below.
  Generated by assessment/scripts/build-snippet.js. Don't edit the rest by hand.
============================================================ -->
<script>
window.RI_ASSESSMENT_CONFIG = {
  // Zapier Catch Hook URL. Nothing is sent while this starts with "TODO".
  WEBHOOK_URL: 'TODO: https://hooks.zapier.com/hooks/catch/XXXXXX/XXXXXX/',

  // "Book a call" link (results screen and PDF).
  BOOKING_URL: 'https://calendar.app.google/D7xo3R4H2ydD5M9z5',

  // Logo for the PDF. Leave '' to use the Resilient Innovation logo built into
  // this block, or put the full URL of another PNG/JPG (circular mark, white background).
  LOGO_URL: '',

  // "Suggested next step" links. Leave 'TODO' to show plain, unlinked text.
  CASE_STUDY_URLS: {
    beforeYouSpendOnAds: 'TODO',
    revenueEngine: 'TODO',
    beforeYouMigrateYourCrm: 'TODO',
    systemsImplementation: 'TODO',
    whenYourCalendarIsFull: 'TODO',
    foundationBuild: 'TODO',
  },

  // Page that personal results links point to. Leave '' to use this page.
  RESULTS_PAGE_URL: '',

  // Pixels to leave above the assessment when it scrolls to each new step
  // (height of your sticky site header).
  SCROLL_OFFSET: 100,
};
</script>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&family=Space+Grotesk:wght@500;700&display=swap">
<style>
${css}</style>
<div id="ri-assessment" data-ri-assessment tabindex="-1"><p data-ri-loading style="margin:0;padding:24px 0;font:16px/1.5 Inter,system-ui,sans-serif;color:#5B6675">Loading the Business Systems Assessment…</p><noscript>This assessment needs JavaScript turned on.</noscript></div>
<script>
(function (c) { c.PDF_ASSETS = ${JSON.stringify(pdfAssets)}; c.LOGO_URL = c.LOGO_URL || ${JSON.stringify(logoDataUri)}; })(window.RI_ASSESSMENT_CONFIG = window.RI_ASSESSMENT_CONFIG || {});
try {
${js}
} catch (err) {
  console.error('[RI assessment] failed to start', err);
  var riRoot = document.getElementById('ri-assessment');
  if (riRoot) riRoot.innerHTML = '<p style="margin:0;padding:24px 0;font:16px/1.5 system-ui,sans-serif;color:#A3261B">The assessment could not start: ' + String(err && err.message || err).replace(/[<>&]/g, '') + '</p>';
}
</script>
`;

await mkdir(join(ROOT, 'dist'), { recursive: true });
const out = join(ROOT, 'dist/ri-assessment-snippet.html');
await writeFile(out, html);
console.log(`${out}  (${(html.length / 1024).toFixed(1)} KB)`);
