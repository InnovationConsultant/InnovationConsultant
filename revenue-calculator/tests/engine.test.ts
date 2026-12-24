import { describe, it, expect } from 'vitest';
import { T1, T2, withInventory, config, setVerified, run, pkg, numbersIn } from './helpers';
import { validateAnswers, hasBlockingErrors, buildPayload, buildPartialPayload, ramp, eventMonths, runAssessment } from '../src/engine/index';
import type { Result, Scenario } from '../src/engine/index';

const $ = 0.05;      // ±$0.05
const CNT = 0.01;    // ±0.01 on counts
const close = (a: number | null | undefined, b: number, tol = $) => {
  expect(a, `expected ${b}`).not.toBeNull();
  expect(Math.abs((a as number) - b), `got ${a}, expected ${b}`).toBeLessThanOrEqual(tol + 1e-9);
};
const rev = (r: Result, id: string) => pkg(r, id).revenue!;
const cap = (r: Result, id: string, T: 'T12' | 'T18') => pkg(r, id).capacity![T];
const ids = (r: Result) => r.build_list.map(b => b.workflow_id);

const meta = (answers: object) => ({
  submission_id: '00000000-0000-4000-8000-000000000000', started_at: '2027-02-01T10:00:00Z', submitted_at: '2027-02-01T10:12:00Z',
  time_on_form_sec: 720, honeypot: '', source: { page_url: '', referrer: '', utm_source: '', utm_medium: '', utm_campaign: '', utm_content: '', utm_term: '', event_code: 'webinar-2027-02' },
  contact: { first_name: 'Test', email: 'test@example.com', business_name: 'Test Co', consent_marketing: false, consent_text_version: '1' },
  answers: answers as Record<string, unknown>,
});

describe('cash-flow primitives', () => {
  it('ramp with L=1, R=3', () => {
    expect([1, 2, 3, 4, 5].map(m => ramp(m, 1, 3))).toEqual([0, 0.5 / 3, 1.5 / 3, 2.5 / 3, 1]);
  });
  it('event months for 10/year, T12 and T18', () => {
    expect(eventMonths(10, 12)).toEqual([2, 3, 4, 5, 6, 8, 9, 10, 11, 12]);
    expect(eventMonths(10, 18)).toEqual([2, 3, 4, 5, 6, 8, 9, 10, 11, 12, 14, 15, 16, 17, 18]);
  });
});

