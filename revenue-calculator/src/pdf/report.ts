// Branded PDF report, generated client-side from the same Result object as the screen,
// so the PDF can never disagree with it. Vector output: text, rules and bars are drawn
// with jsPDF primitives; brand fonts are embedded. jsPDF is lazy-loaded on Download.
import type { Result, PackageResult, Scenario } from '../engine/index';
import type { Config } from '../engine/config';
import { assumption, packageDef, questionDef } from '../engine/config';
import { money100, money10, pct, ratio, units } from '../ui/format';
import { runtime } from '../ui/runtime';
import { LOGO_DATA_URI } from '../ui/logo';
import { STATE_COLORS } from '../ui/charts';
import { STATE_ORDER, displayRate, stageGroups } from '../ui/results';

/* eslint-disable @typescript-eslint/no-explicit-any */
declare global { interface Window { jspdf?: any } }

const W = 612, H = 792, M = 46, CW = W - 2 * M, BOTTOM = 722;
const C = { deep: '#1F3310', brand: '#3A5A0E', text: '#4A7212', lime: '#8DB42A', soft: '#EEF4E0', body: '#2B3440', muted: '#5B6675', rule: '#D9DEE5', white: '#FFFFFF' };
const FONTS: [string, string, string][] = [
  ['Inter-Regular.ttf', 'Inter', 'normal'],
  ['Inter-SemiBold.ttf', 'Inter', 'bold'],
  ['SpaceGrotesk-Bold.ttf', 'SpaceGrotesk', 'bold'],
];
const SC: Scenario[] = ['conservative', 'moderate', 'higher'];
const SCL: Record<string, string> = { none: 'None', conservative: 'Conservative', moderate: 'Moderate', higher: 'Higher' };

let libPromise: Promise<any> | null = null;
let fontPromise: Promise<[string, string][]> | null = null;

function loadScript(src: string, integrity?: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src; s.async = true;
    if (integrity) { s.integrity = integrity; s.crossOrigin = 'anonymous'; }
    s.onload = () => resolve(); s.onerror = () => reject(new Error(`Failed to load ${src}`));
    document.head.appendChild(s);
  });
}
function loadLib(): Promise<any> {
  libPromise ??= (async () => {
    if (!window.jspdf) await loadScript(runtime.pdf_assets.jspdf, runtime.pdf_assets.jspdf_integrity || undefined);
    return window.jspdf.jsPDF;
  })().catch(e => { libPromise = null; throw e; });
  return libPromise;
}
function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf); let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000) as unknown as number[]);
  return btoa(bin);
}
function loadFonts(): Promise<[string, string][]> {
  fontPromise ??= Promise.all(FONTS.map(async ([file]) => {
    const res = await fetch((runtime.pdf_assets.fonts as any)[file]);
    if (!res.ok) throw new Error(`Font ${file}: HTTP ${res.status}`);
    return [file, toBase64(await res.arrayBuffer())] as [string, string];
  })).catch(e => { fontPromise = null; throw e; });
  return fontPromise;
}

export function reportFilename(business: string, date = new Date()): string {
  const slug = (business || '').normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-').slice(0, 60).replace(/-+$/, '');
  return `RI-Revenue-Infrastructure-Snapshot-${slug || date.toISOString().slice(0, 10)}.pdf`;
}

