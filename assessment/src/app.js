import {
  PILLARS, PILLAR_BY_KEY, QUESTIONS, QUAL, NOT_SURE, ONE_SYSTEM, NOT_SURE_LABEL, ONE_SYSTEM_LABEL,
  NOTE_MAX, NOTE_LABEL, CONSENT_LABEL, INTRO, PRIORITY_COPY, VISIBILITY_NOTE, DISCLAIMER, strongestLine,
} from './content.js';
import { evaluate, buildPayload, scoreAssessment } from './scoring.js';
import { resultsUrl, decodeResults, RESULTS_PARAM } from './results-link.js';
import { radarSvg, gaugeSvg, BAND_COLORS } from './charts.js';
import { CONFIG, isLiveUrl, bookingUrl } from './config.js';
import { track } from './track.js';
import { sendSubmission } from './webhook.js';

// ---- State ------------------------------------------------------------------
// step: 0 intro · 1–4 pillars · 5 about you · 6 results
const state = {
  step: 0,
  answers: {},
  contact: { first_name: '', last_name: '', email: '', organization: '', role: '' },
  qual: { org_type: '', team_size: '', scope: '', platforms: [], timeline: '', budget: '', note: '' },
  consent: false,
  submitted: false,
  evaluation: null,
  date: new Date(),
  resultsUrl: '',
};

const STEP_LABELS = [...PILLARS.map((p) => p.name), 'About you'];
// Mount point: <main data-ri-assessment> in index.html, or the pasted snippet's <div>.
const app = document.querySelector('[data-ri-assessment]');
const h = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// ---- Logo fallback (until assets/ri-logo.png is supplied) -------------------
function wireLogos(root = document) {
  root.querySelectorAll('img[data-logo]').forEach((img) => {
    const fail = () => {
      const span = document.createElement('span');
      span.className = 'logo-fallback';
      span.textContent = 'RI';
      img.replaceWith(span);
    };
    if (img.complete && img.naturalWidth === 0) fail();
    else img.addEventListener('error', fail, { once: true });
  });
}

// ---- Rendering ----------------------------------------------------------------
function render({ initial = false } = {}) {
  if (state.step === 0) app.innerHTML = introView();
  else if (state.step <= 4) app.innerHTML = progressView() + pillarView(PILLARS[state.step - 1]);
  else if (state.step === 5) app.innerHTML = progressView() + aboutView();
  else app.innerHTML = resultsView();
  wireLogos(app);
  bind();
  if (initial) return;
  const heading = app.querySelector('h1, h2');
  if (heading) { heading.setAttribute('tabindex', '-1'); heading.focus({ preventScroll: true }); }
  // Bring the top of the assessment into view if the visitor has scrolled past it.
  const top = app.getBoundingClientRect().top + window.scrollY - CONFIG.SCROLL_OFFSET;
  if (window.scrollY > top) window.scrollTo({ top: Math.max(0, top) });
  postToParent({ type: 'ri-assessment:scrollTop' });
}

function introView() {
  return `
  <section class="intro">
    <p class="eyebrow">Resilient Innovation</p>
    <h1>${h(INTRO.title)}</h1>
    <p class="lede">${h(INTRO.subhead)}</p>
    <ul class="intro__pillars">
      ${PILLARS.map((p) => `<li><span class="intro__pillar-name">${h(p.name)}</span><span class="smallcaps">${h(p.rubric)}</span></li>`).join('')}
    </ul>
    <button type="button" class="btn btn--primary" data-action="start">${h(INTRO.cta)}</button>
  </section>`;
}

function progressView() {
  const cur = state.step - 1;
  return `
  <nav class="progress" aria-label="Assessment progress">
    <p class="progress__count">Step ${cur + 1} of ${STEP_LABELS.length}<span class="progress__current"> · ${h(STEP_LABELS[cur])}</span></p>
    <ol class="progress__list">
      ${STEP_LABELS.map((l, i) => `<li class="progress__item ${i < cur ? 'is-done' : ''} ${i === cur ? 'is-current' : ''}" ${i === cur ? 'aria-current="step"' : ''}>
        <span class="progress__bar" aria-hidden="true"></span><span class="progress__label">${h(l)}${i < cur ? '<span class="visually-hidden"> (completed)</span>' : ''}</span></li>`).join('')}
    </ol>
  </nav>`;
}