describe('T1 — e-commerce simulation', () => {
  const r = run(T1());
  it('card revenue', () => {
    close(rev(r, 'P1').conservative, 2340); close(rev(r, 'P1').moderate, 3896.10); close(rev(r, 'P1').higher, 8997.30);
    close(rev(r, 'P3').conservative, 3120); close(rev(r, 'P3').moderate, 6240); close(rev(r, 'P3').higher, 9360);
    close(rev(r, 'P4').conservative, 1170); close(rev(r, 'P4').moderate, 3510); close(rev(r, 'P4').higher, 5850);
    close(rev(r, 'P5').conservative, 10920); close(rev(r, 'P5').moderate, 21840); close(rev(r, 'P5').higher, 43680);
    expect(rev(r, 'P1').none).toBe(0);
  });
  it('statuses', () => {
    expect(pkg(r, 'P1').status).toBe('modeled');
    expect(pkg(r, 'P2').status).toBe('measure_first');
    expect(pkg(r, 'P2').revenue).toBeNull();
    expect(pkg(r, 'P3').status).toBe('modeled');
    expect(pkg(r, 'P4').status).toBe('modeled');
    expect(pkg(r, 'P4').period_label).toBe('One-time, first 12 months');
    expect(pkg(r, 'P5').class).toBe('performance');
    expect(r.packages.some(p => p.id.startsWith('P6') || p.id === 'P7')).toBe(false);
  });
  it('capacity at T12 and T18 (F3 = 0)', () => {
    close(cap(r, 'P1', 'T12').conservative, 1018.88, 0.01); close(cap(r, 'P1', 'T12').moderate, 1696.43, 0.01); close(cap(r, 'P1', 'T12').higher, 3917.57, 0.01);
    close(cap(r, 'P1', 'T18').conservative, 1662.38, 0.01); close(cap(r, 'P1', 'T18').moderate, 2767.85, 0.01); close(cap(r, 'P1', 'T18').higher, 6391.83, 0.01);
    close(cap(r, 'P3', 'T12').conservative, 1358.50); close(cap(r, 'P3', 'T12').moderate, 2717); close(cap(r, 'P3', 'T12').higher, 4075.50);
    close(cap(r, 'P3', 'T18').conservative, 2216.50); close(cap(r, 'P3', 'T18').moderate, 4433); close(cap(r, 'P3', 'T18').higher, 6649.50);
    close(cap(r, 'P4', 'T12').conservative, 643.50); close(cap(r, 'P4', 'T12').moderate, 1930.50); close(cap(r, 'P4', 'T12').higher, 3217.50);
    close(cap(r, 'P4', 'T18').conservative, 643.50); close(cap(r, 'P4', 'T18').moderate, 1930.50); close(cap(r, 'P4', 'T18').higher, 3217.50);
    expect(pkg(r, 'P5').capacity).toBeNull(); // performance packages have no capacity
  });
  it('headline, capacity package, solution, outlook, readiness, next action', () => {
    expect(r.headline.type).toBe('package');
    expect(r.headline.id).toBe('P3');
    expect(r.headline.performance_note).not.toBeNull(); // P5 is larger but never the headline
    const rec = r.recommendation!;
    expect(rec.capacity_package).toBe('P3');
    expect(rec.complexity_tier).toBe('low');
    expect(rec.solution).toBe('campaign_engine');
    expect(rec.solution_price).toBe(1500);
    expect(rec.outlook).toBe('supported_moderate');
    expect(rec.outlook_by_T.T18).toBe('supported_conservative');
    expect(rec.readiness).toBe('ready');
    expect(rec.next_action).toBe('validate_business_case');
    expect(rec.next_action_text).toContain('Campaign Engine');
    expect(run(T1(), undefined, { T: 18 }).recommendation!.outlook).toBe('supported_conservative');
  });
  it('coverage', () => {
    expect(r.coverage.automation).toEqual([6, 20]);
    expect(r.coverage.unknown_count).toBe(0);
    const automated = r.workflows.filter(w => w.exists === 'exists' && w.mode === 'automated').map(w => w.id).sort();
    expect(automated).toEqual(['CD1', 'E1', 'E2', 'FD1', 'FD2', 'FD3']);
    expect(r.coverage.projected_automation).toEqual([15, 20]);
  });
  it('build list', () => {
    const b = r.build_list;
    expect(b[0]).toMatchObject({ workflow_id: 'E3', tier: 1, timing: 'now', kind: 'dependency' });
    expect(b[0].packages).toEqual(expect.arrayContaining(['P3', 'P4']));
    expect(b[1]).toMatchObject({ workflow_id: 'C1', tier: 1, timing: 'now', kind: 'quick_win' });
    expect(b.filter(x => x.timing === 'next').map(x => x.workflow_id)).toEqual(['CD2', 'R2', 'CD4', 'R1']);
    expect(b.filter(x => x.timing === 'later').map(x => x.workflow_id)).toEqual(['RA1', 'RA2']);
    expect(b.filter(x => x.timing === 'alongside').map(x => x.workflow_id)).toEqual(['E5', 'FD1', 'FD2', 'FD3', 'CD1']);
    expect(new Set(ids(r)).size).toBe(ids(r).length); // de-duplicated
  });
  it('P1 source label renders unverified', () => {
    expect(pkg(r, 'P1').source_labels[0].label).toBe('Scenario: source pending verification');
    const c = config(c => setVerified(c, 'A1', true));
    expect(pkg(run(T1(), c), 'P1').source_labels[0].label).toBe('Published benchmark');
  });
  it('P1 card carries the attributed-vs-incremental note', () => {
    expect(r.notes.attributed).toContain('attributed, not proven incremental');
  });
});