// ---------------------------------------------------------------------------
class Doc {
  doc: any; y = M; page = 1; r: Result; cfg: Config;
  constructor(doc: any, r: Result, cfg: Config) { this.doc = doc; this.r = r; this.cfg = cfg; }
  font(family: string, style: string, size: number, color = C.body) { this.doc.setFont(family, style); this.doc.setFontSize(size); this.doc.setTextColor(color); }
  lines(text: string, width: number): string[] { return this.doc.splitTextToSize(String(text), width); }
  /** Paragraph at (x, y) top-left; returns bottom y. */
  para(text: string, x: number, y: number, width: number, o: { family?: string; style?: string; size?: number; color?: string; lh?: number; align?: string } = {}): number {
    const size = o.size ?? 9.5, lh = o.lh ?? 1.38;
    this.font(o.family ?? 'Inter', o.style ?? 'normal', size, o.color ?? C.body);
    const ls = this.lines(text, width);
    ls.forEach((l, i) => {
      const bx = o.align === 'right' ? x + width : o.align === 'center' ? x + width / 2 : x;
      this.doc.text(l, bx, y + size * 0.82 + i * size * lh, { align: o.align ?? 'left' });
    });
    return y + (ls.length - 1) * size * lh + size * 1.15;
  }
  height(text: string, width: number, size = 9.5, lh = 1.38, family = 'Inter', style = 'normal'): number {
    this.font(family, style, size); return (this.lines(text, width).length - 1) * size * lh + size * 1.15;
  }
  rect(x: number, y: number, w: number, h: number, fill: string, r = 0, stroke?: string) {
    this.doc.setFillColor(fill);
    if (stroke) { this.doc.setDrawColor(stroke); this.doc.setLineWidth(0.6); }
    const mode = stroke ? 'FD' : 'F';
    if (r) this.doc.roundedRect(x, y, w, h, r, r, mode); else this.doc.rect(x, y, w, h, mode);
  }
  rule(x1: number, y: number, x2: number, color = C.rule, w = 0.6) { this.doc.setDrawColor(color); this.doc.setLineWidth(w); this.doc.line(x1, y, x2, y); }
  newPage() { this.footer(); this.doc.addPage('letter', 'portrait'); this.page++; this.y = M; this.miniHeader(); }
  ensure(h: number) { if (this.y + h > BOTTOM) this.newPage(); }
  /** Start a section: new page only when little room is left. */
  section(minRoom = 240) { if (this.y > BOTTOM - minRoom) this.newPage(); else this.y += 18; }
  h2(text: string) { this.ensure(40); this.y = this.para(text, M, this.y, CW, { family: 'SpaceGrotesk', style: 'bold', size: 16, color: C.deep }) + 6; }
  h3(text: string) { this.ensure(28); this.y = this.para(text, M, this.y, CW, { family: 'SpaceGrotesk', style: 'bold', size: 11.5, color: C.deep }) + 3; }
  eyebrow(text: string, x = M, y = this.y, color = C.text) { this.font('Inter', 'bold', 7.5, color); this.doc.text(text.toUpperCase(), x, y + 6.5, { charSpace: 1 }); return y + 12; }
  text(t: string, o: { size?: number; color?: string; style?: string; indent?: number; gap?: number } = {}) {
    const x = M + (o.indent ?? 0), w = CW - (o.indent ?? 0);
    const h = this.height(t, w, o.size ?? 9.5, 1.38, 'Inter', o.style ?? 'normal');
    this.ensure(h);
    this.y = this.para(t, x, this.y, w, { size: o.size, color: o.color, style: o.style }) + (o.gap ?? 4);
  }
  bullet(t: string, size = 9.5) {
    const h = this.height(t, CW - 12, size);
    this.ensure(h);
    this.rect(M + 2, this.y + size * 0.45, 3, 3, C.brand);
    this.y = this.para(t, M + 12, this.y, CW - 12, { size }) + 3;
  }
  logo(x: number, y: number, d: number) {
    const cx = x + d / 2, cy = y + d / 2;
    this.doc.setFillColor(C.white); this.doc.circle(cx, cy, d / 2, 'F');
    const logo = runtime.logo_url || LOGO_DATA_URI;
    if (!logo || !/^data:image\/png/.test(logo)) return;
    const inner = d * 0.9;
    this.doc.saveGraphicsState();
    this.doc.circle(cx, cy, inner / 2, null); this.doc.clip(); this.doc.discardPath();
    this.doc.addImage(logo, 'PNG', cx - inner / 2, cy - inner / 2, inner, inner, 'ri-logo', 'FAST');
    this.doc.restoreGraphicsState();
  }
  miniHeader() {
    this.logo(M, 22, 20);
    this.font('Inter', 'bold', 8, C.deep); this.doc.text('Revenue Infrastructure Snapshot', M + 28, 35);
    this.rule(M, 50, W - M, C.lime, 1.2);
    this.y = 62;
  }
  footer() {
    const v = this.r.versions;
    const text = `Scenarios are illustrations under stated assumptions, not forecasts or guarantees. Reference prices are starting prices, not quotes. © Resilient Innovation. Revenue Infrastructure Calculator ${v.assessment_version}, Library ${v.library_version}, Assumptions ${v.assumptions_version}.`;
    this.rule(M, 736, W - M);
    this.para(text, M, 741, CW - 40, { size: 6.8, color: C.muted, lh: 1.3 });
    this.font('Inter', 'normal', 7, C.muted); this.doc.text(`Page ${this.page}`, W - M, 748, { align: 'right' });
  }
  /** Small table. cols: [header, width, align]. */
  table(cols: [string, number, ('left' | 'right')?][], rows: string[][], o: { size?: number; boldRow?: (i: number) => boolean } = {}) {
    const size = o.size ?? 8.5;
    const pad = 4;
    const rowH = (cells: string[]) => Math.max(...cells.map((c, i) => this.height(c, cols[i][1] - pad * 2, size))) + 6;
    const header = () => {
      this.ensure(20);
      let x = M;
      this.rect(M, this.y, CW, 16, C.soft);
      for (const [h, w, al] of cols) { this.para(h, x + pad, this.y + 3, w - pad * 2, { size: 7.5, style: 'bold', color: C.deep, align: al }); x += w; }
      this.y += 18;
    };
    header();
    rows.forEach((cells, ri) => {
      const h = rowH(cells);
      if (this.y + h > BOTTOM) { this.newPage(); header(); }
      let x = M;
      cells.forEach((c, i) => { this.para(c, x + pad, this.y + 2, cols[i][1] - pad * 2, { size, align: cols[i][2], style: o.boldRow?.(ri) ? 'bold' : 'normal', color: C.body }); x += cols[i][1]; });
      this.y += h;
      this.rule(M, this.y - 1, M + CW, '#EEF0F3');
    });
    this.y += 6;
  }
  rangeBar(p: PackageResult, max: number, x: number, y: number, w: number) {
    const rv = p.revenue!;
    const sx = (v: number) => x + (Math.max(0, v) / (max || 1)) * w;
    this.doc.setDrawColor(C.rule); this.doc.setLineWidth(1.2); this.doc.line(x, y, x + w, y);
    this.doc.setDrawColor(C.brand); this.doc.setLineWidth(4); this.doc.setLineCap('round'); this.doc.line(sx(rv.conservative), y, sx(rv.higher), y);
    this.doc.setLineCap('butt'); this.doc.setLineWidth(1.2);
    this.doc.line(sx(rv.conservative), y - 5, sx(rv.conservative), y + 5); this.doc.line(sx(rv.higher), y - 5, sx(rv.higher), y + 5);
    this.doc.setFillColor(C.white); this.doc.setDrawColor(C.deep); this.doc.setLineWidth(1.8); this.doc.circle(sx(rv.moderate), y, 4, 'FD');
  }
}