function radioOption(name, value, label, checked, extraClass = '') {
  const id = `${name}-${String(value).replace(/[^a-z0-9]/gi, '_')}`;
  return `<label class="option ${extraClass}" for="${id}">
    <input type="radio" id="${id}" name="${name}" value="${h(value)}" ${checked ? 'checked' : ''}>
    <span>${h(label)}</span></label>`;
}

function pillarView(pillar) {
  const qs = QUESTIONS.filter((q) => q.pillar === pillar.key);
  const offset = QUESTIONS.indexOf(qs[0]);
  return `
  <section class="step">
    <p class="eyebrow">${h(pillar.rubric)}</p>
    <h2>${h(pillar.name)}</h2>
    <div class="error-summary" role="alert" hidden></div>
    <form novalidate data-form="pillar">
      ${qs.map((q, i) => {
        const v = state.answers[q.id];
        return `
        <fieldset class="question" data-qid="${q.id}">
          <legend><span class="question__num">Question ${offset + i + 1} of ${QUESTIONS.length}</span>${h(q.text)}</legend>
          <div class="options">
            ${q.options.map((o, idx) => radioOption(q.id, idx, o, v === idx)).join('')}
            ${q.allowOneSystem ? radioOption(q.id, ONE_SYSTEM, ONE_SYSTEM_LABEL, v === ONE_SYSTEM, 'option--alt') : ''}
            ${radioOption(q.id, NOT_SURE, NOT_SURE_LABEL, v === NOT_SURE, 'option--alt')}
          </div>
          <p class="field-error" id="${q.id}-error" hidden>Please choose an answer.</p>
        </fieldset>`;
      }).join('')}
      ${navButtons(state.step === 4 ? 'Continue to About you' : 'Next')}
    </form>
  </section>`;
}

function navButtons(nextLabel, submit = false) {
  return `<div class="nav-buttons">
    <button type="button" class="btn btn--ghost" data-action="back">Back</button>
    <button type="submit" class="btn btn--primary" ${submit ? 'data-submit' : ''}>${h(nextLabel)}</button>
  </div>`;
}

function textField(key, label, type = 'text', autocomplete = '') {
  return `<div class="field">
    <label for="f-${key}">${h(label)} <span class="req" aria-hidden="true">*</span></label>
    <input id="f-${key}" name="${key}" type="${type}" value="${h(state.contact[key])}" required aria-required="true"
      ${autocomplete ? `autocomplete="${autocomplete}"` : ''} aria-describedby="f-${key}-error" maxlength="200">
    <p class="field-error" id="f-${key}-error" hidden></p>
  </div>`;
}

function qualGroup(key) {
  const q = QUAL[key];
  const type = q.multi ? 'checkbox' : 'radio';
  const cur = state.qual[key];
  return `<fieldset class="question question--compact" data-qual="${key}">
    <legend>${h(q.label)} <span class="req" aria-hidden="true">*</span>${q.hint ? `<span class="hint">${h(q.hint)}</span>` : ''}</legend>
    <div class="options options--grid">
      ${q.options.map((o, i) => {
        const id = `q-${key}-${i}`;
        const checked = q.multi ? cur.includes(o) : cur === o;
        return `<label class="option" for="${id}"><input type="${type}" id="${id}" name="${key}" value="${h(o)}" ${checked ? 'checked' : ''}><span>${h(o)}</span></label>`;
      }).join('')}
    </div>
    <p class="field-error" hidden>${q.multi ? 'Please choose at least one.' : 'Please choose an answer.'}</p>
  </fieldset>`;
}

