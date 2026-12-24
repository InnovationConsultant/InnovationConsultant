// Builds dist/ric-elementor-snippet.html: one block to paste into a single Elementor HTML widget.
// Everything (JS, scoped CSS, logo) is inline; jsPDF loads from the CDN with SRI on Download.
import { build } from 'esbuild';
import fs from 'fs';

const out = await build({
  entryPoints: ['src/main.ts'], bundle: true, format: 'iife', minify: true, write: false,
  target: 'es2019', outdir: 'dist/snippet', loader: { '.json': 'json' }, legalComments: 'none',
});
const js = out.outputFiles.find(f => f.path.endsWith('.js')).text.replace(/<\/script/gi, '<\\/script');
const css = out.outputFiles.find(f => f.path.endsWith('.css')).text;
const html = `<!-- Resilient Innovation · Revenue Infrastructure Calculator (ric-1.0.0)
     Paste this whole block into ONE Elementor "HTML" widget. Edit only the settings block below. -->
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Space+Grotesk:wght@700&display=swap">
<script>
window.RIC_CONFIG = {
  webhook_url: "TODO",            // Zapier Catch Hook URL (not a secret; the Zap filters bots)
  privacy_url: "TODO",            // RI privacy policy URL, shown next to every email field
  event_code: "webinar-2027-02",  // also read from ?event_code= in the page URL
  service_urls: {
    campaign_engine: "TODO", revenue_engine: "TODO", custom: "TODO", diagnostic: "TODO", workshop: "TODO",
    strategy_session: "https://calendar.app.google/D7xo3R4H2ydD5M9z5",
    optimization: "https://calendar.app.google/D7xo3R4H2ydD5M9z5"
  }
};
</script>
<style>${css}</style>
<div id="ric-app"><p style="padding:16px;font:16px sans-serif">Loading the Revenue Infrastructure Calculator…</p></div>
<script>${js}</script>
`;
fs.mkdirSync('dist', { recursive: true });
fs.writeFileSync('dist/ric-elementor-snippet.html', html);
console.log('dist/ric-elementor-snippet.html', (html.length / 1024).toFixed(0) + ' KB');