describe('T2 — event simulation', () => {
  const r = run(T2());
  it('P6 tickets and revenue', () => {
    const u = pkg(r, 'P6').units!;
    close(u.conservative, 34.61, CNT); close(u.moderate, 68.45, CNT); close(u.higher, 133.87, CNT);
    // Spec lists 1,903.55 / 3,764.75 / 7,362.85, which multiply tickets already rounded to 2 dp.
    // The engine keeps values unrounded (Section 6.2), so revenue = unrounded tickets × $55.
    close(rev(r, 'P6').conservative, 1903.49); close(rev(r, 'P6').moderate, 3764.52); close(rev(r, 'P6').higher, 7362.58);
    // Rounded-ticket values stay within one ticket-cent × $55 of the spec's figures.
    close(rev(r, 'P6').higher, 7362.85, 0.30);
    expect(r.headline.id).toBe('P6');
  });
  it('P7, P8, P5 revenue; P9 and P10 statuses', () => {
    close(rev(r, 'P7').conservative, 990); close(rev(r, 'P7').moderate, 1980); close(rev(r, 'P7').higher, 3300);
    close(rev(r, 'P8').conservative, 440); close(rev(r, 'P8').moderate, 1320); close(rev(r, 'P8').higher, 2200);
    close(rev(r, 'P5').conservative, 1045); close(rev(r, 'P5').moderate, 2090); close(rev(r, 'P5').higher, 4180);
    expect(pkg(r, 'P9').status).toBe('not_modeled');
    expect(pkg(r, 'P10').status).toBe('strategic');
    expect(pkg(r, 'P6').per_event!.moderate).toBeCloseTo(376.452, 2);
  });
  it('capacity net of $25 × (T − 1)', () => {
    close(cap(r, 'P6', 'T12').conservative, 697.52); close(cap(r, 'P6', 'T12').moderate, 1651.79); close(cap(r, 'P6', 'T12').higher, 3506.75);
    close(cap(r, 'P6', 'T18').conservative, 1110.04); close(cap(r, 'P6', 'T18').moderate, 2597.60); close(cap(r, 'P6', 'T18').higher, 5435.67);
    close(cap(r, 'P7', 'T12').conservative, 229.90); close(cap(r, 'P7', 'T12').moderate, 734.80); close(cap(r, 'P7', 'T12').higher, 1408);
    close(cap(r, 'P7', 'T18').conservative, 376.90); close(cap(r, 'P7', 'T18').moderate, 1178.80); close(cap(r, 'P7', 'T18').higher, 2248);
    close(cap(r, 'P8', 'T12').conservative, -11); close(cap(r, 'P8', 'T12').moderate, 517); close(cap(r, 'P8', 'T12').higher, 1045);
    close(cap(r, 'P8', 'T18').conservative, -161); close(cap(r, 'P8', 'T18').moderate, 367); close(cap(r, 'P8', 'T18').higher, 895);
  });
  it('logic', () => {
    const rec = r.recommendation!;
    expect(rec.capacity_package).toBe('P6');
    expect(rec.solution).toBe('campaign_engine');
    expect(rec.outlook).toBe('supported_moderate');
    expect(rec.readiness).toBe('ready_with_prerequisites');
    expect(rec.next_action).toBe('validate_business_case');
    const f = r.findings.map(f => f.id);
    expect(f).toContain('F2'); expect(f).toContain('F3'); expect(f).not.toContain('F1');
    expect(r.coverage.automation).toEqual([1, 21]);
  });
  it('build list', () => {
    const t0 = r.build_list.filter(b => b.tier === 0).map(b => b.workflow_id);
    expect(t0).toEqual(['FD2', 'E1']);
    expect(r.build_list.filter(b => b.tier === 2).map(b => b.workflow_id)).toEqual(['FD4', 'C4', 'C5']);
    expect(ids(r).slice(0, 5)).toEqual(['FD2', 'E1', 'FD4', 'C4', 'C5']);
  });
});