function aboutView() {
  return `
  <section class="step">
    <p class="eyebrow">Almost done</p>
    <h2>About you</h2>
    <p class="muted">Fields marked <span aria-hidden="true">*</span><span class="visually-hidden">with an asterisk</span> are required.</p>
    <div class="error-summary" role="alert" hidden></div>
    <form novalidate data-form="about">
      <fieldset class="question">
        <legend>Your details</legend>
        <div class="field-grid">
          ${textField('first_name', 'First name', 'text', 'given-name')}
          ${textField('last_name', 'Last name', 'text', 'family-name')}
          ${textField('email', 'Email', 'email', 'email')}
          ${textField('organization', 'Organization', 'text', 'organization')}
          ${textField('role', 'Role', 'text', 'organization-title')}
        </div>
      </fieldset>
      ${['org_type', 'team_size', 'scope', 'platforms', 'timeline', 'budget'].map(qualGroup).join('')}
      <div class="field">
        <label for="f-note">${h(NOTE_LABEL)} <span class="muted">(optional)</span></label>
        <textarea id="f-note" name="note" rows="4" maxlength="${NOTE_MAX}" aria-describedby="f-note-count">${h(state.qual.note)}</textarea>
        <p class="hint" id="f-note-count" aria-live="polite">${state.qual.note.length} / ${NOTE_MAX} characters</p>
      </div>
      <div class="consent">
        <input type="checkbox" id="f-consent" name="consent" ${state.consent ? 'checked' : ''}>
        <label for="f-consent">${h(CONSENT_LABEL)}</label>
      </div>
      ${navButtons('See my results', true)}
    </form>
  </section>`;
}

const pct = (n) => `${Math.max(0, Math.min(100, n))}%`;

function nextStepHtml(key) {
  const ns = PRIORITY_COPY[key].nextStep;
  const links = ns.links.map((l) => {
    const url = l.urlKey ? CONFIG.CASE_STUDY_URLS[l.urlKey] : '';
    return isLiveUrl(url) ? `<a href="${h(url)}" target="_blank" rel="noopener">${h(l.text)}</a>` : h(l.text);
  });
  return h(ns.prefix) + links.join(' · ');
}

function resultsView() {
  const e = state.evaluation;
  const pri = PILLAR_BY_KEY[e.priority];
  const strong = PILLAR_BY_KEY[e.strongest];
  const copy = PRIORITY_COPY[e.priority];
  const book = bookingUrl();
  return `
  <section class="results">
    <p class="eyebrow">Your results</p>
    <h1>${h(state.contact.organization)}</h1>

    <div class="results__hero">
      <div class="score-card">
        <h2 class="score-card__title">Overall score</h2>
        <div class="gauge">${gaugeSvg(e.overall, e.maturity)}</div>
        <p class="maturity-label"><span class="visually-hidden">Maturity level: </span>${h(e.maturity)}</p>
      </div>

      <div class="holistic">
        <h2 class="visually-hidden">Scores by pillar</h2>
        <div class="radar">${radarSvg(e.pillars)}</div>
        <ul class="bars">
          ${PILLARS.map((p) => {
            const s = e.pillars[p.key], m = e.pillarMaturity[p.key];
            return `<li class="bar">
              <div class="bar__head">
                <span class="bar__name">${h(p.name)}${p.key === e.priority ? ' <span class="tag">Priority</span>' : ''}</span>
                <span class="bar__score">${s}<span class="visually-hidden"> out of 100</span></span>
              </div>
              <div class="bar__track" aria-hidden="true"><div class="bar__fill" style="width:${pct(s)};background:${BAND_COLORS[m]}"></div></div>
              <p class="bar__band">${h(m)}</p>
            </li>`;
          }).join('')}
        </ul>
      </div>
    </div>

    <div class="panel panel--soft">
      <h2 class="panel__eyebrow">Strongest area</h2>
      <p class="panel__title">${h(strong.name)}</p>
      <p>${h(strongestLine(strong.name))}</p>
    </div>

    <div class="panel priority">
      <h2 class="panel__eyebrow">Priority area</h2>
      <p class="panel__title">${h(pri.name)}</p>
      <p class="panel__meta">${e.pillars[e.priority]} / 100 · ${h(e.pillarMaturity[e.priority])}</p>
      <h3>What this means</h3>
      <p>${h(copy.meaning)}</p>
      <div class="this-week">
        <h3>Do this week</h3>
        <p>${h(copy.thisWeek)}</p>
      </div>
      <h3>Suggested next step</h3>
      <p>${nextStepHtml(e.priority)}</p>
    </div>

    ${e.visibilityFlag ? `<div class="panel panel--note" role="note"><p>${h(VISIBILITY_NOTE)}</p></div>` : ''}

    <div class="actions">
      <button type="button" class="btn btn--primary" data-action="pdf">Download my report (PDF)</button>
      ${isLiveUrl(book)
        ? `<a class="btn btn--secondary" href="${h(book)}" target="_blank" rel="noopener" data-action="book">Book a call</a>`
        : `<a class="btn btn--secondary" href="#" aria-disabled="true" title="TODO: set BOOKING_URL in src/config.js">Book a call</a>`}
    </div>
    <p class="pdf-status muted" role="status" aria-live="polite"></p>

    <p class="disclaimer">${h(DISCLAIMER)}</p>
  </section>`;
}