// ---------------------------------------------------------------------------
function pageCover(d: Doc, business: string) {
  const r = d.r, rec = r.recommendation!;
  d.rect(0, 0, W, 150, C.deep);
  d.rect(0, 150, W, 4, C.lime);
  d.logo(M, 32, 56);
  d.font('Inter', 'bold', 8, '#C9DE97'); d.doc.text('RESILIENT INNOVATION', M + 70, 48, { charSpace: 1 });
  d.para('Revenue Infrastructure Snapshot', M + 70, 54, CW - 70, { family: 'SpaceGrotesk', style: 'bold', size: 22, color: C.white });
  const date = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
  d.para(`${business ? business + ' · ' : ''}${date}`, M + 70, 86, CW - 70, { size: 10, color: '#E4ECD6' });
  d.para('Powered by The Boiler Room methodology', M + 70, 104, CW - 70, { size: 8.5, color: '#C9DE97' });
  d.y = 176;
  const h = r.headline;
  d.y = d.eyebrow(h.type === 'package' ? `Headline opportunity · ${h.text}` : 'Your biggest opportunity');
  if (h.type === 'package') {
    const p = r.packages.find(x => x.id === h.id)!;
    d.y = d.para(`${money100(h.range_low)}–${money100(h.range_high)}`, M, d.y, CW, { family: 'SpaceGrotesk', style: 'bold', size: 30, color: C.deep }) + 2;
    d.y = d.para(`Moderate scenario ${money100(h.moderate)} · ${p.period_label}. Range runs from the conservative to the higher scenario.`, M, d.y, CW, { size: 9.5, color: C.muted }) + 8;
  } else {
    d.y = d.para(h.text, M, d.y, CW, { family: 'SpaceGrotesk', style: 'bold', size: 20, color: C.deep }) + 6;
  }
  if (h.preventing.length) {
    d.h3("What's preventing it");
    h.preventing.forEach(x => d.bullet(x));
  }
  if (h.performance_note) d.text(h.performance_note, { size: 8.5, color: C.muted });
  d.y += 8;
  d.h3('Recommendation summary');
  const blocks: [string, string, string][] = [
    ['Recommended infrastructure solution', rec.solution_name + (rec.solution_note ? ` (${rec.solution_note.toLowerCase()})` : ''), `${rec.solution_price_label}${d.cfg.services.services[rec.solution].label ? ' · ' + d.cfg.services.services[rec.solution].label : ''}`],
    ['Financial investment outlook', d.cfg.services.outlook_text[rec.outlook], rec.capacity_package ? `Capacity package: ${r.packages.find(p => p.id === rec.capacity_package)!.name} (${r.settings.T}-month window)` : ''],
    ['Implementation readiness', rec.readiness_text, ''],
    ['Recommended next action', rec.next_action_text, ''],
  ];
  const bw = (CW - 12) / 2;
  for (let i = 0; i < 4; i += 2) {
    const hs = [0, 1].map(j => 14 + d.height(blocks[i + j][1], bw - 20, 10, 1.3, 'SpaceGrotesk', 'bold') + (blocks[i + j][2] ? d.height(blocks[i + j][2], bw - 20, 8.5) : 0) + 16);
    const bh = Math.max(...hs);
    d.ensure(bh + 10);
    [0, 1].forEach(j => {
      const x = M + j * (bw + 12), b = blocks[i + j];
      d.rect(x, d.y, bw, bh, j + i === 3 ? C.soft : C.white, 6, j + i === 3 ? C.brand : C.rule);
      d.eyebrow(b[0], x + 10, d.y + 8);
      let yy = d.para(b[1], x + 10, d.y + 22, bw - 20, { family: 'SpaceGrotesk', style: 'bold', size: 10, color: C.deep, lh: 1.3 });
      if (b[2]) yy = d.para(b[2], x + 10, yy + 2, bw - 20, { size: 8.5, color: C.muted });
      void yy;
    });
    d.y += bh + 10;
  }
  d.text(r.notes.overlap, { size: 8.5, color: C.muted });
}