describe('T3 — margin unknown', () => {
  const r = run({ ...T1(), EC4: 'unknown' });
  it('revenue only; G, contribution and capacity null', () => {
    for (const id of ['P1', 'P3', 'P4']) {
      const p = pkg(r, id);
      expect(p.revenue).not.toBeNull();
      expect(p.gross_profit!.moderate).toBeNull();
      expect(p.capacity!.T12.moderate).toBeNull();
      expect(p.capacity!.T18.conservative).toBeNull();
    }
    expect(r.headline.incremental_contribution).toBeNull();
    expect(r.recommendation!.outlook).toBe('not_calculable');
    expect(r.recommendation!.next_action).toBe('validate_business_case');
    expect(r.recommendation!.solution).toBe('campaign_engine');
  });
});

describe('T4 — front door, no subscribers', () => {
  const r = run(withInventory({ ...T1(), EC9: 0 }, { FD1: 'missing', FD3: 'missing', FD4: 'missing' }));
  it('P2 not modeled, F1 triggered, FD1 first', () => {
    expect(pkg(r, 'P2').status).toBe('not_modeled');
    expect(pkg(r, 'P2').revenue).toBeNull();
    const f1 = r.findings.find(f => f.id === 'F1')!;
    expect(f1.text).toContain('20,000');
    expect(r.build_list[0]).toMatchObject({ workflow_id: 'FD1', tier: 0, rank: 1 });
    expect(ids(r).indexOf('FD1')).toBeLessThan(ids(r).indexOf('E3'));
  });
});

describe('T5 — nothing quantifiable', () => {
  const r = run({ ...T1(), EC3: 'unknown' });
  it('every package not modeled; finding headline; no dollars', () => {
    for (const p of r.packages.filter(p => p.status !== 'dropped')) {
      expect(p.status).toBe('not_modeled');
      expect(p.revenue).toBeNull();
      expect(p.capacity).toBeNull();
    }
    expect(r.headline.type).toBe('finding');
    expect(r.headline.id).toBe('F4'); // F1 not triggered with T1's inventory; F4 is next by rank
    expect(r.headline.text).toBe("Your biggest opportunity can't be priced yet.");
    expect(r.headline.range_low).toBeNull();
    expect(r.recommendation!.outlook).toBe('not_calculable');
  });
  it('F1 leads when triggered', () => {
    const r2 = run(withInventory({ ...T1(), EC3: 'unknown' }, { FD1: 'missing' }));
    expect(r2.headline).toMatchObject({ type: 'finding', id: 'F1' });
  });
});

describe('T6 — seat cap binding', () => {
  const r = run({ ...T2(), EV2: 39 });
  it('P6 capped at open seats', () => {
    const p = pkg(r, 'P6');
    close(p.units!.higher, 10, CNT);
    close(p.revenue!.higher, 550);
    expect(p.capacity_bound).toBe(true);
    // Cash flow also caps at 1 ticket per event: 10 events × 1 × $55 × 60% − $25 × 11
    close(p.capacity!.T12.higher, 10 * 55 * 0.6 - 275);
  });
});

describe('T7 — repeat baseline unknown', () => {
  const r = run({ ...T1(), EC7: 'unknown' });
  it('P3 not modeled with data action; headline P1', () => {
    expect(pkg(r, 'P3').status).toBe('not_modeled');
    expect(pkg(r, 'P3').data_actions.map(d => d.action)).toContain("Find your returning customer rate in your store's analytics.");
    expect(r.headline.id).toBe('P1');
    close(r.headline.moderate, 3896.10);
    expect(r.findings.some(f => f.id === 'F5' && f.package === 'P3')).toBe(true);
  });
});

const t8 = () => ({ ...withInventory(T1(), { C1: 'automated' }), tracked: ['C1'], PERF1: 150, PERF2: 2 });