// ---- Behaviour ----------------------------------------------------------------
function bind() {
  app.querySelector('[data-action="start"]')?.addEventListener('click', () => {
    track('assessment_start');
    go(1);
  });
  app.querySelector('[data-action="back"]')?.addEventListener('click', () => go(state.step - 1));

  const form = app.querySelector('form');
  if (form?.dataset.form === 'pillar') bindPillar(form);
  if (form?.dataset.form === 'about') bindAbout(form);

  app.querySelector('[data-action="pdf"]')?.addEventListener('click', downloadPdf);
}

function go(step) {
  state.step = Math.max(0, Math.min(6, step));
  render();
}

function parseAnswer(v) {
  return v === NOT_SURE || v === ONE_SYSTEM ? v : Number(v);
}

function showSummary(form, messages) {
  const box = app.querySelector('.error-summary');
  if (!messages.length) { box.hidden = true; box.innerHTML = ''; return; }
  box.innerHTML = `<p><strong>${messages.length === 1 ? 'One thing needs' : `${messages.length} things need`} your attention:</strong></p>
    <ul>${messages.map((m) => `<li><a href="#${m.id}">${h(m.text)}</a></li>`).join('')}</ul>`;
  box.hidden = false;
  box.querySelectorAll('a').forEach((a) => a.addEventListener('click', (ev) => {
    ev.preventDefault();
    document.getElementById(a.getAttribute('href').slice(1))?.focus();
  }));
}

function bindPillar(form) {
  form.addEventListener('change', (ev) => {
    const t = ev.target;
    if (t.type !== 'radio') return;
    state.answers[t.name] = parseAnswer(t.value);
    const fs = t.closest('fieldset');
    fs.classList.remove('is-invalid');
    fs.querySelector('.field-error').hidden = true;
  });
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const pillar = PILLARS[state.step - 1];
    const missing = QUESTIONS.filter((q) => q.pillar === pillar.key && state.answers[q.id] === undefined);
    const msgs = [];
    form.querySelectorAll('fieldset[data-qid]').forEach((fs) => {
      const bad = missing.some((q) => q.id === fs.dataset.qid);
      fs.classList.toggle('is-invalid', bad);
      fs.querySelector('.field-error').hidden = !bad;
      const first = fs.querySelector('input');
      if (bad) msgs.push({ id: first.id, text: `Answer question ${QUESTIONS.findIndex((q) => q.id === fs.dataset.qid) + 1}` });
    });
    showSummary(form, msgs);
    if (msgs.length) { document.getElementById(msgs[0].id).focus(); return; }
    track('step_complete', { step: state.step, step_name: pillar.name });
    go(state.step + 1);
  });
}

function validateAbout(form) {
  const msgs = [];
  for (const [key, label] of [['first_name', 'First name'], ['last_name', 'Last name'], ['email', 'Email'], ['organization', 'Organization'], ['role', 'Role']]) {
    const input = form.querySelector(`#f-${key}`);
    const err = form.querySelector(`#f-${key}-error`);
    const val = state.contact[key].trim();
    let msg = '';
    if (!val) msg = `Enter your ${label.toLowerCase()}.`;
    else if (key === 'email' && !EMAIL_RE.test(val)) msg = 'Enter a valid email address, like name@example.com.';
    input.setAttribute('aria-invalid', msg ? 'true' : 'false');
    err.textContent = msg; err.hidden = !msg;
    if (msg) msgs.push({ id: input.id, text: msg });
  }
  for (const key of ['org_type', 'team_size', 'scope', 'platforms', 'timeline', 'budget']) {
    const fs = form.querySelector(`[data-qual="${key}"]`);
    const v = state.qual[key];
    const bad = Array.isArray(v) ? v.length === 0 : !v;
    fs.classList.toggle('is-invalid', bad);
    fs.querySelector('.field-error').hidden = !bad;
    if (bad) msgs.push({ id: fs.querySelector('input').id, text: `${QUAL[key].label}: ${QUAL[key].multi ? 'choose at least one' : 'choose an answer'}` });
  }
  return msgs;
}

