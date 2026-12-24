// App shell: state, autosave, dynamic flow, question screens and navigation.
// Results rendering lives in results.ts; the engine in /engine has no DOM.
import { runAssessment, validateAnswers, hasBlockingErrors, buildPayload, buildPartialPayload, defaultConfig } from '../engine/index';
import type { Answers, Branch, Overrides, Result } from '../engine/index';
import type { ValidationIssue } from '../engine/inputs';
import { applies } from '../engine/applicability';
import { normalizeInputs } from '../engine/inputs';
import { esc, parseNumber, withSeparators } from './format';
import { load, save, remove } from './storage';
import { runtime, isLive } from './runtime';
import { submit, flushQueue, beacon, type SubmitOptions } from '../integrations/submit';
import { renderSnapshot, renderReport, bindReport } from './results';
import { LOGO_DATA_URI } from './logo';

/* eslint-disable @typescript-eslint/no-explicit-any */
const config = defaultConfig;
const Q = config.questionnaire;
const STATE_KEY = 'ric-v1-state';
const STAGES_IN_C = ['front_door', 'conversion', 'customer_development', 'retention', 'reactivation'];

export interface AppState {
  v: 1;
  submission_id: string;
  started_at: string;
  saved_at?: number;
  answers: Answers;
  pos: string;
  overrides: Overrides;
  contact: { first_name: string; email: string; business_name: string; consent_marketing: boolean };
  honeypot: string;
  source: Record<string, string>;
  sent: { partial?: boolean; complete?: boolean; complete_email?: string };
  part1_viewed?: boolean;
  add_secondary?: boolean;
}

interface Screen {
  key: string;
  part: 1 | 2;
  kind: 'intro' | 'questions' | 'inventory' | 'snapshot' | 'contact' | 'results';
  questions?: any[];
  stage?: string;
  branch?: Branch;
  title?: string;
}

