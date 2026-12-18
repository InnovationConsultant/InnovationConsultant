// PDF report, generated entirely in the browser.
// jsPDF lays out text with the embedded brand fonts; svg2pdf.js draws the charts
// from the same SVG used on screen, so they stay vector (crisp at any zoom).

import {
  PILLARS, PILLAR_BY_KEY, QUESTIONS, MATURITY_BANDS, MATURITY_DESCRIPTIONS, PRIORITY_COPY,
  VISIBILITY_NOTE, DISCLAIMER, strongestLine, answerLabel,
} from './content.js';
import { radarSvg, gaugeSvg, RADAR_AXES, RADAR_RINGS, radarPoint, BAND_COLORS, COLORS as C } from './charts.js';
import { CONFIG, isLiveUrl, bookingUrl, resolveUrl } from './config.js';

// ---- Page geometry (points; US Letter portrait) ----------------------------------
const W = 612, H = 792, M = 48, CW = W - 2 * M;
const CONTENT_BOTTOM = 728; // footer lives below this
const FONTS = [
  ['Inter-Regular.ttf', 'Inter', 'normal'],
  ['Inter-SemiBold.ttf', 'Inter', 'bold'],
  ['SpaceGrotesk-Medium.ttf', 'SpaceGrotesk', 'normal'],
  ['SpaceGrotesk-Bold.ttf', 'SpaceGrotesk', 'bold'],
];

// ---- Loading (cached across downloads) ----------------------------------------
let libsPromise, fontsPromise, logoPromise;

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src; s.async = false;
    const sri = CONFIG.PDF_ASSETS.integrity?.[src];
    if (sri) { s.integrity = sri; s.crossOrigin = 'anonymous'; }
    s.onload = resolve; s.onerror = () => reject(new Error(`Failed to load ${src}`));
    document.head.appendChild(s);
  });
}

function loadLibs() {
  libsPromise ??= (async () => {
    if (!window.jspdf) await loadScript(resolveUrl(CONFIG.PDF_ASSETS.jspdf));
    if (!window.jspdf.jsPDF.API.svg) await loadScript(resolveUrl(CONFIG.PDF_ASSETS.svg2pdf));
    return window.jspdf.jsPDF;
  })();
  return libsPromise;
}

function toBase64(buf) {
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

function loadFonts() {
  fontsPromise ??= Promise.all(FONTS.map(async ([file]) => {
    const res = await fetch(resolveUrl(CONFIG.PDF_ASSETS.fonts[file]));
    if (!res.ok) throw new Error(`Font ${file}: HTTP ${res.status}`);
    return [file, toBase64(await res.arrayBuffer())];
  }));
  return fontsPromise;
}

function loadLogo() {
  logoPromise ??= (async () => {
    try {
      if (!CONFIG.LOGO_URL || /^TODO/i.test(CONFIG.LOGO_URL)) throw new Error('LOGO_URL not set');
      const res = await fetch(resolveUrl(CONFIG.LOGO_URL));
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      return await new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result); r.onerror = reject;
        r.readAsDataURL(blob);
      });
    } catch (err) {
      console.warn('[pdf] logo not found, using text mark', err);
      return null;
    }
  })();
  return logoPromise;
}