function bindAbout(form) {
  form.addEventListener('input', (ev) => {
    const t = ev.target;
    if (t.name in state.contact) state.contact[t.name] = t.value;
    if (t.name === 'note') {
      state.qual.note = t.value.slice(0, NOTE_MAX);
      form.querySelector('#f-note-count').textContent = `${state.qual.note.length} / ${NOTE_MAX} characters`;
    }
  });
  form.addEventListener('change', (ev) => {
    const t = ev.target;
    if (t.name === 'consent') { state.consent = t.checked; return; }
    if (!(t.name in QUAL)) return;
    if (QUAL[t.name].multi) {
      state.qual[t.name] = [...form.querySelectorAll(`input[name="${t.name}"]:checked`)].map((i) => i.value);
    } else {
      state.qual[t.name] = t.value;
    }
    const fs = t.closest('fieldset');
    fs.classList.remove('is-invalid');
    fs.querySelector('.field-error').hidden = true;
  });
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    if (state.submitted) return;
    const msgs = validateAbout(form);
    showSummary(form, msgs);
    if (msgs.length) { document.getElementById(msgs[0].id).focus(); return; }
    const btn = form.querySelector('[data-submit]');
    btn.disabled = true;
    btn.textContent = 'Preparing your results…';
    submit();
  });
}

function submit() {
  state.submitted = true;
  for (const k of Object.keys(state.contact)) state.contact[k] = state.contact[k].trim();
  state.evaluation = evaluate(state.answers, state.qual);
  state.date = new Date();
  state.resultsUrl = resultsUrl(CONFIG.RESULTS_PAGE_URL || window.location.href, state);
  // Put the personal link in the address bar, so a refresh or bookmark keeps the results.
  try { window.history.replaceState(null, '', state.resultsUrl); } catch { /* other origin (custom RESULTS_PAGE_URL) */ }
  track('step_complete', { step: 5, step_name: 'About you' });
  track('assessment_submit', {
    overall: state.evaluation.overall, maturity: state.evaluation.maturity,
    priority: state.evaluation.priority, consent: state.consent,
  });
  // Results first; data goes out in the background and never blocks the screen.
  go(6);
  if (state.consent) {
    const payload = buildPayload({ ...state, evaluation: state.evaluation, submittedAt: state.date });
    sendSubmission(payload);
  }
}

async function downloadPdf(ev) {
  const btn = ev.currentTarget;
  const status = app.querySelector('.pdf-status');
  btn.disabled = true;
  status.textContent = 'Building your report…';
  try {
    const { downloadReport } = await import('./pdf.js');
    await downloadReport({ contact: state.contact, qual: state.qual, answers: state.answers, evaluation: state.evaluation, date: state.date });
    status.textContent = 'Your report has downloaded.';
    track('pdf_download', { overall: state.evaluation.overall });
  } catch (err) {
    console.error('[pdf] failed', err);
    status.textContent = 'Sorry, the report could not be created. Please try again.';
  } finally {
    btn.disabled = false;
  }
}

// ---- Iframe embedding: tell the parent page our height ------------------------
function postToParent(msg) {
  if (window.parent && window.parent !== window) window.parent.postMessage(msg, '*');
}
if (window.parent !== window && 'ResizeObserver' in window) {
  new ResizeObserver(() => postToParent({ type: 'ri-assessment:height', height: document.documentElement.scrollHeight }))
    .observe(document.body);
}

// ---- Opened from a personal results link (?ria=…): go straight to results ------
function loadFromLink() {
  const token = new URLSearchParams(window.location.search).get(RESULTS_PARAM);
  if (!token) return false;
  const data = decodeResults(token);
  if (!data) {
    console.warn('[results link] invalid or damaged link; showing the start screen');
    return false;
  }
  try {
    state.evaluation = scoreAssessment(data.answers);
  } catch (err) {
    console.warn('[results link] could not score the link', err);
    return false;
  }
  Object.assign(state.contact, data.contact);
  state.qual.scope = data.qual.scope;
  state.answers = data.answers;
  state.date = data.date;
  state.submitted = true;
  state.step = 6;
  track('results_link_open', { overall: state.evaluation.overall });
  return true;
}

wireLogos();
loadFromLink();
render({ initial: true });