function uuid(): string {
  try { if (crypto.randomUUID) return crypto.randomUUID(); } catch { /* fall through */ }
  const b = new Uint8Array(16);
  try { crypto.getRandomValues(b); } catch { for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256); }
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map(x => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function captureSource(): Record<string, string> {
  const p = new URLSearchParams(location.search);
  const g = (k: string) => (p.get(k) || '').slice(0, 200);
  return {
    page_url: location.href.split('#')[0].slice(0, 500), referrer: (document.referrer || '').slice(0, 500),
    utm_source: g('utm_source'), utm_medium: g('utm_medium'), utm_campaign: g('utm_campaign'), utm_content: g('utm_content'), utm_term: g('utm_term'),
    event_code: g('event_code') || runtime.event_code || '',
  };
}

function freshState(): AppState {
  return {
    v: 1, submission_id: uuid(), started_at: new Date().toISOString(), answers: {}, pos: 'intro', overrides: {},
    contact: { first_name: '', email: '', business_name: '', consent_marketing: false }, honeypot: '', source: captureSource(), sent: {},
  };
}

function restore(): AppState | null {
  const s = load<AppState>(STATE_KEY);
  if (!s || s.v !== 1 || !s.saved_at) return null;
  if (Date.now() - s.saved_at > runtime.autosave_days * 864e5) { remove(STATE_KEY); return null; }
  return s;
}

// ---------------------------------------------------------------------------
// Flow
const isDesktop = () => typeof matchMedia !== 'undefined' && matchMedia('(min-width: 768px)').matches;
const branchModule = (b: Branch) => (b === 'ecommerce' ? Q.modules.B_ecommerce : Q.modules.B_events) as any[];

function branchScreens(b: Branch, grouped: boolean, part: 1): Screen[] {
  const qs = branchModule(b);
  // EV1 is one question with two parts (type and count): keep them together.
  const units: any[][] = [];
  for (const q of qs) {
    if (q.id === 'EV1') units[units.length - 1].push(q);
    else units.push([q]);
  }
  const out: Screen[] = [];
  const size = grouped ? 4 : 1;
  let cur: any[] = [];
  const flush = () => { if (cur.length) { out.push({ key: `B:${b}:${cur[0].id}`, part, kind: 'questions', questions: cur, branch: b }); cur = []; } };
  for (const u of units) {
    if (cur.length + u.length > size && cur.length) flush();
    cur.push(...u);
    if (cur.length >= size) flush();
  }
  flush();
  return out;
}

export function buildFlow(state: AppState, grouped = isDesktop()): Screen[] {
  const a = state.answers as any;
  const screens: Screen[] = [{ key: 'intro', part: 1, kind: 'intro' }];
  for (const q of Q.modules.A) {
    if (q.show_if && !Object.entries(q.show_if).every(([k, vals]) => (vals as string[]).includes(a[k]))) continue;
    screens.push({ key: `A:${q.id}`, part: 1, kind: 'questions', questions: [q] });
  }
  const inputs = normalizeInputs(state.answers, config);
  const primary = inputs.primary;
  screens.push(...branchScreens(primary, grouped, 1));
  screens.push({ key: 'snapshot', part: 1, kind: 'snapshot' });
  if (a.A1 === 'both' && state.add_secondary && inputs.secondary) {
    screens.push(...branchScreens(inputs.secondary, grouped, 1));
    screens.push({ key: 'snapshot2', part: 1, kind: 'snapshot' });
  }
  const withSecondary = normalizeInputs({ ...state.answers, secondary_answered: !!(a.A1 === 'both' && state.add_secondary) }, config);
  for (const stage of STAGES_IN_C) {
    const rows = config.library.workflows.filter((w: any) => w.stage === stage && w.status === 'active'
      && w.models.some((m: Branch) => withSecondary.branches.includes(m))
      && applies(w.applies_when, withSecondary, config, w.models));
    if (rows.length) screens.push({ key: `C:${stage}`, part: 2, kind: 'inventory', stage, questions: rows });
  }
  for (const d of Q.modules.D) screens.push({ key: `D:${d.id}`, part: 2, kind: 'questions', questions: [{ ...d, type: 'score' }] });
  const c1 = a.inventory?.C1;
  if ((c1 === 'manual' || c1 === 'automated') && (a.tracked || []).includes('C1')) {
    screens.push({ key: 'E:PERF', part: 2, kind: 'questions', questions: Q.modules.E, title: 'Abandoned checkout results' });
  }
  for (const q of Q.modules.G) screens.push({ key: `G:${q.id}`, part: 2, kind: 'questions', questions: [q] });
  for (const q of Q.modules.F) screens.push({ key: `F:${q.id}`, part: 2, kind: 'questions', questions: [q] });
  screens.push({ key: 'contact', part: 2, kind: 'contact' });
  screens.push({ key: 'results', part: 2, kind: 'results' });
  return screens;
}

// ---------------------------------------------------------------------------
// Rendering helpers
const optionsFor = (q: any, state: AppState) => {
  if (q.options_by_branch) return q.options_by_branch[normalizeInputs(state.answers, config).primary];
  return q.options;
};

function choiceHtml(q: any, value: unknown, state: AppState, name = q.id): string {
  const opts = optionsFor(q, state) as { value: string; label: string }[];
  const cols = opts.length >= 4 ? ' ric-options--2' : '';
  return `<fieldset class="ric-q" data-q="${q.id}">
    <legend id="ric-l-${q.id}">${esc(q.label)}</legend>
    ${q.hint ? `<span class="ric-hint">${esc(q.hint)}</span>` : ''}
    <div class="ric-options${cols}">
      ${opts.map(o => `<label class="ric-option"><input type="radio" name="${name}" value="${esc(o.value)}" ${String(value) === o.value ? 'checked' : ''}><span class="ric-option__mark" aria-hidden="true"></span><span>${esc(o.label)}</span></label>`).join('')}
    </div>
    <div class="ric-q-msgs" data-msgs="${q.id}"></div>
  </fieldset>${q.followup && ['yes', 'some'].includes(String(value)) ? numberHtml(q.followup, (state.answers as any)[q.followup.id], state) : ''}`;
}

function scoreHtml(q: any, value: unknown): string {
  const opts = [...q.levels.map((l: string, i: number) => ({ value: String(i), label: l })), { value: 'unsure', label: Q.enablement_unsure_label }];
  return `<fieldset class="ric-q" data-q="${q.id}">
    <legend>${esc(q.label)}</legend>
    <div class="ric-options">
      ${opts.map(o => `<label class="ric-option"><input type="radio" name="${q.id}" value="${o.value}" data-score="1" ${String(value) === o.value ? 'checked' : ''}><span class="ric-option__mark" aria-hidden="true"></span><span>${esc(o.label)}</span></label>`).join('')}
    </div>
    <div class="ric-q-msgs" data-msgs="${q.id}"></div>
  </fieldset>`;
}

function numberHtml(q: any, value: unknown, state: AppState): string {
  const unknown = value === 'unknown';
  const isPct = q.kind === 'percent' || (q.kind === 'percent_or_count' && (state.answers as any).EC7_mode !== 'count');
  const isCount = q.kind === 'percent_or_count' && (state.answers as any).EC7_mode === 'count';
  const prefix = q.kind === 'currency' ? '$' : '';
  const suffix = isPct ? '%' : (q.unit === 'days' ? 'days' : '');
  const mode = q.kind === 'currency' || isPct ? 'decimal' : 'numeric';
  const shown = typeof value === 'number' ? withSeparators(value) : '';
  const hintId = q.hint || q.note ? `ric-h-${q.id}` : '';
  return `<div class="ric-q" data-q="${q.id}">
    <label class="ric-q__label" for="ric-in-${q.id}">${esc(isCount ? (q.count_label || q.label) : q.label)}</label>
    ${q.hint ? `<span class="ric-hint" id="${hintId}">${esc(q.hint)}</span>` : ''}
    ${q.note ? `<span class="ric-hint" id="${hintId}">${esc(q.note)}</span>` : ''}
    ${q.kind === 'percent_or_count' ? `<div class="ric-toggle" role="group" aria-label="Enter as">
        <button type="button" data-ec7mode="pct" aria-pressed="${!isCount}">Percent</button>
        <button type="button" data-ec7mode="count" aria-pressed="${isCount}">Count of repeat buyers</button></div>` : ''}
    <div class="ric-num">
      <div class="ric-num__box">${prefix ? `<span class="ric-num__affix" aria-hidden="true">${prefix}</span>` : ''}
        <input id="ric-in-${q.id}" type="text" inputmode="${mode}" autocomplete="off" data-num="${q.id}" value="${esc(shown)}" ${unknown ? 'disabled' : ''} ${hintId ? `aria-describedby="${hintId}"` : ''} aria-invalid="false">
        ${suffix ? `<span class="ric-num__affix" aria-hidden="true">${suffix}</span>` : ''}</div>
      ${q.allow_unknown !== false ? `<button type="button" class="ric-chip" data-unknown="${q.id}" aria-pressed="${unknown}">${esc(Q.numeric_unknown_label)}</button>` : ''}
    </div>
    <div class="ric-q-msgs" data-msgs="${q.id}"></div>
  </div>`;
}

function questionHtml(q: any, state: AppState): string {
  const v = (state.answers as any)[q.id];
  if (q.type === 'choice') return choiceHtml(q, v, state);
  if (q.type === 'score') return scoreHtml(q, v);
  return numberHtml(q, v, state);
}

function inventoryHtml(screen: Screen, state: AppState): string {
  const inv = state.answers.inventory || {};
  const rows = screen.questions!;
  const stageLabel = config.library.stages.find((s: any) => s.key === screen.stage).label;
  return `<p class="ric-eyebrow">${esc(stageLabel)}</p>
  <h2 class="ric-h2" tabindex="-1" data-focus>Which of these are in place today?</h2>
  <p class="ric-muted ric-p">Answer for each row. "Not sure" is a fine answer; it never counts as automated.</p>
  ${rows.map((w: any) => `<fieldset class="ric-row" data-q="inv:${w.id}">
      <legend>${esc(w.plain_name)}</legend>
      <p class="ric-row__desc">${esc(w.description)}</p>
      <div class="ric-options">
        ${(Q.inventory_options as any[]).map(o => `<label class="ric-option"><input type="radio" name="inv-${w.id}" value="${o.value}" data-inv="${w.id}" ${inv[w.id] === o.value ? 'checked' : ''}><span class="ric-option__mark" aria-hidden="true"></span><span>${esc(o.label)}</span></label>`).join('')}
      </div>
      <div class="ric-q-msgs" data-msgs="inv:${w.id}"></div>
    </fieldset>`).join('')}
  <div data-track-wrap>${trackHtml(rows, state)}</div>`;
}

function trackHtml(rows: any[], state: AppState): string {
  const inv = state.answers.inventory || {};
  const tracked = new Set(state.answers.tracked || []);
  const yes = rows.filter((w: any) => inv[w.id] === 'manual' || inv[w.id] === 'automated');
  if (!yes.length) return '';
  return `<fieldset class="ric-q ric-panel">
    <legend>${esc(Q.track_question)}</legend>
    <span class="ric-hint">Choose any that apply. Leave all unticked if you don't track results.</span>
    <div class="ric-options">
      ${yes.map((w: any) => `<label class="ric-option ric-option--check"><input type="checkbox" data-track="${w.id}" ${tracked.has(w.id) ? 'checked' : ''}><span class="ric-option__mark" aria-hidden="true"></span><span>${esc(w.plain_name)}</span></label>`).join('')}
    </div>
  </fieldset>`;
}

function contactHtml(state: AppState): string {
  const c = state.contact;
  const privacy = isLive(runtime.privacy_url) ? `<a href="${esc(runtime.privacy_url)}" target="_blank" rel="noopener">Privacy policy</a>` : `<span class="ric-muted">Privacy policy (link to be added)</span>`;
  return `<h2 class="ric-h2" tabindex="-1" data-focus>Where should we send your report?</h2>
  <p class="ric-p">Your report is ready on the next screen. You can download the PDF without an email. Add your email if you'd like a summary sent to you.</p>
  ${contactFields(c, 'ric-c', privacy)}`;
}

export function contactFields(c: AppState['contact'], prefix: string, privacy: string): string {
  return `<div class="ric-field"><label for="${prefix}-first">First name</label><input type="text" id="${prefix}-first" data-contact="first_name" autocomplete="given-name" value="${esc(c.first_name)}"></div>
  <div class="ric-field"><label for="${prefix}-email">Email <span class="ric-muted ric-small">(needed for the emailed report)</span></label><input type="email" id="${prefix}-email" data-contact="email" autocomplete="email" inputmode="email" value="${esc(c.email)}" aria-describedby="${prefix}-privacy"><p class="ric-small ric-muted" id="${prefix}-privacy">${privacy}</p></div>
  <div class="ric-field"><label for="${prefix}-biz">Business name <span class="ric-muted ric-small">(optional)</span></label><input type="text" id="${prefix}-biz" data-contact="business_name" autocomplete="organization" value="${esc(c.business_name)}"></div>
  <div class="ric-field"><label class="ric-consent"><input type="checkbox" data-contact="consent_marketing" ${c.consent_marketing ? 'checked' : ''}><span>${esc(Q.contact.consent_text)}</span></label></div>
  <div class="ric-hp" aria-hidden="true"><label for="${prefix}-hp">Company website</label><input type="text" id="${prefix}-hp" name="company_website_2" data-honeypot tabindex="-1" autocomplete="off"></div>
  <div class="ric-q-msgs" data-msgs="contact"></div>`;
}

const emailOk = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e.trim());

