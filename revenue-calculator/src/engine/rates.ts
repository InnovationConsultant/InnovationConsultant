// Resolve scenario rates from the assumptions register plus user overrides,
// and render source labels per Section 2.2.
import type { AssumptionUsed, Inputs, Overrides, Scenario, Settings } from './types';
import { SCENARIOS } from './types';
import { type Config, assumption } from './config';

/* eslint-disable @typescript-eslint/no-explicit-any */
export type RateSet = Record<Scenario, number>;

export function sourceLabel(config: Config, a: any, scenario?: Scenario): string {
  const L = config.assumptions.source_labels;
  const type = (scenario && a.value_types?.[scenario]) || a.type;
  if (a.label_override) return a.label_override;
  if (type === 'published_benchmark') return a.verified ? L.published_benchmark_verified : L.published_benchmark_unverified;
  return L[type] ?? type;
}

/** The label shown on a card: the strongest claim made by any scenario value. */
export function cardSourceLabel(config: Config, a: any): string {
  if (a.type === 'published_benchmark') return sourceLabel(config, a);
  return sourceLabel(config, a);
}

export function settingsFrom(config: Config, overrides: Overrides = {}): Settings {
  const a12 = assumption(config, 'A12').values;
  const a13 = assumption(config, 'A13').values;
  const T = overrides.T ?? a13.default;
  const T_alt = T === a13.default ? a13.alternative : a13.default;
  return { T, T_alt, L: overrides.L ?? a12.L, R: overrides.R ?? a12.R };
}

/** Rates in the assumption's stored unit, with overrides applied and clamped to bounds. */
export function ratesFor(config: Config, id: string, overrides: Overrides, inputs?: Inputs): RateSet {
  const a = assumption(config, id);
  const src = a.uses_values_of ? assumption(config, a.uses_values_of) : a;
  let base: RateSet;
  if (a.values_by_event_type) {
    const t = inputs?.choice.EV1_type ?? '';
    const k = a.values_by_event_type[t] ?? a.values_by_event_type.single_annual;
    base = { conservative: k, moderate: k, higher: k };
  } else {
    base = { ...src.values } as RateSet;
  }
  const o = overrides.assumptions || {};
  for (const s of SCENARIOS) {
    const key = `${id}.${s}`;
    if (key in o) {
      let v = o[key];
      if (typeof a.min === 'number') v = Math.max(a.min, v);
      if (typeof a.max === 'number') v = Math.min(a.max, v);
      base[s] = v;
    }
  }
  return base;
}

/** Convert a stored value to the decimal the formula uses. */
export function asDecimal(config: Config, id: string, v: number): number {
  const a = assumption(config, id);
  return a.unit === 'points' ? v / 100 : v;
}

export function assumptionsUsed(config: Config, ids: string[], overrides: Overrides, inputs: Inputs): Record<string, AssumptionUsed> {
  const out: Record<string, AssumptionUsed> = {};
  const o = overrides.assumptions || {};
  for (const id of ids) {
    const a = assumption(config, id);
    const r = ratesFor(config, id, overrides, inputs);
    out[id] = {
      conservative: r.conservative, moderate: r.moderate, higher: r.higher,
      type: a.type, verified: !!a.verified, label: a.label, source_label: sourceLabel(config, a),
      adjusted: SCENARIOS.filter(s => `${id}.${s}` in o),
    };
  }
  return out;
}

/** Validate an override against min/max (hard rule: slider bounds). */
export function overrideInBounds(config: Config, key: string, v: number): boolean {
  const [id] = key.split('.');
  const a = assumption(config, id);
  if (!a.user_adjustable) return false;
  if (typeof a.min === 'number' && v < a.min) return false;
  if (typeof a.max === 'number' && v > a.max) return false;
  return true;
}