function pageCards(d: Doc) {
  const r = d.r;
  d.newPage();
  d.h2('Opportunity cards');
  d.text(r.notes.overlap, { style: 'bold', color: C.deep, size: 9.5 });
  const max = Math.max(1, ...r.packages.filter(p => p.revenue).map(p => p.revenue!.higher));
  for (const p of r.packages) {
    if (!p.revenue) {
      const extra = p.data_actions.map(a => `${a.label}: ${a.action}`).join(' ');
      const h = 24 + d.height(p.reason + (extra ? ' ' + extra : ''), CW - 20, 8);
      d.ensure(h + 5);
      d.rect(M, d.y, CW, h, C.white, 5, C.rule);
      d.para(`${p.name}`, M + 10, d.y + 6, CW - 160, { family: 'SpaceGrotesk', style: 'bold', size: 10, color: C.deep });
      d.para(statusLabel(p), M + CW - 160, d.y + 7, 150, { size: 7.8, style: 'bold', color: C.text, align: 'right' });
      d.para(p.reason + (extra ? ' ' + extra : ''), M + 10, d.y + 19, CW - 20, { size: 8, color: C.body });
      d.y += h + 5;
      continue;
    }
    const lines: string[] = [];
    if (p.units && p.units_label) lines.push(`About ${units(p.units.moderate)} ${p.units_label} under the moderate scenario.`);
    if (p.capacity_bound) lines.push('Limited by open seats in at least one scenario.');
    if (p.basis === 'gap' || p.reason_code === 'modeled_manual') lines.push(p.reason);
    if (p.id === 'P1') lines.push(r.notes.attributed);
    const adjusted = p.assumptions_used.some(id => r.assumptions_used[id]?.adjusted.length);
    lines.push('Source: ' + p.source_labels.map(s => `${assumption(d.cfg, s.id).label}: ${s.label}`).join('; ') + (adjusted ? ' · Adjusted by you' : ''));
    const rowsN = 2 + (p.per_event ? 1 : 0) + (p.gross_profit?.moderate !== null ? 1 : 0);
    const textH = lines.reduce((a, l) => a + d.height(l, CW - 20, 7.8) + 1, 0);
    const h = 46 + rowsN * 11.5 + textH + 6;
    d.ensure(h + 6);
    const top = d.y;
    d.rect(M, top, CW, h, C.white, 6, C.rule);
    d.para(p.name, M + 10, top + 8, CW - 200, { family: 'SpaceGrotesk', style: 'bold', size: 11, color: C.deep });
    d.para(`${p.class === 'performance' ? 'Performance' : 'Infrastructure'} · ${statusLabel(p)} · ${p.period_label}`, M + CW - 260, top + 9, 250, { size: 7.8, color: C.text, style: 'bold', align: 'right' });
    d.rangeBar(p, max, M + 10, top + 28, CW - 20);
    // scenario rows
    let y = top + 38;
    const colW = [120, (CW - 20 - 120) / 4];
    const xs = [M + 10, ...[0, 1, 2, 3].map(i => M + 10 + colW[0] + i * colW[1])];
    const hdr = ['', 'None', 'Conservative', 'Moderate', 'Higher'];
    hdr.forEach((t, i) => i && d.para(t, xs[i], y, colW[1] - 4, { size: 7.2, style: 'bold', color: C.muted, align: 'right' }));
    y += 10;
    const row = (label: string, v: any) => {
      d.para(label, xs[0], y, colW[0], { size: 8.2, color: C.muted });
      ['none', ...SC].forEach((s, i) => d.para(money100(v[s]), xs[i + 1], y, colW[1] - 4, { size: 8.2, style: s === 'moderate' ? 'bold' : 'normal', color: s === 'moderate' ? C.deep : C.body, align: 'right' }));
      y += 11.5;
    };
    row(p.period_label, p.revenue);
    row('Monthly', p.monthly);
    if (p.per_event) row('Per event', p.per_event);
    if (p.gross_profit && p.gross_profit.moderate !== null) row('Gross profit', p.gross_profit);
    y += 2;
    for (const l of lines) y = d.para(l, M + 10, y, CW - 20, { size: 7.8, color: C.muted }) + 1;
    d.y = top + h + 5;
  }
}