describe('T8 — C1 measured, A1 verified flag', () => {
  it('A1 unverified: not evaluated, Measured, current = 2', () => {
    const r = run(t8());
    const c1 = r.workflows.find(w => w.id === 'C1')!;
    expect(c1.effectiveness).toBe('not_evaluated');
    expect(c1.derived_state).toBe('Measured');
    expect(pkg(r, 'P1').status).toBe('modeled');
    expect(pkg(r, 'P1').current_attributed_orders).toBe(2);
    close(rev(r, 'P1').conservative, 780);
  });
  it('A1 verified: Underperforming, same figures', () => {
    const r = run(t8(), config(c => setVerified(c, 'A1', true)));
    const c1 = r.workflows.find(w => w.id === 'C1')!;
    expect(c1.effectiveness).toBe('underperforming');
    expect(c1.derived_state).toBe('Underperforming');
    expect(pkg(r, 'P1').basis).toBe('gap');
    close(rev(r, 'P1').conservative, 780);
  });
});

describe('T9 — manual workflow can be effective', () => {
  const r = run({ ...withInventory(T1(), { C1: 'manual' }), tracked: ['C1'], PERF1: 150, PERF2: 4 }, config(c => setVerified(c, 'A1', true)));
  it('Effective manual C1 → P1 optimize', () => {
    const c1 = r.workflows.find(w => w.id === 'C1')!;
    expect(c1.mode).toBe('manual');
    expect(c1.derived_state).toBe('Effective');
    expect(pkg(r, 'P1').status).toBe('optimize');
    expect(pkg(r, 'P1').revenue).toBeNull();
    expect(r.coverage.automation).toEqual([6, 20]);
    expect(r.coverage.effectiveness).toEqual([1, 1]);
  });
});

describe('T10 — unknowns', () => {
  const r = run(withInventory(T1(), { FD3: 'unsure', C5: 'unsure', R1: 'unsure' }));
  it('counts', () => {
    expect(r.coverage.unknown_count).toBe(3);
    expect(r.coverage.automation).toEqual([5, 20]);
    expect(r.recommendation!.complexity_tier).toBe('low');
    expect(r.findings.some(f => f.id === 'F4')).toBe(true); // via D5 = 0, not via count
  });
  it('F4 not triggered on count alone at 3', () => {
    const r2 = run({ ...withInventory(T1(), { FD3: 'unsure', C5: 'unsure', R1: 'unsure' }), D5: 2 });
    expect(r2.findings.some(f => f.id === 'F4')).toBe(false);
  });
});

describe('T11 — complexity unclear', () => {
  const r = run({ ...T1(), D3: 'unsure', D5: 'unsure', G2: 'unsure', G4: 'unsure' });
  it('diagnostic', () => {
    expect(r.recommendation!.complexity_tier).toBe('unclear');
    expect(r.recommendation!.solution).toBe('diagnostic');
    expect(r.recommendation!.next_action).toBe('book_diagnostic');
    expect(r.recommendation!.outlook).toBe('not_applicable');
    expect(pkg(r, 'P3').capacity!.T12.moderate).not.toBeNull(); // capacity still shown
  });
});

describe('T12 — high complexity, low capacity', () => {
  const r = run({ ...T2(), G2: '3plus' });
  it('custom via diagnostic, never stepped down', () => {
    expect(r.recommendation!.complexity_tier).toBe('high');
    expect(r.recommendation!.solution).toBe('custom');
    expect(r.recommendation!.solution_name).toBe('Custom Systems Implementation');
    expect(r.recommendation!.next_action).toBe('book_diagnostic');
    expect(r.recommendation!.outlook).toBe('below_starting_price');
  });
});

describe('T13 — not ready', () => {
  const r = run({ ...T1(), F1: 'exploring' });
  it('workshop, solution still shown', () => {
    expect(r.recommendation!.readiness).toBe('not_ready');
    expect(r.recommendation!.next_action).toBe('join_workshop');
    expect(r.recommendation!.solution).toBe('campaign_engine');
    expect(r.recommendation!.solution_note).toBe("When you're ready");
  });
});

