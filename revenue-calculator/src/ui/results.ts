// Results screens: Part One snapshot (10.1) and Part Two full report (10.2).
// Everything here reads the Result object; no figures are computed in the UI.
import type { Result, PackageResult, Scenario } from '../engine/index';
import type { Config } from '../engine/config';
import { assumption, packageDef } from '../engine/config';
import { esc, money100, pct, ratio, units } from './format';
import { rangeBar, coverageBar, stageStrip, STATE_COLORS } from './charts';
import { runtime, isLive } from './runtime';
import type { App, AppState } from './app';
import { contactFields } from './app';

/* eslint-disable @typescript-eslint/no-explicit-any */
const SC: Scenario[] = ['conservative', 'moderate', 'higher'];
const SC_LABEL: Record<string, string> = { none: 'None', conservative: 'Conservative', moderate: 'Moderate', higher: 'Higher' };
const CLASS_LABEL: Record<string, string> = { infrastructure: 'Infrastructure', performance: 'Performance', strategic: 'Strategy' };
const STATUS_LABEL: Record<string, string> = {
  modeled: 'Modeled', not_modeled: 'Not modeled yet', measure_first: 'Measure first', optimize: 'Optimize', strategic: 'Strategy decision', dropped: 'Not applicable',
};
export const STATE_ORDER = ['Missing', 'Unknown', 'Manual', 'Underperforming', 'Automated, unmeasured', 'Measured', 'Effective', 'Not applicable'];

export function displayRate(config: Config, id: string, v: number | null): string {
  if (v === null || v === undefined) return '—';
  const a = assumption(config, id);
  if (a.unit === 'pct') return pct(v, v < 0.01 ? 2 : 1);
  if (a.unit === 'relative_pct') return `${pct(v)} relative`;
  if (a.unit === 'points') return `+${v} points`;
  return String(v);
}

function scaleMax(r: Result): number {
  return Math.max(1, ...r.packages.filter(p => p.revenue).map(p => p.revenue!.higher));
}

function adjustedTag(r: Result, p: PackageResult): string {
  const adj = p.assumptions_used.some(id => (r.assumptions_used[id]?.adjusted || []).length);
  return adj ? ` <span class="ric-tag ric-tag--adjusted">Adjusted by you</span>` : '';
}

export function cardHtml(r: Result, config: Config, p: PackageResult, max: number, part: 1 | 2): string {
  const head = `<div class="ric-card__top"><h3 class="ric-card__name">${esc(p.name)}</h3>
    <span><span class="ric-tag ric-tag--muted">${CLASS_LABEL[p.class]}</span> <span class="ric-tag">${STATUS_LABEL[p.status]}</span></span></div>`;
  if (!p.revenue) {
    const actions = p.data_actions.length
      ? `<ul class="ric-list ric-small">${p.data_actions.map(d => `<li><strong>${esc(d.label)}:</strong> ${esc(d.action)}</li>`).join('')}</ul>` : '';
    return `<article class="ric-card" aria-label="${esc(p.name)}">${head}<p class="ric-p ric-small">${esc(p.reason)}</p>${actions}</article>`;
  }
  const rv = p.revenue, gp = p.gross_profit;
  const row = (label: string, v: any, _strong = false) => v ? `<tr><th scope="row">${label}</th>${['none', ...SC].map(s => `<td${s === 'moderate' ? ' class="ric-sc__mod"' : ''}>${money100(v[s])}</td>`).join('')}</tr>` : '';
  const isEvent = !!p.per_event;
  const unitLine = p.units && p.units_label ? `<p class="ric-small ric-muted">About ${units(p.units.moderate)} ${esc(p.units_label)} under the moderate scenario.</p>` : '';
  const capNote = p.capacity_bound ? `<p class="ric-note">Limited by open seats: ${SC.filter(s => p.capacity_bound_by[s]).map(s => SC_LABEL[s].toLowerCase()).join(', ')} scenario${SC.filter(s => p.capacity_bound_by[s]).length > 1 ? 's' : ''} capped.</p>` : '';
  const sources = p.source_labels.map(s => `${esc(assumption(config, s.id).label)}: ${esc(s.label)}`).join(' · ');
  const attributed = p.id === 'P1' ? `<p class="ric-note">${esc(r.notes.attributed)}</p>` : '';
  const gap = p.basis === 'gap' || p.reason_code === 'modeled_manual' ? `<p class="ric-small ric-muted">${esc(p.reason)}</p>` : '';
  return `<article class="ric-card" aria-label="${esc(p.name)}">${head}
    <p class="ric-small ric-muted">${esc(p.period_label)}${adjustedTag(r, p)}</p>
    ${rangeBar(rv.conservative, rv.moderate, rv.higher, max, p.name)}
    <div class="ric-sc-wrap"><table class="ric-sc"><caption class="ric-sr">${esc(p.name)} scenarios</caption>
      <thead><tr><th scope="col">Revenue</th>${['none', ...SC].map(s => `<th scope="col">${SC_LABEL[s]}</th>`).join('')}</tr></thead>
      <tbody>${row(esc(p.period_label), rv, true)}${row('Monthly', p.monthly)}${isEvent ? row('Per event', p.per_event) : ''}${gp && gp.moderate !== null ? row('Gross profit', gp) : ''}</tbody></table></div>
    ${gp && gp.moderate === null ? '<p class="ric-small ric-muted">Gross profit not shown: margin unknown.</p>' : ''}
    ${unitLine}${capNote}${gap}${attributed}
    <p class="ric-sources">${sources}</p>
    ${part === 2 && p.unmet_gates.length ? `<p class="ric-small">Needs first: ${p.unmet_gates.map(g => esc(r.workflows.find(w => w.id === g)?.plain_name ?? g)).join(', ')}.</p>` : ''}
  </article>`;
}

