// Builds the two sample PDFs in /samples from the test fixtures, using the
// exact in-browser code path (headless Chromium via Playwright).
// Requires Playwright: `npm i -D playwright && npx playwright install chromium`.
import { createRequire } from 'node:module';
import { writeFile, mkdir } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './serve.js';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'samples');

const server = await startServer(0);
const base = `http://localhost:${server.address().port}`;
const browser = await chromium.launch();
const page = await browser.newPage();
page.on('console', (m) => { if (m.type() === 'warning' || m.type() === 'error') console.log(`[browser ${m.type()}]`, m.text()); });
await page.goto(`${base}/index.html`);
await mkdir(OUT, { recursive: true });

for (const [fixture, label] of [['LOW_SCORER', 'low-scorer'], ['HIGH_SCORER', 'high-scorer']]) {
  const { b64, filename, pages } = await page.evaluate(async (name) => {
    const fx = await import('/tests/fixtures.js');
    const { evaluate } = await import('/src/scoring.js');
    const { generateReport } = await import('/src/pdf.js');
    const r = fx[name];
    const evaluation = evaluate(r.answers, r.qual);
    const { doc, filename, pages } = await generateReport({ ...r, evaluation, date: new Date(2026, 11, 18) });
    const bytes = new Uint8Array(doc.output('arraybuffer'));
    let bin = ''; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return { b64: btoa(bin), filename, pages };
  }, fixture);
  const file = join(OUT, `sample-${label}.pdf`);
  await writeFile(file, Buffer.from(b64, 'base64'));
  console.log(`${file}  (${pages} pages; download name: ${filename})`);
}
await browser.close();
server.close();