describe('T14 — finite population (P2)', () => {
  const r = run(withInventory(T1(), { FD3: 'missing', FD4: 'missing' }));
  it('decaying population, not flat × 12', () => {
    const p = pkg(r, 'P2');
    expect(p.status).toBe('modeled');
    close(p.units!.conservative, 35.80, CNT); close(p.units!.moderate, 88.77, CNT); close(p.units!.higher, 175.13, CNT);
    // Spec lists 2,327.0 / 5,770.1 / 11,383.5, computed from buyers rounded to 2 dp (35.80 × 65 = 2,327.00).
    // The engine keeps values unrounded (Section 6.2): 35.8027 × 65 = 2,327.17, etc.
    close(p.revenue!.conservative, 2327.17); close(p.revenue!.moderate, 5770.23); close(p.revenue!.higher, 11383.55);
    // Both agree once displayed to the nearest $100 (Section 6.2 display rule).
    expect([2327.0, 5770.1, 11383.5].map(x => Math.round(x / 100))).toEqual(['conservative', 'moderate', 'higher'].map(s => Math.round((p.revenue as any)[s] / 100)));
    for (const [s, flat] of [['conservative', 36], ['moderate', 90], ['higher', 180]] as [Scenario, number][]) {
      expect(Math.abs(p.units![s] - flat)).toBeGreaterThan(0.1);
    }
  });
});