// ---- Drawing helpers ---------------------------------------------------------------
function makeKit(doc, logo) {
  const font = (family, style, size, color = C.body) => {
    doc.setFont(family, style); doc.setFontSize(size); doc.setTextColor(color);
  };
  const lines = (text, width) => doc.splitTextToSize(String(text), width);

  /** Paragraph with top-left at (x, y). Returns the y just below it. */
  const para = (text, x, y, width, { family = 'Inter', style = 'normal', size = 10.5, color = C.body, lh = 1.42, align = 'left', charSpace = 0 } = {}) => {
    font(family, style, size, color);
    const ls = charSpace ? [String(text)] : lines(text, width);
    const step = size * lh;
    ls.forEach((l, i) => {
      const bx = align === 'center' ? x + width / 2 : align === 'right' ? x + width : x;
      doc.text(l, bx, y + size * 0.82 + i * step, { align, charSpace });
    });
    return y + (ls.length - 1) * step + size * 1.1;
  };
  const eyebrow = (text, x, y, color = C.text, size = 9) => para(text.toUpperCase(), x, y, CW, { style: 'bold', size, color, charSpace: size * 0.14 });

  const rect = (x, y, w, h, fill, r = 0) => {
    doc.setFillColor(fill);
    if (r) doc.roundedRect(x, y, w, h, r, r, 'F'); else doc.rect(x, y, w, h, 'F');
  };
  const rule = (x1, y, x2, color = C.rule, wgt = 0.75) => { doc.setDrawColor(color); doc.setLineWidth(wgt); doc.line(x1, y, x2, y); };

  /** Logo sitting on a white circle (diameter d, top-left x,y). */
  const logoCircle = (x, y, d) => {
    const cx = x + d / 2, cy = y + d / 2;
    doc.setFillColor(C.white); doc.circle(cx, cy, d / 2, 'F');
    if (logo) {
      const inner = d * 0.9;
      doc.saveGraphicsState();
      doc.circle(cx, cy, inner / 2, null); doc.clip(); doc.discardPath();
      const fmt = /^data:image\/jpe?g/.test(logo) ? 'JPEG' : 'PNG';
      doc.addImage(logo, fmt, cx - inner / 2, cy - inner / 2, inner, inner, 'logo', 'FAST');
      doc.restoreGraphicsState();
    } else {
      // TODO(logo): text mark until assets/ri-logo.png is supplied.
      font('SpaceGrotesk', 'bold', d * 0.34, C.deep);
      doc.text('RI', cx, cy + d * 0.12, { align: 'center' });
    }
  };

  const svg = async (markup, x, y, w, h) => {
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;left:-10000px;top:0;width:0;height:0;overflow:hidden';
    host.innerHTML = markup;
    document.body.appendChild(host);
    try { await doc.svg(host.firstElementChild, { x, y, width: w, height: h }); } finally { host.remove(); }
  };

  /** Inline runs [{text, url?}] on one line, wrapping between runs if needed. */
  const runs = (items, x, y, width, size = 10.5) => {
    const lh = size * 1.42;
    let cx = x, cy = y;
    for (const it of items) {
      font('Inter', it.url ? 'bold' : 'normal', size, it.url ? C.text : C.body);
      const parts = lines(it.text, width);
      for (const [pi, part] of parts.entries()) {
        const w = doc.getTextWidth(part);
        if (cx + w > x + width + 0.5 || pi > 0) { cx = x; cy += lh; }
        doc.text(part, cx, cy + size * 0.82);
        if (it.url) {
          doc.setDrawColor(C.text); doc.setLineWidth(0.6);
          doc.line(cx, cy + size * 0.98, cx + w, cy + size * 0.98);
          doc.link(cx, cy, w, size * 1.1, { url: it.url });
        }
        cx += w;
      }
    }
    return cy + size * 1.1;
  };

  return { font, lines, para, eyebrow, rect, rule, logoCircle, svg, runs };
}

const fmtDate = (d) => d.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
const isoDate = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function reportFilename(organization, date = new Date()) {
  const org = String(organization || 'Organization').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const short = org.length <= 60 ? org : org.slice(0, 61).replace(/-[^-]*$/, '');
  return `RI-Business-Systems-Assessment-${short || 'Organization'}-${isoDate(date)}.pdf`;
}

function bandRange(name) {
  const b = MATURITY_BANDS.find((x) => x.name === name);
  return `${b.min}–${b.max}`;
}

function nextStepRuns(key) {
  const ns = PRIORITY_COPY[key].nextStep;
  const out = [];
  if (ns.prefix) out.push({ text: ns.prefix });
  ns.links.forEach((l, i) => {
    if (i) out.push({ text: ' · ' });
    const url = l.urlKey ? CONFIG.CASE_STUDY_URLS[l.urlKey] : '';
    out.push(isLiveUrl(url) ? { text: l.text, url } : { text: l.text });
  });
  return out;
}

// ---- Report --------------------------------------------------------------------------
/**
 * @param {{contact, qual, answers, evaluation, date?: Date}} data
 * @returns {Promise<{doc: any, filename: string}>}
 */
