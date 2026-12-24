// Monthly gross-profit cash flow and investment capacity (Section 6.3).
// capacity(package, scenario, T) = Σ CF[1..T] − F3 × max(0, T − L)
import type { Settings } from './types';

export function ramp(m: number, L: number, R: number): number {
  if (m <= L) return 0;
  if (m <= L + R) return (m - L - 0.5) / R;
  return 1;
}

/** event_months(n, T) = [ceil(k × 12 / n) for k = 1, 2, … while ≤ T] */
export function eventMonths(n: number, T: number): number[] {
  const out: number[] = [];
  if (!(n > 0)) return out;
  for (let k = 1; ; k++) {
    const m = Math.ceil((k * 12) / n - 1e-9);
    if (m > T) break;
    out.push(m);
    if (k > 10000) break;
  }
  return out;
}

export interface CashflowSpec {
  formula: string;
  r: number;              // scenario rate (decimal, points already converted to decimal)
  annualGross?: number;   // recurring formulas
  N?: number;             // population
  aov?: number;           // value per unit (AOV or V)
  margin?: number;        // EC4 or EV5 as decimal
  openSeats?: number;
  eventsPerYear?: number;
  k?: number;             // A9 extra events per new repeat attendee
  curve?: number[];       // A14
}

/** CF[1..T] as an array indexed 0..T-1, plus whether any event hit the seat cap. */
export function cashflow(spec: CashflowSpec, s: Settings, T: number): { cf: number[]; capped: boolean } {
  const { L, R } = s;
  const cf = new Array<number>(T).fill(0);
  let capped = false;
  const add = (m: number, v: number) => { if (m >= 1 && m <= T) cf[m - 1] += v; };
  const unitValue = (spec.aov ?? 0) * (spec.margin ?? 0);
  switch (spec.formula) {
    case 'recurring_rate': case 'recurring_points': case 'recurring_relative': {
      for (let m = 1; m <= T; m++) add(m, ((spec.annualGross ?? 0) / 12) * ramp(m, L, R));
      break;
    }
    case 'finite_monthly': {
      let rem = spec.N ?? 0;
      for (let m = 1; m <= T; m++) { const conv = rem * spec.r * ramp(m, L, R); rem -= conv; add(m, conv * unitValue); }
      break;
    }
    case 'one_time': {
      const total = (spec.N ?? 0) * spec.r;
      (spec.curve ?? []).forEach((share, i) => add(L + 1 + i, share * total * unitValue));
      break;
    }
    case 'event_finite': {
      let rem = spec.N ?? 0;
      for (const me of eventMonths(spec.eventsPerYear ?? 0, T)) {
        const want = rem * spec.r * ramp(me, L, R);
        const conv = Math.min(want, spec.openSeats ?? 0);
        if (want > conv) capped = true;
        rem -= conv; add(me, conv * unitValue);
      }
      break;
    }
    case 'event_steady_points': {
      const perEvent = ((spec.N ?? 0) * spec.r * (spec.k ?? 1)) / (spec.eventsPerYear || 1);
      for (const me of eventMonths(spec.eventsPerYear ?? 0, T)) {
        const want = perEvent * ramp(me, L, R);
        const t = Math.min(want, spec.openSeats ?? 0);
        if (want > t) capped = true;
        add(me, t * unitValue);
      }
      break;
    }
    case 'event_one_time': {
      const total = (spec.N ?? 0) * spec.r;
      const months = eventMonths(spec.eventsPerYear ?? 0, T).filter(m => m > L).slice(0, (spec.curve ?? []).length);
      months.forEach((me, i) => {
        const want = (spec.curve as number[])[i] * total;
        const t = Math.min(want, spec.openSeats ?? 0);
        if (want > t) capped = true;
        add(me, t * unitValue);
      });
      break;
    }
    case 'event_recovery': {
      for (const me of eventMonths(spec.eventsPerYear ?? 0, T)) {
        const want = (spec.N ?? 0) * spec.r * ramp(me, L, R);
        const t = Math.min(want, spec.openSeats ?? 0);
        if (want > t) capped = true;
        add(me, t * unitValue);
      }
      break;
    }
    default: throw new Error(`No cash-flow model for ${spec.formula}`);
  }
  return { cf, capped };
}

export function capacity(spec: CashflowSpec, s: Settings, T: number, toolCostMonthly: number): number {
  const { cf } = cashflow(spec, s, T);
  return cf.reduce((a, b) => a + b, 0) - toolCostMonthly * Math.max(0, T - s.L);
}
