import { describe, it, expect } from 'vitest';
import { T1, T2, withInventory, config, setVerified, run, pkg } from './helpers';
import { buildPayload } from '../src/engine/index';
import { overrideInBounds, sourceLabel } from '../src/engine/rates';
import { assumption } from '../src/engine/config';

describe('additional engine paths', () => {
  it('P9 models with the proxy enabled and is labeled as a proxy', () => {
    const c = config(c => { assumption(c, 'A11').enabled = true; });
    const r = run({ ...T2(), EV7: 4 }, c);
    const p = pkg(r, 'P9');
    expect(p.status).toBe('modeled');
    expect(p.revenue!.conservative).toBeCloseTo(4 * 0.02 * 55 * 10, 6);
    expect(p.source_labels[0].label).toBe('Proxy: not an event benchmark');
    expect(p.period_label).toBe('Annual (proxy)');
  });
  it('P9 stays not_modeled with the proxy off even when EV7 is known', () => {
    const r = run({ ...T2(), EV7: 4 });
    expect(pkg(r, 'P9')).toMatchObject({ status: 'not_modeled', reason: 'No event registration benchmark' });
  });
  it('Both: secondary branch adds its workflows and packages when answered', () => {
    const a = { ...T1(), ...Object.fromEntries(Object.entries(T2()).filter(([k]) => k.startsWith('EV'))), A1: 'both', A1_primary: 'ecommerce', secondary_answered: true } as any;
    a.inventory = { ...T2().inventory, ...T1().inventory };
    const r = run(a);
    expect(r.inputs.branches).toEqual(['ecommerce', 'events']);
    expect(r.packages.map(p => p.id)).toEqual(expect.arrayContaining(['P1', 'P3', 'P6', 'P7']));
    expect(pkg(r, 'P5').branch).toBe('ecommerce');
    const p = buildPayload(r, { submission_id: 'x', started_at: '', submitted_at: '', time_on_form_sec: 30, honeypot: '', source: {}, contact: { first_name: '', email: '', business_name: '', consent_marketing: false, consent_text_version: '1' }, answers: a });
    expect(p.profile.secondary_model).toBe('events');
  });
  it('Both without the optional secondary module uses the primary branch only', () => {
    const r = run({ ...T1(), A1: 'both', A1_primary: 'ecommerce' });
    expect(r.inputs.branches).toEqual(['ecommerce']);
  });
  it('moderate tier → Revenue Engine', () => {
    const r = run({ ...T1(), G2: '2' });
    expect(r.recommendation!.complexity_tier).toBe('moderate');
    expect(r.recommendation!.solution).toBe('revenue_engine');
    expect(r.recommendation!.solution_reasons.length).toBeGreaterThanOrEqual(2);
    expect(r.recommendation!.solution_reasons.length).toBeLessThanOrEqual(4);
  });
  it('messy data → moderate tier and ready_with_prerequisites', () => {
    const r = run({ ...T1(), G4: 'messy' });
    expect(r.recommendation!.complexity_tier).toBe('moderate');
    expect(r.recommendation!.readiness).toBe('ready_with_prerequisites');
  });
  it('custom/legacy platform or no connector → high', () => {
    expect(run({ ...T1(), A2: 'custom_legacy' }).recommendation!.solution).toBe('custom');
    expect(run({ ...T1(), G3: 'no' }).recommendation!.complexity_tier).toBe('high');
  });
  it('budget under $1,500 with no owner → not ready', () => {
    expect(run({ ...T1(), F2: 'under_1500', F4: 'no_one_yet' }).recommendation!.readiness).toBe('not_ready');
  });
  it('supported_conservative → book scoping', () => {
    const r = run(T1(), undefined, { T: 18 });
    expect(r.recommendation!.next_action).toBe('book_scoping');
    expect(r.recommendation!.next_action_text).toBe('Book a scoping conversation for Campaign Engine');
  });
  it('optimization when nothing is left to build and core is effective', () => {
    // Every workflow in place, automated, tracked; C1 effective with A1 verified.
    const c = config(c => setVerified(c, 'A1', true));
    const inv: Record<string, string> = {};
    for (const id of ['FD1', 'FD2', 'FD3', 'FD4', 'C1', 'C3', 'C5', 'CD1', 'CD2', 'CD4', 'CD5', 'R1', 'R2', 'RA1', 'RA2']) inv[id] = 'automated';
    const a = { ...withInventory(T1(), inv), tracked: Object.keys(inv), PERF1: 150, PERF2: 12, D1: 3, D2: 3, D3: 3, D4: 3, D5: 3 } as any;
    const r = run(a, c);
    expect(pkg(r, 'P1').status).toBe('optimize');
    expect(r.build_list.filter(b => b.tier <= 3)).toEqual([]);
    expect(r.recommendation!.solution).toBe('optimization');
    expect(r.recommendation!.next_action).toBe('book_strategy_session');
  });
  it('override bounds and labels', () => {
    const c = config();
    expect(overrideInBounds(c, 'A3.moderate', 3)).toBe(true);
    expect(overrideInBounds(c, 'A3.moderate', 99)).toBe(false);
    expect(overrideInBounds(c, 'A14.moderate', 1)).toBe(false);
    expect(sourceLabel(c, assumption(c, 'A3'))).toBe('RI scenario assumption: not an industry benchmark');
    assumption(c, 'A1').label_override = 'Hypothetical scenario';
    expect(sourceLabel(c, assumption(c, 'A1'))).toBe('Hypothetical scenario');
  });
  it('event types map to A9 k', () => {
    const r = run({ ...T2(), EV1_type: 'single_annual', EV1: 1 });
    expect(pkg(r, 'P7').revenue!.conservative).toBeCloseTo(Math.min(300 * 0.03 * 1, 22) * 55, 6);
  });
  it('enablement N/A when not in the branch; engine never invents a total', () => {
    const r = run(T1());
    expect(Object.keys(r).some(k => /total/i.test(k))).toBe(false);
  });
});