export async function generateReport(data) {
  const [JsPDF, fonts, logo] = await Promise.all([loadLibs(), loadFonts(), loadLogo()]);
  const doc = new JsPDF({ unit: 'pt', format: 'letter', orientation: 'portrait', compress: true });
  for (const [file, b64] of fonts) doc.addFileToVFS(file, b64);
  for (const [file, family, style] of FONTS) doc.addFont(file, family, style);

  const { contact, qual, answers, evaluation: e } = data;
  const date = data.date || new Date();
  const k = makeKit(doc, logo);
  const fullName = `${contact.first_name} ${contact.last_name}`.trim();
  doc.setProperties({
    title: `Business Systems Assessment · ${contact.organization}`,
    subject: 'Business Systems Assessment report',
    author: 'Resilient Innovation',
    creator: 'Resilient Innovation · resinnovation.org',
  });

  // ================= Page 1 — Scorecard =================
  // Header band
  const logoD = 64, textW = CW - logoD - 24;
  doc.setFont('SpaceGrotesk', 'bold');
  let titleSize = 26;
  while (titleSize > 16 && doc.setFontSize(titleSize) && k.lines(contact.organization, textW).length > (titleSize > 20 ? 2 : 3)) titleSize -= 2;
  // measure, then draw (band behind the text)
  const measure = () => {
    let y = 30;
    y = y + 9.5 * 1.1 + 10;
    doc.setFont('SpaceGrotesk', 'bold'); doc.setFontSize(titleSize);
    const tl = k.lines(contact.organization, textW).length;
    y += (tl - 1) * titleSize * 1.15 + titleSize * 1.1 + 8;
    doc.setFont('Inter', 'normal'); doc.setFontSize(10.5);
    const pl = k.lines(prepared, textW).length;
    y += (pl - 1) * 10.5 * 1.42 + 10.5 * 1.1;
    return Math.max(y, 30 + logoD) + 20;
  };
  const prepared = `Prepared for ${fullName}, ${contact.role} · ${fmtDate(date)} · Scope: ${qual.scope}`;
  const bandH = measure();
  k.rect(0, 0, W, bandH, C.deep);
  k.rect(0, bandH, W, 4, C.lime);
  k.logoCircle(W - M - logoD, 26, logoD);
  let y = 30;
  y = k.eyebrow('Business Systems Assessment', M, y, C.lime, 9.5) + 10;
  y = k.para(contact.organization, M, y, textW, { family: 'SpaceGrotesk', style: 'bold', size: titleSize, color: C.white, lh: 1.15 }) + 8;
  k.para(prepared, M, y, textW, { size: 10.5, color: '#DCE6CC' });

  // Hero row
  const heroY = bandH + 4 + 20;
  const leftW = 186;
  k.eyebrow('Overall score', M, heroY);
  const gSize = 150, gx = M + (leftW - gSize) / 2, gy = heroY + 24;
  await k.svg(gaugeSvg(e.overall, e.maturity, { size: 200, stroke: 16, number: false }), gx, gy, gSize, gSize);
  k.para(String(e.overall), gx, gy + gSize / 2 - 30, gSize, { family: 'SpaceGrotesk', style: 'bold', size: 46, color: C.deep, align: 'center', lh: 1 });
  k.para('out of 100', gx, gy + gSize / 2 + 18, gSize, { size: 10, color: C.muted, align: 'center' });
  let ly = k.para(e.maturity, M, gy + gSize + 12, leftW, { family: 'SpaceGrotesk', style: 'bold', size: 19, color: C.deep, align: 'center' });
  ly = k.para('Maturity level', M, ly + 1, leftW, { size: 10, color: C.muted, align: 'center' });

  // Radar: ~3.2 in square box, chart shapes via SVG, labels drawn at print sizes.
  const boxX = M + leftW + 14, boxW = CW - leftW - 14;
  k.eyebrow('Scores by pillar', boxX, heroY);
  const R = 72;
  const cx = boxX + boxW / 2, cy = heroY + 24 + 34 + R; // room above for the top label
  const sz = 2 * R + 12;
  await k.svg(radarSvg(e.pillars, { labels: false, size: sz, R }), cx - sz / 2, cy - sz / 2, sz, sz);
  // Ring values on the upper-left edge, on a white chip so the shape never hides them.
  k.font('Inter', 'normal', 7.5, C.muted);
  for (const v of RADAR_RINGS) {
    const lx = cx - (R * v) / 200, ly2 = cy - (R * v) / 200; // midpoint of the ring's top-left edge
    const tw = doc.getTextWidth(String(v));
    k.rect(lx - tw / 2 - 1.5, ly2 - 4.5, tw + 3, 8.5, C.white, 1.5);
    doc.text(String(v), lx, ly2 + 2.6, { align: 'center' });
  }
  const labelSize = 9.5, lh = 11.5;
  for (const ax of RADAR_AXES) {
    const [ex, ey] = radarPoint(cx, cy, R, ax.angle, 100);
    const name = ax.lines;
    const n = name.length;
    const blockH = n * lh + 15;
    let tx = ex, ty, align = 'center';
    if (ax.angle === -90) ty = ey - 7 - blockH;
    else if (ax.angle === 90) ty = ey + 7;
    else { ty = ey - blockH / 2; align = ax.angle === 0 ? 'left' : 'right'; tx = ex + (ax.angle === 0 ? 8 : -8); }
    k.font('Inter', 'bold', labelSize, C.body);
    name.forEach((l, i) => doc.text(l, tx, ty + labelSize * 0.82 + i * lh, { align }));
    k.font('SpaceGrotesk', 'bold', 13, C.deep);
    doc.text(String(e.pillars[ax.key]), tx, ty + n * lh + 11, { align });
  }
  const radarBottom = cy + R + 7 + 2 * lh + 15; // bottom label stack (2 lines + score)
  const heroBottom = Math.max(ly, radarBottom);

  // Pillar row
  const colGap = 12, colW = (CW - 3 * colGap) / 4, pad = 10;
  const pillarY = heroBottom + 14;
  const cards = PILLARS.map((p) => {
    const s = e.pillars[p.key], m = e.pillarMaturity[p.key];
    const desc = MATURITY_DESCRIPTIONS[m];
    return { p, s, m, desc };
  });
  // measure tallest name & meaning so cards align
  k.font('SpaceGrotesk', 'bold', 11.5);
  const nameLines = Math.max(...cards.map((c) => k.lines(c.p.name, colW - 2 * pad).length));
  k.font('Inter', 'normal', 10);
  const descLines = Math.max(...cards.map((c) => (c.desc ? k.lines(c.desc, colW - 2 * pad).length : 1)));
  const cardH = pad + nameLines * 13.5 + 4 + 12 + 34 + 12 + 14 + descLines * 14 + pad;
  const tags = [];
  cards.forEach((c, i) => {
    const x = M + i * (colW + colGap), w = colW - 2 * pad;
    doc.setDrawColor(C.rule); doc.setLineWidth(0.75);
    doc.setFillColor(C.white); doc.roundedRect(x, pillarY, colW, cardH, 5, 5, 'FD');
    k.rect(x, pillarY, colW, 3, BAND_COLORS[c.m]);
    if (c.p.key === e.priority) tags.push(x);
    let cy2 = pillarY + pad + 2;
    k.font('SpaceGrotesk', 'bold', 11.5, C.deep);
    k.lines(c.p.name, w).forEach((l, li) => doc.text(l, x + pad, cy2 + 9.5 + li * 13.5));
    cy2 += nameLines * 13.5 + 4;
    k.font('Inter', 'bold', 7.5, C.muted);
    doc.text(c.p.rubric.toUpperCase(), x + pad, cy2 + 6.5, { charSpace: 0.9 });
    cy2 += 12;
    k.font('SpaceGrotesk', 'bold', 26, C.deep);
    doc.text(String(c.s), x + pad, cy2 + 24);
    const sw = doc.getTextWidth(String(c.s));
    k.font('Inter', 'normal', 9.5, C.muted);
    doc.text('/100', x + pad + sw + 3, cy2 + 24);
    cy2 += 34;
    k.rect(x + pad, cy2, w, 6, C.soft, 3);
    if (c.s > 0) k.rect(x + pad, cy2, Math.max(6, (w * c.s) / 100), 6, BAND_COLORS[c.m], 3);
    cy2 += 12;
    k.para(c.m, x + pad, cy2, w, { style: 'bold', size: 10, color: C.deep });
    cy2 += 14;
    k.para(c.desc || `Score range ${bandRange(c.m)}`, x + pad, cy2, w, { size: 10, color: C.muted, lh: 1.4 });
  });

  // "Priority" tab straddling the top edge of the priority card
  for (const x of tags) {
    k.font('Inter', 'bold', 7.5, C.deep);
    const tw = doc.getTextWidth('PRIORITY') + 6 + 14;
    k.rect(x + colW - pad - tw, pillarY - 7, tw, 14, C.lime, 7);
    doc.text('PRIORITY', x + colW - pad - tw / 2, pillarY + 2.6, { align: 'center', charSpace: 0.75 });
  }

  // Strongest + priority callouts
  const calloutY = pillarY + cardH + 12;
  const cw2 = (CW - 12) / 2, cpad = 14;
  const strong = PILLAR_BY_KEY[e.strongest], pri = PILLAR_BY_KEY[e.priority];
  const calloutBody = (x, eyebrowText, title, body, draw) => {
    let yy = calloutY + cpad;
    if (draw) k.eyebrow(eyebrowText, x + cpad, yy);
    yy += 15;
    k.font('SpaceGrotesk', 'bold', 13.5);
    const tl = k.lines(title, cw2 - 2 * cpad);
    if (draw) tl.forEach((l, i) => { k.font('SpaceGrotesk', 'bold', 13.5, C.deep); doc.text(l, x + cpad, yy + 11 + i * 16); });
    yy += tl.length * 16 + 6;
    k.font('Inter', 'normal', 10);
    const bl = k.lines(body, cw2 - 2 * cpad);
    if (draw) k.para(body, x + cpad, yy, cw2 - 2 * cpad, { size: 10 });
    return yy + bl.length * 14.2 + cpad - 2;
  };
  const leftBody = strongestLine(strong.name);
  const rightBody = PRIORITY_COPY[e.priority].meaning;
  const calloutH = Math.max(
    calloutBody(M, '', strong.name, leftBody, false),
    calloutBody(M + cw2 + 12, '', pri.name, rightBody, false),
  ) - calloutY;
  k.rect(M, calloutY, cw2, calloutH, C.soft, 6);
  k.rect(M + cw2 + 12, calloutY, cw2, calloutH, C.soft, 6);
  k.rect(M + cw2 + 12, calloutY, 4, calloutH, C.lime);
  calloutBody(M, 'Strongest area', strong.name, leftBody, true);
  calloutBody(M + cw2 + 12, 'Priority area', pri.name, rightBody, true);
  if (calloutY + calloutH > CONTENT_BOTTOM) console.warn('[pdf] page 1 content overflows into footer');

  // ================= Page 2 — What to do next =================
  const runningHeader = () => {
    k.rect(0, 0, W, 30, C.deep);
    k.rect(0, 30, W, 3, C.lime);
    k.font('Inter', 'bold', 8.5, C.lime);
    doc.text('BUSINESS SYSTEMS ASSESSMENT', M, 19, { charSpace: 1.2 });
    k.font('Inter', 'normal', 9, C.white);
    const label = doc.splitTextToSize(contact.organization, CW - 200)[0] + (doc.splitTextToSize(contact.organization, CW - 200).length > 1 ? '…' : '');
    doc.text(label, W - M, 19, { align: 'right' });
    return 58;
  };
  doc.addPage('letter', 'portrait');
  y = runningHeader();
  y = k.para('What to do next', M, y, CW, { family: 'SpaceGrotesk', style: 'bold', size: 22, color: C.deep }) + 14;

  // Priority area
  const pcopy = PRIORITY_COPY[e.priority];
  y = k.eyebrow('Priority area', M, y) + 4;
  y = k.para(pri.name, M, y, CW, { family: 'SpaceGrotesk', style: 'bold', size: 17, color: C.deep }) + 2;
  y = k.para(`Score ${e.pillars[e.priority]} / 100 · ${e.pillarMaturity[e.priority]}`, M, y, CW, { size: 10, color: C.muted }) + 10;
  y = k.para('What this means', M, y, CW, { style: 'bold', size: 10.5, color: C.deep }) + 3;
  y = k.para(pcopy.meaning, M, y, CW, { size: 10.5 }) + 12;
  // Do this week — the single highlighted action
  k.font('SpaceGrotesk', 'bold', 13.5);
  const twLines = k.lines(pcopy.thisWeek, CW - 40);
  const twH = 16 + 14 + twLines.length * 18 + 12;
  k.rect(M, y, CW, twH, C.soft, 6);
  k.rect(M, y, 5, twH, C.lime);
  k.eyebrow('Do this week', M + 20, y + 15);
  k.para(pcopy.thisWeek, M + 20, y + 32, CW - 40, { family: 'SpaceGrotesk', style: 'bold', size: 13.5, color: C.deep, lh: 1.33 });
  y += twH + 14;
  y = k.para('Suggested next step', M, y, CW, { style: 'bold', size: 10.5, color: C.deep }) + 3;
  y = k.runs(nextStepRuns(e.priority), M, y, CW) + 12;
  k.rule(M, y, M + CW); y += 12;

  // Secondary area (shorter)
  const sec = PILLAR_BY_KEY[e.secondary];
  y = k.eyebrow('Secondary area', M, y) + 4;
  y = k.para(sec.name, M, y, CW, { family: 'SpaceGrotesk', style: 'bold', size: 14, color: C.deep }) + 2;
  y = k.para(`Score ${e.pillars[e.secondary]} / 100 · ${e.pillarMaturity[e.secondary]}`, M, y, CW, { size: 10, color: C.muted }) + 8;
  y = k.para(PRIORITY_COPY[e.secondary].meaning, M, y, CW, { size: 10.5 }) + 6;
  k.font('Inter', 'bold', 10.5, C.deep);
  const nsLabel = 'Suggested next step: ';
  doc.text(nsLabel, M, y + 10.5 * 0.82);
  y = k.runs(nextStepRuns(e.secondary), M + doc.getTextWidth(nsLabel), y, CW - doc.getTextWidth(nsLabel)) + 12;
  k.rule(M, y, M + CW); y += 12;

  // How to read your scores
  y = k.para('How to read your scores', M, y, CW, { family: 'SpaceGrotesk', style: 'bold', size: 14, color: C.deep }) + 8;
  const hasDesc = MATURITY_BANDS.some((b) => MATURITY_DESCRIPTIONS[b.name]);
  const colA = 130, colB = 70;
  k.font('Inter', 'bold', 9, C.muted);
  doc.text('MATURITY LEVEL', M + 18, y + 8, { charSpace: 0.6 });
  doc.text('SCORE', M + colA, y + 8, { charSpace: 0.6 });
  if (hasDesc) doc.text('WHAT IT MEANS', M + colA + colB, y + 8, { charSpace: 0.6 });
  y += 14;
  k.rule(M, y, M + CW);
  for (const b of MATURITY_BANDS) {
    const desc = MATURITY_DESCRIPTIONS[b.name];
    k.font('Inter', 'normal', 10);
    const dl = desc ? k.lines(desc, CW - colA - colB) : [''];
    const rh = Math.max(22, dl.length * 14 + 8);
    const isYou = b.name === e.maturity;
    if (isYou) k.rect(M, y, CW, rh, C.bg);
    k.rect(M + 2, y + rh / 2 - 4, 8, 8, BAND_COLORS[b.name], 2);
    k.font('Inter', 'bold', 10, C.deep);
    doc.text(b.name, M + 18, y + rh / 2 + 3.5);
    if (isYou) {
      k.font('Inter', 'bold', 7.5, C.deep);
      const tw = doc.getTextWidth('YOUR LEVEL') + 7 + 12;
      k.rect(M + CW - tw - 6, y + rh / 2 - 7, tw, 14, C.lime, 7);
      doc.text('YOUR LEVEL', M + CW - 6 - tw / 2, y + rh / 2 + 2.6, { align: 'center', charSpace: 0.7 });
    }
    k.font('SpaceGrotesk', 'normal', 10.5, C.body);
    doc.text(`${b.min}–${b.max}`, M + colA, y + rh / 2 + 3.5);
    if (desc) k.para(desc, M + colA + colB, y + 4, CW - colA - colB, { size: 10 });
    y += rh;
    k.rule(M, y, M + CW);
  }
  y += 16;

  // Visibility note
  if (e.visibilityFlag) {
    k.font('Inter', 'normal', 10.5);
    const vl = k.lines(VISIBILITY_NOTE, CW - 32);
    const vh = vl.length * 14.9 + 24;
    doc.setDrawColor(C.rule); doc.setLineWidth(0.75); doc.setFillColor(C.white);
    doc.roundedRect(M, y, CW, vh, 5, 5, 'FD');
    k.rect(M, y, 4, vh, C.muted);
    k.para(VISIBILITY_NOTE, M + 18, y + 11, CW - 32, { size: 10.5 });
    y += vh + 12;
  }

  // CTA panel — anchored to the bottom of the page when there is room.
  const ctaH = 78;
  const ctaY = Math.max(y, CONTENT_BOTTOM - ctaH);
  if (ctaY + ctaH > CONTENT_BOTTOM) console.warn('[pdf] page 2 content overflows into footer');
  k.rect(M, ctaY, CW, ctaH, C.deep, 8);
  k.logoCircle(M + 18, ctaY + (ctaH - 50) / 2, 50);
  k.para('Book a call', M + 86, ctaY + 17, CW - 104, { family: 'SpaceGrotesk', style: 'bold', size: 20, color: C.white });
  const url = bookingUrl();
  k.font('Inter', 'bold', 11, C.lime);
  const urlText = doc.splitTextToSize(url, CW - 104)[0];
  doc.text(urlText, M + 86, ctaY + 56);
  if (isLiveUrl(url)) {
    const uw = doc.getTextWidth(urlText);
    doc.setDrawColor(C.lime); doc.setLineWidth(0.6); doc.line(M + 86, ctaY + 58.5, M + 86 + uw, ctaY + 58.5);
    doc.link(M, ctaY, CW, ctaH, { url });
  }

  // ================= Page 3 — Your answers =================
  doc.addPage('letter', 'portrait');
  y = runningHeader();
  y = k.para('Your answers', M, y, CW, { family: 'SpaceGrotesk', style: 'bold', size: 22, color: C.deep }) + 6;
  const qCol = 30, aColX = M + 300, qW = aColX - M - qCol - 12, aW = M + CW - aColX;
  const tableHead = () => {
    k.font('Inter', 'bold', 9, C.muted);
    doc.text('QUESTION', M + qCol, y + 8, { charSpace: 0.6 });
    doc.text('YOUR ANSWER', aColX, y + 8, { charSpace: 0.6 });
    y += 14;
  };
  tableHead();
  for (const p of PILLARS) {
    const qs = QUESTIONS.filter((q) => q.pillar === p.key);
    if (y + 22 + 30 > CONTENT_BOTTOM) { doc.addPage('letter', 'portrait'); y = runningHeader(); tableHead(); }
    k.rect(M, y, CW, 22, C.soft, 3);
    k.font('SpaceGrotesk', 'bold', 11, C.deep);
    doc.text(p.name, M + 8, y + 15);
    const pw = doc.getTextWidth(p.name);
    k.font('Inter', 'bold', 7.5, C.muted);
    doc.text(p.rubric.toUpperCase(), M + 8 + pw + 10, y + 14.5, { charSpace: 0.8 });
    k.font('SpaceGrotesk', 'bold', 11, C.deep);
    doc.text(`${e.pillars[p.key]} / 100`, M + CW - 8, y + 15, { align: 'right' });
    y += 22;
    for (const q of qs) {
      k.font('Inter', 'normal', 10);
      const ql = k.lines(q.text, qW);
      k.font('Inter', 'bold', 10);
      const al = k.lines(answerLabel(q.id, answers[q.id]), aW);
      const rh = Math.max(ql.length, al.length) * 12.6 + 7;
      if (y + rh > CONTENT_BOTTOM) { doc.addPage('letter', 'portrait'); y = runningHeader(); tableHead(); }
      k.font('Inter', 'bold', 9, C.muted);
      doc.text(q.id, M + 8, y + 4 + 8.2);
      k.font('Inter', 'normal', 10, C.body);
      ql.forEach((l, i) => doc.text(l, M + qCol, y + 4 + 8.2 + i * 12.6));
      k.font('Inter', 'bold', 10, C.deep);
      al.forEach((l, i) => doc.text(l, aColX, y + 4 + 8.2 + i * 12.6));
      y += rh;
      k.rule(M, y, M + CW, C.rule, 0.5);
    }
    y += 5;
  }

  // ================= Footer on every page =================
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    k.rule(M, 744, M + CW);
    k.font('Inter', 'normal', 9, C.muted);
    const pre = 'Resilient Innovation · ';
    doc.text(pre, M, 758);
    const preW = doc.getTextWidth(pre);
    doc.textWithLink('resinnovation.org', M + preW, 758, { url: 'https://resinnovation.org' });
    const siteW = doc.getTextWidth('resinnovation.org');
    doc.text(` · page ${i} of ${pages}`, M + preW + siteW, 758);
    doc.text(DISCLAIMER, M, 771);
  }

  return { doc, filename: reportFilename(contact.organization, date), pages };
}

export async function downloadReport(data) {
  const { doc, filename } = await generateReport(data);
  doc.save(filename);
}