const statusLabel = (p: PackageResult) => ({ modeled: 'Modeled', not_modeled: 'Not modeled yet', measure_first: 'Measure first', optimize: 'Optimize', strategic: 'Strategy decision', dropped: 'Not applicable' } as any)[p.status];

function pageFindings(d: Doc) {
  const r = d.r, B = d.cfg.findings.buildlist;
  d.section();
  d.h2('Foundational findings');
  if (!r.findings.length) d.text('No foundational gaps found.');
  for (const f of r.findings) {
    const h = d.height(f.text, CW - 22, 9) + 18;
    d.ensure(h + 4);
    d.rect(M, d.y, 3, h, C.brand);
    d.para(f.title, M + 12, d.y + 2, CW - 22, { family: 'SpaceGrotesk', style: 'bold', size: 9.5, color: C.deep });
    d.para(f.text, M + 12, d.y + 15, CW - 22, { size: 9 });
    d.y += h + 4;
  }
  d.y += 6;
  d.h2('What to build, in order');
  d.text('Workflows use plain names so your team or any provider can act on this list.', { size: 8.5, color: C.muted });
  const names = (ids: string[]) => ids.map(id => r.packages.find(p => p.id === id)?.name ?? id).join(', ');
  d.table([['#', 18], ['Workflow and action', 205], ['When', 62], ['Why, and what it supports', CW - 18 - 205 - 62]],
    r.build_list.map(b => [String(b.rank), `${b.plain_name}\n${b.action}`, B.timing_labels[b.timing], `${b.reason}${b.packages.length ? ' Supports: ' + names(b.packages) + '.' : ''} Effort: ${b.effort}. Now: ${b.state}.${b.depends_on.length && b.tier < 4 ? ' Depends on: ' + b.depends_on.map(id => r.workflows.find(w => w.id === id)?.plain_name ?? id).join(', ') + '.' : ''}`]), { size: 7.6 });
}