function headlineHtml(r: Result, part: 1 | 2): string {
  const h = r.headline;
  if (h.type === 'package') {
    const prev = part === 2 && h.preventing.length ? `<p class="ric-p" style="margin:14px 0 4px;font-weight:600">What's preventing it</p><ul class="ric-headline__list">${h.preventing.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '';
    const contrib = part === 2 && h.incremental_contribution !== null ? `<p class="ric-headline__mid">Incremental contribution after tool costs (moderate): ${money100(h.incremental_contribution)} a year.</p>` : '';
    return `<section class="ric-headline" aria-labelledby="ric-hl">
      <p class="ric-eyebrow" id="ric-hl">Your largest modeled opportunity · ${esc(h.text)}</p>
      <p class="ric-headline__range">${money100(h.range_low)}–${money100(h.range_high)}</p>
      <p class="ric-headline__mid">Moderate scenario: ${money100(h.moderate)} · ${esc(r.packages.find(p => p.id === h.id)!.period_label)}</p>
      ${contrib}${prev}
      ${h.performance_note ? `<p class="ric-headline__mid" style="margin-top:10px">${esc(h.performance_note)}</p>` : ''}
    </section>`;
  }
  return `<section class="ric-headline" aria-labelledby="ric-hl">
    <p class="ric-eyebrow" id="ric-hl">Your biggest opportunity</p>
    <p class="ric-unpriced">${esc(h.text)}</p>
    ${h.preventing.length ? `<ul class="ric-headline__list">${h.preventing.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
  </section>`;
}

function privacyLink(): string {
  return isLive(runtime.privacy_url) ? `<a href="${esc(runtime.privacy_url)}" target="_blank" rel="noopener">Privacy policy</a>` : `<span>Privacy policy (link to be added)</span>`;
}

export function renderSnapshot(r: Result, config: Config, state: AppState, o: { offerSecondary: string | null }): string {
  const max = scaleMax(r);
  const cards = r.packages.map(p => cardHtml(r, config, p, max, 1)).join('');
  const sent = state.sent.partial || state.sent.complete;
  const otherLabel = o.offerSecondary === 'events' ? 'events' : 'e-commerce';
  return `<p class="ric-eyebrow">Part One complete</p>
    <h1 class="ric-h1" tabindex="-1" data-focus>Preliminary Opportunity Snapshot</h1>
    <p class="ric-banner">Preliminary: assumes the related workflows are not already automated. Part Two confirms.</p>
    <div class="ric-results">
      ${headlineHtml(r, 1)}
      <section aria-labelledby="ric-cards-h"><h2 class="ric-h2" id="ric-cards-h">Opportunity cards</h2>
        <p class="ric-overlap">${esc(r.notes.overlap)}</p><div style="margin-top:14px">${cards}</div></section>
      <div class="ric-actions">
        <button type="button" class="ric-btn" data-action="next">See what's stopping you</button>
        ${o.offerSecondary ? `<button type="button" class="ric-btn ric-btn--ghost" data-action="add-secondary">Add your ${otherLabel} numbers (optional)</button>` : ''}
      </div>
      <details class="ric-adjust"${sent ? '' : ''}><summary>Email me this snapshot</summary><div class="ric-adjust__body" data-snapshot-form>
        ${sent ? `<p class="ric-msg ric-msg--prompt">Sent to ${esc(state.contact.email)}.</p>` : `${contactFields(state.contact, 'ric-s', privacyLink())}
        <button type="button" class="ric-btn" data-action="send-snapshot">Email me this snapshot</button>`}
      </div></details>
    </div>`;
}

// ---------------------------------------------------------------------------
function findingsHtml(r: Result): string {
  if (!r.findings.length) return '<p class="ric-muted">No foundational gaps found.</p>';
  return r.findings.map(f => `<div class="ric-finding"><p class="ric-finding__title">${esc(f.title)}</p><p class="ric-p" style="margin:4px 0 0">${esc(f.text)}</p>${f.id === 'F5' ? '' : ''}</div>`).join('');
}

export function buildListHtml(r: Result, config: Config, all: boolean): string {
  const B = config.findings.buildlist;
  const items = all ? r.build_list : r.build_list.slice(0, B.ui_top_n);
  const pkgNames = (ids: string[]) => ids.map(id => r.packages.find(p => p.id === id)?.name ?? (id === 'measurement' ? 'Measurement' : id)).join(', ');
  return `<ol class="ric-build">${items.map(b => `<li class="ric-build__item">
      <span class="ric-build__rank" aria-hidden="true">${b.rank}</span>
      <div><p class="ric-build__name"><span class="ric-sr">${b.rank}. </span>${esc(b.plain_name)}</p>
        <p class="ric-p ric-small" style="margin:2px 0">${esc(b.action)}</p>
        <p class="ric-build__meta"><span class="ric-timing ric-timing--${b.timing}">${esc(B.timing_labels[b.timing])}</span>${esc(b.reason)}${b.packages.length ? ` · Supports: ${esc(pkgNames(b.packages))}` : ''} · Effort: ${esc(b.effort)} · Now: ${esc(b.state)}${b.depends_on.length ? ` · Depends on: ${esc(b.depends_on.map(id => r.workflows.find(w => w.id === id)?.plain_name ?? id).join(', '))}` : ''}</p></div>
    </li>`).join('')}</ol>
    ${r.build_list.length > B.ui_top_n ? `<button type="button" class="ric-btn ric-btn--ghost" data-toggle-build aria-expanded="${all}">${all ? 'Show top ' + B.ui_top_n : `Show all ${r.build_list.length}`}</button>` : ''}`;
}

export function stageGroups(r: Result, config: Config) {
  return config.library.stages.map((s: any) => ({ key: s.key, label: s.label, workflows: r.workflows.filter(w => w.stage === s.key) }));
}

function snapshotHtml(r: Result, config: Config): string {
  const groups = stageGroups(r, config);
  const strip = stageStrip(groups.filter((g: any) => g.key !== 'enablement').map((g: any) => ({ label: g.label, counts: Object.fromEntries(STATE_ORDER.map(s => [s, g.workflows.filter((w: any) => w.derived_state === s).length])) })), STATE_ORDER);
  const list = groups.map((g: any) => g.workflows.length ? `<div class="ric-stage"><p class="ric-stage__name">${esc(g.label)}</p><div class="ric-badges">
      ${g.workflows.map((w: any) => { const c = STATE_COLORS[w.derived_state]; return `<span class="ric-badge" style="background:${c.fill};color:${c.text};border-color:${c.border}">${esc(w.plain_name)}: <strong>${esc(w.derived_state)}</strong></span>`; }).join('')}
    </div></div>` : '').join('');
  const cv = r.coverage;
  const row = (label: string, today: [number, number], proj: [number, number] | null, extra = '') => `<div class="ric-covrow">
    <div class="ric-covrow__label"><span><strong>${label}</strong></span><span>Today ${ratio(today)}${proj ? ` · Projected ${ratio(proj)}` : ''}${extra}</span></div>
    ${coverageBar(label, today, proj)}</div>`;
  return `${strip}
    <p class="ric-small ric-muted" style="margin:6px 0 14px">${STATE_ORDER.map(s => { const c = STATE_COLORS[s]; return `<span class="ric-badge" style="background:${c.fill};color:${c.text};border-color:${c.border};display:inline-block;margin:2px">${esc(s)}</span>`; }).join(' ')}</p>
    <h3 class="ric-h3">Coverage</h3>
    ${row('Existence coverage', cv.existence, cv.projected_existence)}
    ${row('Automation coverage', cv.automation, cv.projected_automation)}
    ${row('Measurement coverage', cv.measurement, cv.projected_measurement)}
    ${row('Effectiveness', cv.effectiveness, null, ` · ${cv.effectiveness[1]} evaluated`)}
    <p class="ric-small ric-muted">Not sure answers: ${cv.unknown_count}. Projected means "if the build list is completed"; it is never a measured value. Solid bars show today, dashed bars show projected.</p>
    <h3 class="ric-h3" style="margin-top:16px">By stage</h3>${list}`;
}

function serviceCta(key: string, label: string): string {
  const url = (runtime.service_urls as any)[key];
  return isLive(url) ? `<a class="ric-btn" href="${esc(url)}" target="_blank" rel="noopener">${esc(label)}</a>` : `<span class="ric-btn ric-btn--ghost" aria-disabled="true">${esc(label)} (link coming soon)</span>`;
}

function recommendationHtml(r: Result, config: Config, T: number): string {
  const rec = r.recommendation!;
  const svc = config.services.services[rec.solution];
  const Tkey = (T === 18 ? 'T18' : 'T12') as 'T12' | 'T18';
  const alt = T === 12 ? 18 : 12;
  const capPkg = r.packages.find(p => p.id === rec.capacity_package_by_T[`T${T}`]);
  const capRows = capPkg && capPkg.capacity ? `<table class="ric-table"><caption class="ric-sr">Modeled investment capacity</caption><thead><tr><th scope="col">Scenario</th><th scope="col" class="ric-num-cell">Capacity over ${T} months</th></tr></thead>
    <tbody>${SC.map(s => `<tr><td>${SC_LABEL[s]}</td><td class="ric-num-cell">${money100(capPkg.capacity![Tkey][s])}</td></tr>`).join('')}</tbody></table>` : '<p class="ric-muted">Capacity can\'t be calculated: margin is unknown, or no infrastructure opportunity could be modeled.</p>';
  const headName = r.headline.type === 'package' ? r.packages.find(p => p.id === r.headline.id)?.name : null;
  const both = capPkg && headName && capPkg.name !== headName ? `<p class="ric-small">Capacity is calculated from ${esc(capPkg.name)}, which differs from your headline opportunity (${esc(headName)}).</p>` : (capPkg ? `<p class="ric-small">Calculated from ${esc(capPkg.name)}. Capacity is never added up across opportunities.</p>` : '');
  const outlook = rec.outlook_by_T[`T${T}`];
  const nextService = rec.next_action === 'book_scoping' ? rec.solution : config.services.next_actions[rec.next_action].service;
  return `<div class="ric-rec">
    <div class="ric-rec__block"><p class="ric-eyebrow">Recommended infrastructure solution</p>
      <p class="ric-rec__big">${esc(rec.solution_name)}</p>
      ${rec.solution_note ? `<p class="ric-tag">${esc(rec.solution_note)}</p>` : ''}
      <p class="ric-small"><strong>${esc(rec.solution_price_label)}</strong>${svc.label ? ` · ${esc(svc.label)}` : ''}${rec.solution === 'custom' ? ' · Scoped through a Comprehensive Systems Diagnostic' : ''}</p>
      <ul class="ric-list ric-small">${rec.solution_reasons.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>
    <div class="ric-rec__block"><p class="ric-eyebrow">Financial investment outlook</p>
      <p class="ric-rec__big">${esc(config.services.outlook_text[outlook])}</p>
      <div class="ric-toggle" role="group" aria-label="Payback window"><button type="button" data-T="12" aria-pressed="${T === 12}">12 months</button><button type="button" data-T="18" aria-pressed="${T === 18}">18 months</button></div>
      ${capRows}${both}
      <p class="ric-note">${esc(r.notes.capacity_label)}</p>
      ${rec.non_revenue_value.length ? `<p class="ric-small" style="margin-top:8px"><strong>Value beyond revenue</strong></p><ul class="ric-list ric-small">${rec.non_revenue_value.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      <p class="ric-small ric-muted">The ${alt}-month view is one tap away above.</p></div>
    <div class="ric-rec__block"><p class="ric-eyebrow">Implementation readiness</p>
      <p class="ric-rec__big">${esc(rec.readiness_text)}</p></div>
    <div class="ric-rec__block ric-rec__block--next"><p class="ric-eyebrow">Recommended next action</p>
      <p class="ric-rec__big">${esc(rec.next_action_text)}</p>
      ${rec.next_action_copy ? `<p class="ric-small">${esc(rec.next_action_copy)}</p>` : ''}
      <div class="ric-actions" style="margin-top:12px">${serviceCta(nextService, config.services.services[nextService]?.name ?? 'Book')}</div></div>
  </div>`;
}

function assumptionsHtml(r: Result, config: Config): string {
  const rows = Object.entries(r.assumptions_used).map(([id, u]) => `<tr><td>${esc(u.label)}</td>
    <td class="ric-num-cell">${displayRate(config, id, u.conservative)}</td><td class="ric-num-cell">${displayRate(config, id, u.moderate)}</td><td class="ric-num-cell">${displayRate(config, id, u.higher)}</td>
    <td>${esc(u.source_label)}${u.adjusted.length ? ` <span class="ric-tag ric-tag--adjusted">Adjusted by you</span>` : ''}</td></tr>`).join('');
  const s = r.settings;
  const overrides = Object.entries(r.assumption_overrides);
  return `<div class="ric-sc-wrap"><table class="ric-table"><caption class="ric-sr">Rates used</caption><thead><tr><th scope="col">Rate</th><th scope="col" class="ric-num-cell">Conservative</th><th scope="col" class="ric-num-cell">Moderate</th><th scope="col" class="ric-num-cell">Higher</th><th scope="col">Source</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="ric-small" style="margin-top:10px">Timing: ${s.L}-month implementation, ${s.R}-month ramp, ${s.T}-month payback window. These are adjustable modeling assumptions, not RI delivery timelines.</p>
    <p class="ric-note">${esc(r.notes.attributed)}</p>
    ${overrides.length ? `<p class="ric-small"><strong>Adjusted by you:</strong> ${overrides.map(([k, v]) => `${esc(assumption(config, k.split('.')[0]).label)} (${esc(k.split('.')[1])}) = ${esc(displayRate(config, k.split('.')[0], v))}`).join('; ')}</p>` : ''}
    ${r.data_actions.length ? `<p class="ric-small" style="margin-top:8px"><strong>Numbers to collect</strong></p><ul class="ric-list ric-small">${r.data_actions.map(d => `<li><strong>${esc(d.label)}:</strong> ${esc(d.action)}</li>`).join('')}</ul>` : ''}`;
}

function adjustPanelHtml(r: Result, config: Config): string {
  const used = new Set(Object.keys(r.assumptions_used));
  const list = config.assumptions.assumptions.filter((a: any) => a.user_adjustable && used.has(a.id) && a.values && typeof a.values.moderate === 'number');
  const toDisplay = (a: any, v: number) => (a.unit === 'pct' || a.unit === 'relative_pct' ? +(v * 100).toFixed(4) : v);
  const unitLabel = (a: any) => (a.unit === 'pct' ? '%' : a.unit === 'relative_pct' ? '% relative' : a.unit === 'points' ? 'points' : '');
  const fields = list.map((a: any) => {
    const u = r.assumptions_used[a.id];
    return `<div class="ric-adj"><p class="ric-adj__label">${esc(a.label)} <span class="ric-muted ric-small">(${esc(unitLabel(a)) || 'count'}; ${esc(u.source_label)})</span></p>
      <div class="ric-adj__grid">${SC.map(s => {
        const id = `ric-adj-${a.id}-${s}`;
        const v = (u as any)[s] as number;
        return `<div><label for="${id}">${SC_LABEL[s]}</label><input id="${id}" type="number" inputmode="decimal" data-adj="${a.id}.${s}" data-unit="${a.unit}" value="${toDisplay(a, v)}" min="${toDisplay(a, a.min)}" max="${toDisplay(a, a.max)}" step="${toDisplay(a, a.step)}" class="${u.adjusted.includes(s) ? 'is-adjusted' : ''}"></div>`;
      }).join('')}</div></div>`;
  }).join('');
  const a12 = assumption(config, 'A12');
  const s = r.settings;
  return `<details class="ric-adjust" data-adjust><summary>Adjust assumptions</summary><div class="ric-adjust__body">
    <p class="ric-small ric-muted">Every change recalculates the report and is flagged "Adjusted by you" here and in the PDF.</p>
    ${fields}
    <div class="ric-adj"><p class="ric-adj__label">Timing</p><div class="ric-adj__grid">
      <div><label for="ric-adj-L">Implementation months (L)</label><input id="ric-adj-L" type="number" inputmode="numeric" data-setting="L" value="${s.L}" min="${a12.bounds.L.min}" max="${a12.bounds.L.max}" step="1"></div>
      <div><label for="ric-adj-R">Ramp months (R)</label><input id="ric-adj-R" type="number" inputmode="numeric" data-setting="R" value="${s.R}" min="${a12.bounds.R.min}" max="${a12.bounds.R.max}" step="1"></div>
      <div><label for="ric-adj-T">Payback window (T)</label><select id="ric-adj-T" class="ric-adj-input" data-setting="T"><option value="12" ${s.T === 12 ? 'selected' : ''}>12 months</option><option value="18" ${s.T === 18 ? 'selected' : ''}>18 months</option></select></div>
    </div></div>
    <div class="ric-q-msgs" data-msgs="adjust"></div>
    <button type="button" class="ric-btn ric-btn--ghost" data-reset-adj>Reset to defaults</button>
  </div></details>`;
}

export function renderReport(r: Result, config: Config, state: AppState, showAll = false): string {
  const max = scaleMax(r);
  const cards = r.packages.map(p => cardHtml(r, config, p, max, 2)).join('');
  const emailed = state.sent.complete_email;
  return `<p class="ric-eyebrow">Your report</p>
    <h1 class="ric-h1" tabindex="-1" data-focus>Revenue Infrastructure Snapshot</h1>
    <div class="ric-results" data-report>
      ${headlineHtml(r, 2)}
      <section aria-labelledby="ric-f-h"><h2 class="ric-h2" id="ric-f-h">Foundational findings</h2><p class="ric-small ric-muted ric-p">These carry no dollar value, but they decide what can work.</p>${findingsHtml(r)}</section>
      <div class="ric-cols">
        <section aria-labelledby="ric-cards-h"><h2 class="ric-h2" id="ric-cards-h">Opportunity cards</h2><p class="ric-overlap">${esc(r.notes.overlap)}</p><div style="margin-top:14px">${cards}</div></section>
        <section aria-labelledby="ric-b-h"><h2 class="ric-h2" id="ric-b-h">What to build, in order</h2><div class="ric-panel" data-build>${buildListHtml(r, config, showAll)}</div></section>
      </div>
      <section aria-labelledby="ric-i-h"><h2 class="ric-h2" id="ric-i-h">Infrastructure snapshot</h2><div class="ric-panel">${snapshotHtml(r, config)}</div></section>
      <section aria-labelledby="ric-r-h"><h2 class="ric-h2" id="ric-r-h">Recommendation</h2>${recommendationHtml(r, config, r.settings.T)}</section>
      <section aria-labelledby="ric-a-h"><h2 class="ric-h2" id="ric-a-h">Assumptions and limitations</h2><div class="ric-panel">${assumptionsHtml(r, config)}</div><div style="margin-top:14px">${adjustPanelHtml(r, config)}</div></section>
      <section aria-labelledby="ric-d-h"><h2 class="ric-h2" id="ric-d-h">Download and email</h2><div class="ric-panel">
        <div class="ric-actions" style="margin-top:0"><button type="button" class="ric-btn" data-pdf>Download PDF report</button><span class="ric-small ric-muted" data-pdf-status role="status"></span></div>
        <h3 class="ric-h3" style="margin-top:20px">Email me the summary</h3>
        ${emailed ? `<p class="ric-small">A summary is on its way to ${esc(emailed)}. You can change the address below.</p>` : '<p class="ric-small">The email includes a summary and next steps. The PDF is a direct download, not an attachment.</p>'}
        <div data-email-form>${contactFields(state.contact, 'ric-e', privacyLink())}<button type="button" class="ric-btn ric-btn--ghost" data-send-email>Send me the summary</button></div>
      </div></section>
    </div>`;
}

// ---------------------------------------------------------------------------
export function bindReport(app: App) {
  const root = app.main;
  if ((root as any)._ricReportBound) return;
  (root as any)._ricReportBound = true;
  let showAll = false;
  const rerender = (focusId?: string) => {
    const openAdjust = root.querySelector<HTMLDetailsElement>('[data-adjust]')?.open;
    app.result = app.runFull();
    root.querySelector('[data-report]')!.outerHTML = (() => {
      const html = renderReport(app.result!, defaultCfg(), app.state, showAll);
      const tmp = document.createElement('div'); tmp.innerHTML = html;
      return tmp.querySelector('[data-report]')!.outerHTML;
    })();
    if (openAdjust) { const d = root.querySelector<HTMLDetailsElement>('[data-adjust]'); if (d) d.open = true; }
    if (focusId) root.querySelector<HTMLElement>(`#${focusId}, [data-T="${focusId}"]`)?.focus();
    app.announce('Results updated.');
    app.persist();
  };
  root.addEventListener('click', async e => {
    if (app.state.pos !== 'results') return;
    const t = e.target as HTMLElement;
    const tg = t.closest<HTMLElement>('[data-toggle-build]');
    if (tg) { showAll = !showAll; root.querySelector('[data-build]')!.innerHTML = buildListHtml(app.result!, defaultCfg(), showAll); root.querySelector<HTMLElement>('[data-toggle-build]')?.focus(); return; }
    const T = t.closest<HTMLElement>('[data-T]');
    if (T) { app.state.overrides = { ...app.state.overrides, T: Number(T.dataset.T) }; return rerender(T.dataset.T); }
    if (t.closest('[data-reset-adj]')) { app.state.overrides = {}; return rerender(); }
    if (t.closest('[data-send-email]')) {
      const msgs = root.querySelector('[data-email-form] [data-msgs="contact"]');
      const email = app.state.contact.email;
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { if (msgs) msgs.innerHTML = '<p class="ric-msg ric-msg--error" role="alert">Enter a valid email address.</p>'; return; }
      app.sendComplete(true);
      if (msgs) msgs.innerHTML = `<p class="ric-msg ric-msg--prompt" role="status">Thanks. A summary is on its way to ${esc(email)}.</p>`;
      return;
    }
    if (t.closest('[data-pdf]')) {
      const status = root.querySelector('[data-pdf-status]')!;
      const btn = t.closest<HTMLButtonElement>('[data-pdf]')!;
      btn.disabled = true; status.textContent = 'Preparing your PDF…';
      try {
        const { downloadReport } = await import('../pdf/report');
        await downloadReport(app.result!, defaultCfg(), app.state.contact.business_name);
        status.textContent = 'PDF downloaded.';
      } catch (err) {
        console.error('[RIC] PDF failed', err);
        status.textContent = 'Sorry, the PDF could not be created on this device. Please try another browser.';
      } finally { btn.disabled = false; }
    }
  });
  root.addEventListener('change', e => {
    if (app.state.pos !== 'results') return;
    const t = e.target as HTMLInputElement;
    if (t.dataset.adj) {
      const [id] = t.dataset.adj.split('.');
      const a = assumption(defaultCfg(), id);
      let v = Number(t.value);
      const msgs = root.querySelector('[data-msgs="adjust"]');
      if (!Number.isFinite(v)) return;
      if (t.dataset.unit === 'pct' || t.dataset.unit === 'relative_pct') v = v / 100;
      if (v < a.min || v > a.max) {
        if (msgs) msgs.innerHTML = `<p class="ric-msg ric-msg--error" role="alert">${esc(a.label)} must be between ${displayRate(defaultCfg(), id, a.min)} and ${displayRate(defaultCfg(), id, a.max)}.</p>`;
        return;
      }
      const ov = { ...(app.state.overrides.assumptions || {}) };
      const def = a.values[t.dataset.adj.split('.')[1]];
      if (Math.abs(v - def) < 1e-12) delete ov[t.dataset.adj]; else ov[t.dataset.adj] = v;
      app.state.overrides = { ...app.state.overrides, assumptions: ov };
      return rerender(t.id);
    }
    if (t.dataset.setting) {
      const k = t.dataset.setting as 'L' | 'R' | 'T';
      const b = assumption(defaultCfg(), 'A12').bounds;
      let v = Number(t.value);
      if (k !== 'T') v = Math.max(b[k].min, Math.min(b[k].max, Math.round(v)));
      app.state.overrides = { ...app.state.overrides, [k]: v };
      return rerender(t.id);
    }
  });
  void packageDef;
}

import { defaultConfig } from '../engine/config';
const defaultCfg = () => defaultConfig;