// ---------------------------------------------------------------------------
export class App {
  root: HTMLElement;
  state: AppState;
  flow: Screen[] = [];
  ackWarnings = new Set<string>();
  result: Result | null = null;
  live!: HTMLElement;
  main!: HTMLElement;

  constructor(root: HTMLElement) {
    this.root = root;
    this.state = restore() || freshState();
    this.renderShell();
    this.go(this.state.pos, false);
    window.addEventListener('online', () => this.flush());
    this.flush();
    const onHide = () => this.maybeBeacon();
    window.addEventListener('pagehide', onHide);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') onHide(); });
    let wasDesktop = isDesktop();
    window.addEventListener('resize', () => { const d = isDesktop(); if (d !== wasDesktop) { wasDesktop = d; this.go(this.state.pos, false); } });
    this.setupResize();
  }

  get submitOptions(): SubmitOptions { return { url: runtime.webhook_url, attempts: runtime.retry_attempts, baseMs: runtime.retry_base_ms }; }

  persist() { this.state.saved_at = Date.now(); save(STATE_KEY, this.state); }

  renderShell() {
    const logo = runtime.logo_url || LOGO_DATA_URI;
    this.root.innerHTML = `<header class="ric-header"><div class="ric-header__inner">
      <span class="ric-logo">${logo ? `<img src="${esc(logo)}" alt="Resilient Innovation">` : ''}</span>
      <span><span class="ric-header__name">Revenue Infrastructure Calculator</span><span class="ric-header__sub">Powered by The Boiler Room methodology</span></span>
      <span class="ric-header__spacer"></span>
      <button type="button" class="ric-linkbtn" data-action="restart">Start over</button>
    </div></header>
    <div class="ric-sr" aria-live="polite" aria-atomic="true" data-live></div>
    <main class="ric-wrap" data-main></main>`;
    this.live = this.root.querySelector('[data-live]')!;
    this.main = this.root.querySelector('[data-main]')!;
    this.root.addEventListener('click', e => this.onClick(e));
    this.root.addEventListener('change', e => this.onChange(e));
    this.root.addEventListener('input', e => this.onInput(e));
    this.root.addEventListener('focusout', e => this.onBlur(e));
  }