describe('T15 — no overlap totals', () => {
  const variants: [string, Result][] = [
    ['T1', run(T1())], ['T2', run(T2())], ['T3', run({ ...T1(), EC4: 'unknown' })],
    ['T6', run({ ...T2(), EV2: 39 })], ['T7', run({ ...T1(), EC7: 'unknown' })],
    ['T14', run(withInventory(T1(), { FD3: 'missing', FD4: 'missing' }))], ['T18', run(T1(), undefined, { T: 18 })],
  ];
  for (const [name, r] of variants) {
    it(`${name}: no number in the result or payload is a sum of two or more package values`, () => {
      const modeled = r.packages.filter(p => p.revenue);
      const metrics: ((p: typeof modeled[number]) => (number | null)[])[] = [
        p => ['conservative', 'moderate', 'higher'].map(s => (p.revenue as any)[s]),
        p => ['conservative', 'moderate', 'higher'].map(s => (p.gross_profit as any)?.[s] ?? null),
        p => ['conservative', 'moderate', 'higher'].map(s => (p.monthly as any)?.[s] ?? null),
        p => ['T12', 'T18'].flatMap(t => ['conservative', 'moderate', 'higher'].map(s => (p.capacity as any)?.[t]?.[s] ?? null)),
      ];
      const legit = new Set<number>();
      for (const p of r.packages) numbersIn([p.revenue, p.monthly, p.per_event, p.units, p.gross_profit, p.capacity, p.inputs_used, p.current_attributed_orders]).forEach(n => legit.add(Math.round(n * 100)));
      numbersIn(r.headline).forEach(n => legit.add(Math.round(n * 100)));
      numbersIn(r.inputs).forEach(n => legit.add(Math.round(n * 100)));
      const sums = new Set<number>();
      for (const metric of metrics) {
        const cols = modeled.map(metric);
        const width = cols[0]?.length ?? 0;
        for (let j = 0; j < width; j++) {
          const vals = cols.map(c => c[j]).filter((x): x is number => x !== null && x !== 0);
          for (let mask = 1; mask < 1 << vals.length; mask++) {
            if ((mask & (mask - 1)) === 0) continue; // single values are fine
            let s = 0; for (let i = 0; i < vals.length; i++) if (mask & (1 << i)) s += vals[i];
            sums.add(Math.round(s * 100));
          }
        }
      }
      const payload = r.recommendation ? buildPayload(r, meta({ ...T1() })) : buildPartialPayload(r, meta({}));
      const outputs = [...numbersIn(r), ...numbersIn(payload)].map(n => Math.round(n * 100));
      const offenders = outputs.filter(n => sums.has(n) && !legit.has(n));
      expect(offenders).toEqual([]);
      expect(JSON.stringify(payload)).not.toMatch(/"total/i);
    });
  }
});

describe('T16 — validation', () => {
  it('EC2 > EC1 blocks', () => {
    const issues = validateAnswers({ ...T1(), EC1: 100, EC2: 200 }, config(), ['EC1', 'EC2']);
    expect(hasBlockingErrors(issues)).toBe(true);
    expect(issues.find(i => i.level === 'error')!.message).toBe("Orders can't exceed sessions.");
  });
  it('EC7 = 0.24 prompts "Did you mean 24%?"', () => {
    const issues = validateAnswers({ ...T1(), EC7: 0.24 }, config(), ['EC7']);
    expect(issues.find(i => i.level === 'prompt')!.message).toBe('Did you mean 24%?');
    expect(hasBlockingErrors(issues)).toBe(false);
  });
  it('warnings allow continuing', () => {
    const issues = validateAnswers({ ...T1(), EC5: 2000 }, config(), ['EC5', 'EC2']);
    expect(issues.some(i => i.level === 'warning')).toBe(true);
    expect(hasBlockingErrors(issues)).toBe(false);
  });
  it('other hard rules', () => {
    const c = config();
    expect(hasBlockingErrors(validateAnswers({ ...T2(), EV3: 61 }, c, ['EV2', 'EV3']))).toBe(true);
    expect(hasBlockingErrors(validateAnswers({ ...T2(), EV9: 301 }, c, ['EV8', 'EV9']))).toBe(true);
    expect(hasBlockingErrors(validateAnswers({ ...T1(), EC7_mode: 'count', EC7: 2401 }, c, ['EC7']))).toBe(true);
    expect(hasBlockingErrors(validateAnswers({ ...T1(), EC3: 0 }, c, ['EC3']))).toBe(true);
    expect(hasBlockingErrors(validateAnswers({ ...T1(), EC4: 99 }, c, ['EC4']))).toBe(true);
    expect(hasBlockingErrors(validateAnswers({ ...T1(), EC3: 'unknown' }, c, ['EC3']))).toBe(false);
    expect(validateAnswers({ ...T1(), EC2: 4000 }, c, ['EC1', 'EC2']).some(i => i.id === 'high_cvr')).toBe(true);
    expect(validateAnswers({ ...T1(), EC8: 30000 }, c, ['EC8']).some(i => i.id === 'lapsed_high')).toBe(true);
    expect(validateAnswers({ ...T1(), EC9: 2000000 }, c, ['EC9']).some(i => i.id === 'subscribers_high')).toBe(true);
  });
});

describe('T17 — overrides', () => {
  const r = run(T1(), undefined, { assumptions: { 'A3.moderate': 3 } });
  it('P3 moderate becomes 4,680 and the override is recorded', () => {
    close(rev(r, 'P3').moderate, 4680);
    expect(r.assumptions_used.A3.adjusted).toEqual(['moderate']);
    const p = buildPayload(r, meta(T1()));
    expect(p.assumption_overrides).toEqual({ 'A3.moderate': 3 });
  });
  it('overrides are clamped to min/max', () => {
    const r2 = run(T1(), undefined, { assumptions: { 'A3.moderate': 999 } });
    close(rev(r2, 'P3').moderate, 2400 * 0.20 * 65);
  });
  it('L, R and T are adjustable', () => {
    const r3 = run(T1(), undefined, { L: 0, R: 1 });
    close(cap(r3, 'P3', 'T12').moderate, (6240 * 0.55 / 12) * (0.5 + 11));
  });
});

describe('effectiveness gate and invariants', () => {
  it('C1 cannot be Effective or Underperforming while A1 is unverified', () => {
    for (const perf2 of [0, 2, 4, 10]) {
      const r = run({ ...withInventory(T1(), { C1: 'automated' }), tracked: ['C1'], PERF1: 150, PERF2: perf2 });
      expect(r.workflows.find(w => w.id === 'C1')!.effectiveness).toBe('not_evaluated');
    }
  });
  it('Unknown is never counted as automated', () => {
    const r = run(withInventory(T1(), { FD1: 'unsure', FD2: 'unsure', FD3: 'unsure', CD1: 'unsure' }));
    expect(r.coverage.automation).toEqual([2, 20]);
  });
  it('unknown inputs are never zero', () => {
    const r = run({ ...T1(), EC5: 'unknown' });
    expect(r.inputs.num.EC5).toEqual({ value: null, unknown: true });
    expect(pkg(r, 'P1').status).toBe('not_modeled');
    expect(pkg(r, 'P1').revenue).toBeNull();
  });
  it('an unmet hard gate never deletes a dollar figure', () => {
    const r = run(T1());
    expect(pkg(r, 'P3').unmet_gates).toEqual(['E3']);
    expect(pkg(r, 'P3').revenue!.moderate).toBeGreaterThan(0);
  });
  it('A3 = None does not set workflows to Missing; F8 adds platform setup', () => {
    const r = run({ ...T1(), A3: 'none' });
    expect(r.workflows.find(w => w.id === 'FD1')!.derived_state).toBe('Automated, unmeasured');
    expect(r.findings.some(f => f.id === 'F8')).toBe(true);
    expect(r.build_list[0]).toMatchObject({ workflow_id: 'E1', tier: 0 });
  });
  it('EC7 as a count becomes a rate', () => {
    const r = run({ ...T1(), EC7_mode: 'count', EC7: 576 });
    expect(r.inputs.num.EC7.value).toBeCloseTo(0.24, 10);
  });
  it('recalculation is fast (< 50 ms)', () => {
    const a = T1();
    runAssessment(a);
    const t = performance.now();
    for (let i = 0; i < 20; i++) runAssessment(a, undefined, { assumptions: { 'A3.moderate': 3 + i * 0.1 } });
    expect((performance.now() - t) / 20).toBeLessThan(50);
  });
});

describe('Part One snapshot', () => {
  it('assumes workflows are not in place; no recommendation or build list', () => {
    const a = T1(); delete a.inventory;
    const r = runAssessment(a, undefined, {}, { part: 1 });
    expect(r.recommendation).toBeNull();
    expect(r.build_list).toEqual([]);
    expect(pkg(r, 'P2').status).toBe('modeled'); // no measure_first before Part Two
    expect(r.headline.type).toBe('package');
  });
  it('partial payload omits Part Two sections', () => {
    const a = T1(); delete a.inventory;
    const r = runAssessment(a, undefined, {}, { part: 1 });
    const p = buildPartialPayload(r, meta(a)) as Record<string, unknown>;
    expect(p.status).toBe('partial');
    expect(p.part_completed).toBe(1);
    for (const k of ['inventory', 'enablement_scores', 'performance', 'complexity', 'timing', 'build_list', 'coverage', 'recommendation']) expect(k in p).toBe(false);
  });
});

describe('payload', () => {
  it('records four versions and the spec shape', () => {
    const r = run(T1());
    const p = buildPayload(r, meta(T1()));
    expect(p).toMatchObject({
      payload_version: 'ric-payload-1', assessment_type: 'revenue_infrastructure_calculator',
      assessment_version: 'ric-1.0.0', library_version: '1.0.0', assumptions_version: '1.0.0', questionnaire_version: '1.0.0',
      evaluator_type: 'self', status: 'complete', part_completed: 2,
    });
    expect(p.coverage.automation).toEqual([6, 20]);
    expect(p.recommendation.solution).toBe('campaign_engine');
    expect(p.headline).toMatchObject({ type: 'package', id: 'P3' });
    expect(JSON.stringify(p).length).toBeLessThan(100000);
  });
});