function pageSnapshot(d: Doc) {
  const r = d.r;
  // Continue on the current page when the build list leaves room; otherwise start a new one.
  d.section(330);
  d.h2('Infrastructure snapshot');
  // Stage strip
  const groups = stageGroups(r, d.cfg);
  const labelW = 130, barW = CW - labelW;
  for (const g of groups.filter((g: any) => g.key !== 'enablement' && g.workflows.length)) {
    d.ensure(20);
    d.para(g.label, M, d.y + 2, labelW, { size: 8.5, style: 'bold', color: C.deep });
    const total = g.workflows.length; let x = M + labelW;
    for (const s of STATE_ORDER) {
      const n = g.workflows.filter((w: any) => w.derived_state === s).length; if (!n) continue;
      const w = (n / total) * barW; const col = STATE_COLORS[s];
      d.rect(x, d.y, w - 2, 15, col.fill, 2, col.border);
      if (w > 16) d.para(String(n), x, d.y + 3, w - 2, { size: 7.5, style: 'bold', color: col.text, align: 'center' });
      x += w;
    }
    d.y += 19;
  }
  // legend
  let lx = M; d.ensure(16);
  for (const s of STATE_ORDER) {
    const col = STATE_COLORS[s]; d.font('Inter', 'normal', 7); const tw = d.doc.getTextWidth(s) + 14;
    if (lx + tw > M + CW) { lx = M; d.y += 12; }
    d.rect(lx, d.y + 1, 8, 8, col.fill, 1, col.border); d.para(s, lx + 11, d.y, tw, { size: 7, color: C.muted }); lx += tw + 6;
  }
  d.y += 18;
  d.h3('Coverage');
  const cv = r.coverage;
  const rows: [string, [number, number], [number, number] | null, string][] = [
    ['Existence coverage', cv.existence, cv.projected_existence, ''],
    ['Automation coverage', cv.automation, cv.projected_automation, ''],
    ['Measurement coverage', cv.measurement, cv.projected_measurement, ''],
    ['Effectiveness', cv.effectiveness, null, `${cv.effectiveness[1]} evaluated`],
  ];
  for (const [label, t, p, extra] of rows) {
    d.ensure(34);
    d.para(label, M, d.y, 160, { size: 8.8, style: 'bold', color: C.deep });
    d.para(`Today ${ratio(t)}${p ? ` · Projected ${ratio(p)}` : ''}${extra ? ' · ' + extra : ''}`, M + 160, d.y, CW - 160, { size: 8.5, align: 'right' });
    const by = d.y + 13, bw = CW;
    d.rect(M, by, bw, 6, C.soft, 2, C.rule); if (t[1]) d.rect(M, by, bw * t[0] / t[1], 6, C.brand, 2);
    if (p) { d.doc.setDrawColor(C.brand); d.doc.setLineWidth(1); d.doc.setLineDashPattern([3, 2], 0); if (p[1]) d.doc.rect(M, by + 9, bw * p[0] / p[1], 6); d.doc.setLineDashPattern([], 0); }
    d.y = by + 22;
  }
  d.text(`Not sure answers: ${cv.unknown_count}. Projected means "if the build list is completed"; it is never a measured value.`, { size: 8, color: C.muted });
  d.h3('Workflows by stage');
  const colW = (CW - 18) / 2;
  const blocks = groups.filter((g: any) => g.workflows.length);
  const nameW = colW - 104;
  const lineH = (w: any) => d.height(w.plain_name, nameW, 7.6, 1.25) + 1.5;
  const blockH = (g: any) => 13 + g.workflows.reduce((a: number, w: any) => a + lineH(w), 0) + 4;
  // Fill the left column, then the right, keeping each stage together.
  const total = blocks.reduce((a: number, g: any) => a + blockH(g), 0);
  let colY = [d.y, d.y]; let col = 0; let acc = 0;
  d.ensure(Math.min(total / 2 + 20, BOTTOM - d.y));
  const startY = d.y; colY = [startY, startY];
  for (const g of blocks) {
    if (col === 0 && acc + blockH(g) > total / 2 + 10 && acc > 0) col = 1;
    acc += blockH(g);
    let y = colY[col];
    if (y + blockH(g) > BOTTOM) { d.newPage(); colY = [d.y, d.y]; col = 0; acc = 0; y = d.y; }
    const x = M + col * (colW + 18);
    d.para(g.label, x, y, colW, { size: 8.5, style: 'bold', color: C.text }); y += 12;
    for (const w of g.workflows) {
      const lh = lineH(w);
      d.para(w.plain_name, x + 6, y, nameW, { size: 7.6, lh: 1.25 });
      d.para(w.derived_state, x + colW - 95, y, 95, { size: 7.6, style: 'bold', color: STATE_COLORS[w.derived_state].text === '#FFFFFF' ? C.deep : STATE_COLORS[w.derived_state].text, align: 'right' });
      y += lh;
    }
    colY[col] = y + 4;
  }
  d.y = Math.max(colY[0], colY[1]);
}