  announce(msg: string) { this.live.textContent = ''; setTimeout(() => { this.live.textContent = msg; }, 30); }

  current(): Screen { return this.flow.find(s => s.key === this.state.pos) || this.flow[0]; }

  go(key: string, focus = true) {
    this.flow = buildFlow(this.state);
    let screen = this.flow.find(s => s.key === key);
    if (!screen) {
      // Layout changed (grouping) or flow changed: find the screen holding this question.
      const qid = key.split(':').pop();
      screen = this.flow.find(s => s.questions?.some(q => q.id === qid)) || this.flow[0];
    }
    this.state.pos = screen.key;
    this.persist();
    this.render(screen);
    if (focus) {
      const f = this.main.querySelector<HTMLElement>('[data-focus]');
      f?.focus({ preventScroll: true });
      this.root.scrollIntoView({ block: 'start', behavior: 'auto' });
    }
  }

  progressHtml(screen: Screen): string {
    if (screen.kind === 'intro' || screen.kind === 'results' || screen.kind === 'snapshot') return '';
    const inPart = this.flow.filter(s => s.part === screen.part && !['intro', 'snapshot', 'results'].includes(s.kind));
    const i = inPart.findIndex(s => s.key === screen.key);
    const pct = Math.round((i / inPart.length) * 100);
    const label = screen.part === 1 ? 'Part One: Find your revenue opportunity' : "Part Two: Find out what's stopping you";
    return `<div class="ric-progress"><div class="ric-progress__label"><span>${label}</span><span>${pct}%</span></div>
      <div class="ric-progress__track" role="progressbar" aria-label="${label}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><div class="ric-progress__fill" style="width:${pct}%"></div></div></div>`;
  }

  render(screen: Screen) {
    const back = `<button type="button" class="ric-btn ric-btn--ghost" data-action="back">Back</button>`;
    let body = '';
    if (screen.kind === 'intro') {
      const resume = this.state.saved_at && Object.keys(this.state.answers).length > 0;
      body = `<p class="ric-eyebrow">Free calculator</p>
        <h1 class="ric-h1" tabindex="-1" data-focus>Find your revenue opportunity, and what's stopping you</h1>
        <p class="ric-lede">For e-commerce and event businesses. Part One sizes your revenue opportunities from a few numbers. Part Two checks which workflows are in place and shows what to build next.</p>
        <ul class="ric-list ric-p"><li>About 10 minutes in total. Part One takes about 4.</li><li>Not sure of a number? Choose "I don't know". We never treat it as zero.</li><li>Your answers are saved on this device for 14 days.</li></ul>
        <div class="ric-actions"><button type="button" class="ric-btn" data-action="next">${resume ? 'Continue where you left off' : 'Start'}</button>
        ${resume ? '<button type="button" class="ric-btn ric-btn--ghost" data-action="restart">Start over</button>' : ''}</div>`;
    } else if (screen.kind === 'questions') {
      const title = screen.title ? `<h2 class="ric-h2" tabindex="-1" data-focus>${esc(screen.title)}</h2>` : '';
      body = `${title}<div class="ric-panel" ${title ? '' : 'tabindex="-1" data-focus'}>${screen.questions!.map(q => questionHtml(q, this.state)).join('')}</div>
        <div class="ric-actions ric-actions--split">${back}<button type="button" class="ric-btn" data-action="next">Next</button></div>`;
    } else if (screen.kind === 'inventory') {
      body = `${inventoryHtml(screen, this.state)}<div class="ric-actions ric-actions--split">${back}<button type="button" class="ric-btn" data-action="next">Next</button></div>`;
    } else if (screen.kind === 'snapshot') {
      this.result = runAssessment({ ...this.state.answers, secondary_answered: screen.key === 'snapshot2' }, config, this.state.overrides, { part: 1 });
      this.state.part1_viewed = true; this.persist();
      const inputs = normalizeInputs(this.state.answers, config);
      const offerSecondary = (this.state.answers as any).A1 === 'both' && !this.state.add_secondary && inputs.secondary;
      body = renderSnapshot(this.result, config, this.state, { offerSecondary: offerSecondary ? inputs.secondary : null });
    } else if (screen.kind === 'contact') {
      body = `<div class="ric-panel">${contactHtml(this.state)}</div>
        <div class="ric-actions ric-actions--split">${back}<button type="button" class="ric-btn" data-action="next">See my report</button></div>`;
    } else {
      this.result = this.runFull();
      body = renderReport(this.result, config, this.state);
    }
    this.main.innerHTML = this.progressHtml(screen) + body + `<p class="ric-footer">Scenarios are illustrations under stated assumptions, not forecasts or guarantees. Reference prices are starting prices, not quotes. © Resilient Innovation.</p>`;
    if (screen.kind === 'results') { bindReport(this); this.sendComplete(); }
  }