function pageOutlook(d: Doc) {
  const r = d.r, rec = r.recommendation!;
  d.section();
  d.h2('Financial investment outlook');
  const svc = d.cfg.services.services[rec.solution];
  d.text(`Recommended solution: ${rec.solution_name}. ${rec.solution_price_label}${svc.label ? ' (' + svc.label.toLowerCase() + ')' : ''}.`, { style: 'bold', color: C.deep });
  rec.solution_reasons.forEach(x => d.bullet(x, 9));
  d.y += 4;
  d.text(d.cfg.services.outlook_text[rec.outlook], { style: 'bold', color: C.deep });
  const infra = r.packages.filter(p => p.status === 'modeled' && p.class === 'infrastructure' && p.capacity);
  if (infra.length) {
    d.h3('Modeled investment capacity (gross profit less tool costs)');
    d.table([['Opportunity', 150], ['T = 12 · Cons.', 63, 'right'], ['Moderate', 63, 'right'], ['Higher', 63, 'right'], ['T = 18 · Cons.', 63, 'right'], ['Moderate', 59, 'right'], ['Higher', 59, 'right']],
      infra.map(p => [p.name + (p.id === rec.capacity_package ? ' (capacity package)' : ''), ...(['T12', 'T18'] as const).flatMap(T => SC.map(s => money100(p.capacity![T][s])))]),
      { boldRow: i => infra[i].id === rec.capacity_package });
    d.text('Capacity is shown per opportunity and is never added up across opportunities.', { size: 8.2, color: C.muted });
    const headName = r.headline.type === 'package' ? r.packages.find(p => p.id === r.headline.id)?.name : null;
    const cap = r.packages.find(p => p.id === rec.capacity_package);
    if (cap && headName && cap.name !== headName) d.text(`The capacity package (${cap.name}) differs from the headline opportunity (${headName}).`, { size: 8.5 });
  } else {
    d.text("Capacity can't be calculated: margin is unknown, or no infrastructure opportunity could be modeled.", { color: C.muted });
  }
  d.text(r.notes.capacity_label, { size: 8.2, color: C.muted });
  d.h3('Cash-flow assumptions');
  const s = r.settings;
  const curve = assumption(d.cfg, 'A14').values.curve.map((x: number) => pct(x)).join(' / ');
  [`Implementation: ${s.L} month${s.L === 1 ? '' : 's'} with no results, then a ${s.R}-month ramp to full run rate.`,
   `Payback window shown: ${s.T} months (alternative ${s.T_alt}).`,
   `One-time responses (win-back, re-engagement) arrive ${curve} over the three periods after go-live.`,
   `Monthly tool budget of ${money10(r.inputs.num.F3?.value ?? 0)} is subtracted for every month after implementation.`,
   'Event revenue lands in event months only and is capped at open seats.'].forEach(x => d.bullet(x, 8.8));
  if (rec.non_revenue_value.length) { d.h3('Value beyond revenue'); rec.non_revenue_value.forEach(x => d.bullet(x, 9)); }
  d.h3('Implementation readiness');
  d.text(rec.readiness_text);
  d.h3('Recommended next action');
  d.text(rec.next_action_text, { style: 'bold', color: C.deep });
  if (rec.next_action_copy) d.text(rec.next_action_copy, { size: 9 });
}

function pageAssumptions(d: Doc) {
  const r = d.r;
  d.section();
  d.h2('Assumptions and limitations');
  d.table([['Rate', 190], ['Conservative', 72, 'right'], ['Moderate', 72, 'right'], ['Higher', 72, 'right'], ['Source type', CW - 190 - 216]],
    Object.entries(r.assumptions_used).map(([id, u]) => [u.label, displayRate(d.cfg, id, u.conservative), displayRate(d.cfg, id, u.moderate), displayRate(d.cfg, id, u.higher), u.source_label + (u.adjusted.length ? ` · Adjusted by you (${u.adjusted.join(', ')})` : '')]), { size: 8 });
  const ov = Object.entries(r.assumption_overrides);
  if (ov.length) { d.h3('Adjusted by you'); ov.forEach(([k, v]) => d.bullet(`${assumption(d.cfg, k.split('.')[0]).label}, ${k.split('.')[1]}: ${displayRate(d.cfg, k.split('.')[0], v)}`, 8.8)); }
  d.h3('Attributed versus incremental');
  d.text(r.notes.attributed, { size: 9 });
  d.h3('Limitations');
  const lims = Object.keys(r.assumptions_used).map(id => assumption(d.cfg, id)).filter((a: any) => a.limitations).map((a: any) => `${a.label}: ${a.limitations}`);
  ['Projections are scenarios, not promises. Every rate is a labeled assumption you can adjust.',
   'Opportunities overlap and are never added together.',
   'An unknown input is never treated as zero; affected opportunities are not modeled until you collect it.',
   ...lims].forEach(x => d.bullet(x, 8.6));
  if (r.data_actions.length) { d.h3('Numbers to collect'); r.data_actions.forEach(a => d.bullet(`${a.label}: ${a.action}`, 8.6)); }
}