  runFull(): Result {
    return runAssessment({ ...this.state.answers, secondary_answered: !!((this.state.answers as any).A1 === 'both' && this.state.add_secondary) }, config, this.state.overrides, { part: 2 });
  }

  // -------------------------------------------------------------------------
  visibleIds(screen: Screen): string[] {
    const ids: string[] = [];
    for (const q of screen.questions || []) {
      ids.push(q.id);
      if (q.followup && ['yes', 'some'].includes(String((this.state.answers as any)[q.id]))) ids.push(q.followup.id);
    }
    return ids;
  }

  validateScreen(screen: Screen): { blocking: boolean; issues: ValidationIssue[] } {
    const a = this.state.answers as any;
    const issues: ValidationIssue[] = [];
    if (screen.kind === 'questions') {
      for (const id of this.visibleIds(screen)) {
        const q = screen.questions!.find(x => x.id === id) || screen.questions!.find(x => x.followup?.id === id)?.followup;
        const v = a[id];
        if (q.type === 'number') {
          if (v === undefined || v === null || v === '') {
            if (q.allow_unknown === false) { if (q.default !== undefined) a[id] = q.default; continue; }
            issues.push({ id: 'required', fields: [id], message: 'Enter a number, or choose I don\'t know.', level: 'error' });
          }
        } else if (v === undefined || v === null || v === '') {
          issues.push({ id: 'required', fields: [id], message: 'Choose an answer to continue.', level: 'error' });
        }
      }
      issues.push(...validateAnswers(this.state.answers, config, this.visibleIds(screen)));
    } else if (screen.kind === 'inventory') {
      const inv = a.inventory || {};
      for (const w of screen.questions!) if (!inv[w.id]) issues.push({ id: 'required', fields: [`inv:${w.id}`], message: 'Choose an answer for this row.', level: 'error' });
    } else if (screen.kind === 'contact') {
      const e = this.state.contact.email;
      if (e && !emailOk(e)) issues.push({ id: 'email', fields: ['contact'], message: 'Enter a valid email address, or leave it blank to skip the emailed report.', level: 'error' });
    }
    return { blocking: hasBlockingErrors(issues), issues };
  }

  showIssues(issues: ValidationIssue[]) {
    this.main.querySelectorAll('[data-msgs]').forEach(el => { el.innerHTML = ''; });
    this.main.querySelectorAll('[aria-invalid="true"]').forEach(el => el.setAttribute('aria-invalid', 'false'));
    for (const i of issues) {
      const field = i.fields[i.fields.length - 1];
      const target = this.main.querySelector(`[data-msgs="${i.fields.find(f => this.main.querySelector(`[data-msgs="${f}"]`)) || field}"]`);
      if (!target) continue;
      const cls = i.level === 'error' ? 'ric-msg--error' : i.level === 'warning' ? 'ric-msg--warn' : 'ric-msg--prompt';
      const extra = i.level === 'prompt' ? (() => {
        const m = i.message.match(/([\d.]+)%/);
        return m ? ` <button type="button" data-pctfix="${i.fields[0]}" data-pctval="${m[1]}">Yes, use ${m[1]}%</button>` : '';
      })() : '';
      target.insertAdjacentHTML('beforeend', `<p class="ric-msg ${cls}" role="${i.level === 'error' ? 'alert' : 'status'}">${esc(i.message)}${extra}</p>`);
      for (const f of i.fields) this.main.querySelector(`[data-num="${f}"]`)?.setAttribute('aria-invalid', i.level === 'error' ? 'true' : 'false');
    }
  }

  next() {
    const screen = this.current();
    const { blocking, issues } = this.validateScreen(screen);
    const soft = issues.filter(i => i.level !== 'error');
    if (blocking) {
      this.showIssues(issues);
      const first = this.main.querySelector<HTMLElement>('[aria-invalid="true"], .ric-msg--error');
      (first?.closest('[data-q]')?.querySelector('input:not([disabled])') as HTMLElement | null)?.focus();
      this.announce(issues.filter(i => i.level === 'error').map(i => i.message).join(' '));
      return;
    }
    const sig = screen.key + ':' + soft.map(i => i.id + i.fields.join()).join('|');
    if (soft.length && !this.ackWarnings.has(sig)) {
      this.ackWarnings.add(sig);
      this.showIssues(soft);
      const btn = this.main.querySelector<HTMLButtonElement>('[data-action="next"]');
      if (btn) btn.textContent = 'Confirm and continue';
      this.announce(soft.map(i => i.message).join(' '));
      return;
    }
    if (screen.key === 'snapshot' || screen.key === 'snapshot2') this.state.add_secondary = this.state.add_secondary || false;
    const i = this.flow.findIndex(s => s.key === screen.key);
    this.flow = buildFlow(this.state);
    const j = this.flow.findIndex(s => s.key === screen.key);
    const nextScreen = this.flow[(j >= 0 ? j : i) + 1];
    if (nextScreen) this.go(nextScreen.key);
  }

  back() {
    const i = this.flow.findIndex(s => s.key === this.state.pos);
    if (i > 0) this.go(this.flow[i - 1].key);
  }

  restart() {
    if (!confirm('Start over? This clears your answers on this device.')) return;
    remove(STATE_KEY);
    this.state = freshState();
    this.ackWarnings.clear();
    this.go('intro');
  }

  // -------------------------------------------------------------------------
  onClick(e: Event) {
    const t = e.target as HTMLElement;
    const act = t.closest<HTMLElement>('[data-action]')?.dataset.action;
    if (act === 'next') return this.next();
    if (act === 'back') return this.back();
    if (act === 'restart') return this.restart();
    if (act === 'add-secondary') { this.state.add_secondary = true; this.persist(); this.flow = buildFlow(this.state); const i = this.flow.findIndex(s => s.key === 'snapshot'); return this.go(this.flow[i + 1].key); }
    if (act === 'send-snapshot') return this.sendSnapshot();
    const unk = t.closest<HTMLElement>('[data-unknown]');
    if (unk) {
      const id = unk.dataset.unknown!;
      const a = this.state.answers as any;
      const on = a[id] !== 'unknown';
      a[id] = on ? 'unknown' : undefined;
      if (!on) delete a[id];
      this.persist();
      const input = this.main.querySelector<HTMLInputElement>(`[data-num="${id}"]`);
      unk.setAttribute('aria-pressed', String(on));
      if (input) { input.disabled = on; if (on) input.value = ''; else input.focus(); }
      return;
    }
    const mode = t.closest<HTMLElement>('[data-ec7mode]');
    if (mode) { (this.state.answers as any).EC7_mode = mode.dataset.ec7mode; this.persist(); return this.render(this.current()); }
    const fix = t.closest<HTMLElement>('[data-pctfix]');
    if (fix) {
      const id = fix.dataset.pctfix!; const val = Number(fix.dataset.pctval);
      (this.state.answers as any)[id] = val; this.persist();
      const input = this.main.querySelector<HTMLInputElement>(`[data-num="${id}"]`);
      if (input) input.value = withSeparators(val);
      fix.closest('.ric-msg')?.remove();
      this.announce(`Changed to ${val}%.`);
    }
  }

  onChange(e: Event) {
    const t = e.target as HTMLInputElement;
    const a = this.state.answers as any;
    if (t.dataset.inv) {
      a.inventory = { ...(a.inventory || {}), [t.dataset.inv]: t.value };
      if (t.value !== 'manual' && t.value !== 'automated') a.tracked = (a.tracked || []).filter((x: string) => x !== t.dataset.inv);
      this.persist();
      const screen = this.current();
      const wrap = this.main.querySelector('[data-track-wrap]');
      if (wrap) wrap.innerHTML = trackHtml(screen.questions!, this.state);
      return;
    }
    if (t.dataset.track) {
      const set = new Set<string>(a.tracked || []);
      if (t.checked) set.add(t.dataset.track); else set.delete(t.dataset.track);
      a.tracked = [...set]; this.persist(); return;
    }
    if (t.dataset.contact) {
      const k = t.dataset.contact as keyof AppState['contact'];
      (this.state.contact as any)[k] = t.type === 'checkbox' ? t.checked : t.value.trim();
      this.persist(); return;
    }
    if (t.dataset.honeypot !== undefined) { this.state.honeypot = t.value; return; }
    if (t.type === 'radio' && t.name) {
      const v = t.dataset.score ? (t.value === 'unsure' ? 'unsure' : Number(t.value)) : t.value;
      a[t.name] = v;
      if (t.name === 'A1' && v !== 'both') { delete a.A1_primary; this.state.add_secondary = false; }
      this.persist();
      // Follow-up questions (EC10 cycle) appear inline.
      const q = (this.current().questions || []).find(x => x.id === t.name);
      if (q?.followup) this.render(this.current());
    }
  }