const FORMULA_TEXT: Record<string, string> = {
  recurring_rate: 'max(0, abandoned checkouts × rate − current attributed orders) × AOV × 12',
  finite_monthly: 'never-purchased subscribers × [1 − (1 − monthly rate)^12] × AOV',
  recurring_points: 'customers (12 months) × repeat-rate lift × extra orders per new repeat buyer × AOV',
  one_time: 'lapsed customers × return rate × AOV',
  recurring_relative: 'monthly orders × relative lift × AOV × 12',
  event_relative: 'tickets per event × relative lift × revenue per attendee × events',
  event_finite: 'min(subscribers × [1 − (1 − rate per event)^events], open seats × events) × revenue per attendee',
  event_steady_points: 'min(attendees × repeat lift × extra events, open seats × events) × revenue per attendee',
  event_one_time: 'min(dormant attendees × return rate, open seats × events) × revenue per attendee',
  event_recovery: 'incomplete registrations × rate × revenue per attendee × events',
};

function pageAppendix(d: Doc) {
  const r = d.r;
  const modeled = r.packages.filter(p => p.revenue);
  if (!modeled.length) return;
  d.newPage();
  d.h2('Appendix: calculation detail');
  d.text('Inputs, formula and result for each scenario. Values here are rounded to the nearest $10; the rest of the report rounds to $100.', { size: 8.5, color: C.muted });
  for (const p of modeled) {
    const def = packageDef(d.cfg, p.id);
    const formula = typeof def.formula === 'string' ? def.formula : def.formula[p.branch as string];
    const inputs = Object.entries(p.inputs_used).filter(([, v]) => v !== null).map(([id, v]) => {
      const q = questionDef(d.cfg, id); const isPct = d.cfg.questionnaire.percent_fields.includes(id);
      const shown = isPct ? pct(v as number, 1) : q?.kind === 'currency' ? '$' + (v as number).toLocaleString('en-US') : (v as number).toLocaleString('en-US', { maximumFractionDigits: 2 });
      return `${q?.label ?? id}: ${shown}`;
    });
    if (p.current_attributed_orders) inputs.push(`Current attributed orders (last 30 days): ${p.current_attributed_orders}`);
    if (formula.startsWith('event') && r.inputs.derived.open_seats_per_event.value !== null) inputs.push(`Open seats per event: ${r.inputs.derived.open_seats_per_event.value}`);
    const rates = p.assumptions_used.map(id => `${assumption(d.cfg, id).label}: ${SC.map(s => displayRate(d.cfg, id, (r.assumptions_used[id] as any)?.[s] ?? null)).join(' / ')}`);
    const need = 16 + d.height(inputs.join('; '), CW, 8) + d.height(FORMULA_TEXT[formula] ?? formula, CW, 8) + 60;
    d.ensure(need);
    d.h3(`${p.name} · ${p.period_label}`);
    d.text('Inputs: ' + inputs.join('; ') + '.', { size: 8 , gap: 2 });
    d.text('Rates (conservative / moderate / higher): ' + rates.join('; ') + '.', { size: 8, gap: 2 });
    d.text('Formula: ' + (FORMULA_TEXT[formula] ?? formula), { size: 8, gap: 4 });
    d.table([['Scenario', 110], ['Units', 90, 'right'], ['Revenue', 110, 'right'], ['Gross profit', 110, 'right'], ['Capacity T12 / T18', CW - 420, 'right']],
      SC.map(s => [SCL[s], units(p.units?.[s]), money10(p.revenue![s]), money10(p.gross_profit?.[s] ?? null), p.capacity ? `${money10(p.capacity.T12[s])} / ${money10(p.capacity.T18[s])}` : 'Not applicable']), { size: 8 });
  }
}

export async function buildPdf(r: Result, cfg: Config, business: string): Promise<any> {
  if (!r.recommendation) throw new Error('The PDF needs the full Part Two result.');
  const [JsPDF, fonts] = await Promise.all([loadLib(), loadFonts()]);
  const doc = new JsPDF({ unit: 'pt', format: 'letter', compress: true });
  for (const [file, b64] of fonts) doc.addFileToVFS(file, b64);
  for (const [file, family, style] of FONTS) doc.addFont(file, family, style);
  doc.setProperties({ title: 'Revenue Infrastructure Snapshot', subject: 'Resilient Innovation Revenue Infrastructure Calculator', author: 'Resilient Innovation', creator: `Revenue Infrastructure Calculator ${r.versions.assessment_version}` });
  const d = new Doc(doc, r, cfg);
  pageCover(d, business);
  pageCards(d);
  pageFindings(d);
  pageSnapshot(d);
  pageOutlook(d);
  pageAssumptions(d);
  pageAppendix(d);
  d.footer();
  return doc;
}

export async function downloadReport(r: Result, cfg: Config, business: string): Promise<void> {
  const doc = await buildPdf(r, cfg, business);
  doc.save(reportFilename(business));
}