  onInput(e: Event) {
    const t = e.target as HTMLInputElement;
    if (t.dataset.num) {
      const n = parseNumber(t.value);
      const a = this.state.answers as any;
      if (n === null) delete a[t.dataset.num]; else a[t.dataset.num] = n;
      this.persist();
    } else if (t.dataset.contact && t.type !== 'checkbox') {
      (this.state.contact as any)[t.dataset.contact] = t.value.trim(); this.persist();
    } else if (t.dataset.honeypot !== undefined) this.state.honeypot = t.value;
  }

  onBlur(e: Event) {
    const t = e.target as HTMLInputElement;
    if (t.dataset?.num) {
      const n = parseNumber(t.value);
      if (n !== null) t.value = withSeparators(n);
    }
  }

  // -------------------------------------------------------------------------
  meta(_result: Result) {
    const c = this.state.contact;
    return {
      submission_id: this.state.submission_id, started_at: this.state.started_at, submitted_at: new Date().toISOString(),
      time_on_form_sec: (Date.now() - Date.parse(this.state.started_at)) / 1000, honeypot: this.state.honeypot,
      source: this.state.source,
      contact: { first_name: c.first_name, email: emailOk(c.email) ? c.email.trim() : '', business_name: c.business_name, consent_marketing: !!c.consent_marketing, consent_text_version: Q.contact.consent_text_version },
      answers: { ...this.state.answers, secondary_answered: !!(this.state.add_secondary && (this.state.answers as any).A1 === 'both') },
    };
  }

  flush() { if (isLive(runtime.webhook_url)) flushQueue(this.submitOptions); }

  sendSnapshot() {
    const box = this.main.querySelector('[data-snapshot-form]');
    const msgs = this.main.querySelector('[data-msgs="contact"]');
    if (!emailOk(this.state.contact.email)) {
      if (msgs) msgs.innerHTML = `<p class="ric-msg ric-msg--error" role="alert">Enter a valid email address to receive the snapshot.</p>`;
      this.main.querySelector<HTMLInputElement>('[data-contact="email"]')?.focus();
      return;
    }
    if (this.state.sent.complete) return;
    const r = this.result || runAssessment(this.state.answers, config, this.state.overrides, { part: 1 });
    const payload = buildPartialPayload(r, this.meta(r));
    this.state.sent.partial = true; this.persist();
    if (isLive(runtime.webhook_url)) submit(payload, this.submitOptions);
    if (box) box.innerHTML = `<p class="ric-msg ric-msg--prompt" role="status">Thanks. Your snapshot summary is on its way to ${esc(this.state.contact.email)}.</p>`;
    this.announce('Snapshot request sent.');
  }

  sendComplete(force = false) {
    const r = this.result!;
    const email = emailOk(this.state.contact.email) ? this.state.contact.email.trim() : '';
    if (this.state.sent.complete && !force && this.state.sent.complete_email === email) return;
    const payload = buildPayload(r, this.meta(r));
    this.state.sent.complete = true; this.state.sent.complete_email = email; this.persist();
    if (isLive(runtime.webhook_url)) submit(payload, this.submitOptions);
  }

  maybeBeacon() {
    const s = this.state;
    if (!s.part1_viewed || s.sent.partial || s.sent.complete || !emailOk(s.contact.email) || !isLive(runtime.webhook_url)) return;
    const r = runAssessment(s.answers, config, s.overrides, { part: 1 });
    if (beacon(runtime.webhook_url, buildPartialPayload(r, this.meta(r)))) { s.sent.partial = true; this.persist(); }
  }

  setupResize() {
    if (window.parent === window) return;
    const post = () => { try { window.parent.postMessage({ type: 'ric:resize', height: document.documentElement.scrollHeight }, '*'); } catch { /* ignore */ } };
    try { new ResizeObserver(post).observe(document.body); } catch { setInterval(post, 1000); }
    post();
  }
}
