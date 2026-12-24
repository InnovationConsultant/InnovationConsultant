// Package eligibility (Section 6.1) and card figures (Section 6.2).
// Value belongs to packages only; never to individual workflows.
import type {
  Branch, DataAction, Inputs, NullableScenarioValues, Overrides, PackageResult, PackageStatus,
  Scenario, ScenarioValues, Settings, WorkflowState,
} from './types';
import { SCENARIOS } from './types';
import { type Config, assumption, questionDef } from './config';
import { ratesFor, asDecimal, sourceLabel } from './rates';
import { capacity, type CashflowSpec } from './cashflow';
import { enablementQuestionFor } from './classify';

/* eslint-disable @typescript-eslint/no-explicit-any */
const byBranch = <T>(v: T | Record<string, T>, b: Branch): T =>
  v !== null && typeof v === 'object' && !Array.isArray(v) && (b in (v as any)) ? (v as any)[b] : (v as T);

const fill = (f: (s: Scenario) => number): ScenarioValues =>
  ({ none: 0, conservative: f('conservative'), moderate: f('moderate'), higher: f('higher') });

export function gateMet(config: Config, gateId: string, wfs: Map<string, WorkflowState>, inputs: Inputs, populationInput: string | null, answers: any): boolean {
  const g = config.packages.gates[gateId];
  const w = wfs.get(gateId);
  if (!g) return w ? w.exists === 'exists' : true;
  switch (g.rule) {
    case 'exists': return !!w && w.exists === 'exists';
    case 'exists_or_population': {
      if (w && w.exists === 'exists') return true;
      const n = populationInput ? inputs.num[populationInput] : null;
      return !!n && !n.unknown && (n.value as number) > 0;
    }
    case 'score_gte': {
      const s = answers[g.question];
      return typeof s === 'number' && s >= g.value;
    }
    case 'never_blocks': return true;
    default: return true;
  }
}

export function gateType(config: Config, gateId: string): 'hard' | 'soft' {
  return config.packages.gates[gateId]?.type ?? 'hard';
}

interface Ctx { config: Config; inputs: Inputs; wfs: Map<string, WorkflowState>; overrides: Overrides; settings: Settings; answers: any }

function dataActionFor(config: Config, id: string): DataAction {
  const q = questionDef(config, id);
  return { input: id, label: q?.label ?? id, action: q?.data_action ?? '' };
}

function n(inputs: Inputs, id: string): number | null {
  const x = inputs.num[id];
  return x && !x.unknown ? x.value : null;
}

export function evaluatePackages(ctx: Ctx): PackageResult[] {
  const { config, inputs, wfs } = ctx;
  const out: PackageResult[] = [];
  const reasons = config.packages.status_reasons;
  for (const def of config.packages.packages) {
    // 1. Branch
    const branch: Branch | undefined = def.branch.includes(inputs.primary) ? inputs.primary : inputs.branches.find((b: Branch) => def.branch.includes(b));
    if (!branch) continue;
    const required: string[] = byBranch(def.required_inputs, branch) ?? [];
    const populationInput: string | null = byBranch(def.population_input, branch) ?? null;
    const formula: string = byBranch(def.formula, branch);
    const res: PackageResult = {
      id: def.id, name: def.name, class: def.class, branch: def.class === 'strategic' ? null : branch,
      status: 'modeled', basis: null, reason_code: '', reason: '',
      period_label_key: def.period_label_key, period_label: byBranch(def.period_label, branch),
      revenue: null, monthly: null, per_event: null, units: null, units_label: byBranch(def.units_label, branch) ?? null,
      gross_profit: null, margin: null, capacity: null, capacity_bound: false, capacity_bound_by: {},
      unmet_gates: [], data_actions: [], assumptions_used: [...def.assumptions], source_labels: [],
      current_attributed_orders: null, inputs_used: {},
    };
    for (const id of def.assumptions) {
      const a = assumption(config, id);
      const src = a.uses_values_of ? assumption(config, a.uses_values_of) : a;
      res.source_labels.push({ id, label: a.uses_values_of ? sourceLabel(config, a) : sourceLabel(config, src) });
    }
    const set = (status: PackageStatus, code: string, text: string) => { res.status = status; res.reason_code = code; res.reason = text; };
    const supporting: WorkflowState[] = def.supporting.map((id: string) => wfs.get(id)).filter(Boolean);
    const core: WorkflowState[] = def.core.map((id: string) => wfs.get(id)).filter(Boolean);
    res.unmet_gates = def.hard_dependencies.filter((g: string) => gateType(config, g) === 'hard' && !gateMet(config, g, wfs, inputs, populationInput, ctx.answers));
    for (const id of required) res.inputs_used[id] = n(inputs, id);

    // 2. Not applicable
    if (supporting.length === 0 || supporting.every(w => w.exists === 'not_applicable')) {
      set('dropped', 'dropped', reasons.dropped); out.push(res); continue;
    }
    // 8. P10 (strategic) — evaluated after the N/A check
    if (def.class === 'strategic') { set('strategic', 'strategic', reasons.strategic); out.push(res); continue; }
    // 3. Missing inputs (unknown is never zero)
    const missing = required.filter(id => n(inputs, id) === null);
    if (missing.length) {
      res.data_actions = missing.map(id => dataActionFor(config, id));
      set('not_modeled', 'missing_inputs', reasons.not_modeled.replace('{inputs}', res.data_actions.map(d => d.label.toLowerCase()).join(', ')));
      out.push(res); continue;
    }
    if (populationInput && n(inputs, populationInput) === 0) {
      const q = questionDef(config, populationInput);
      set('not_modeled', 'population_zero', reasons.population_zero.replace('{count}', '0').replace('{population}', (q?.label ?? populationInput).toLowerCase()));
      out.push(res); continue;
    }
    // 4. Unmeasured core
    const unmeasured = core.find(w => w.exists === 'exists' && w.mode === 'automated' && w.measured === false);
    if (unmeasured) { set('measure_first', 'measure_first', reasons.measure_first.replace('{workflow}', unmeasured.plain_name)); out.push(res); continue; }
    // 5. Underperforming core → modeled on the gap
    const under = core.find(w => w.derived_state === 'Underperforming');
    // 6. Effective core → optimize
    const eff = core.find(w => w.derived_state === 'Effective');
    if (!under && eff) { set('optimize', 'optimize', reasons.optimize.replace('{workflow}', eff.plain_name)); out.push(res); continue; }
    // 7. P9 proxy off
    const proxy = def.assumptions.map((id: string) => assumption(config, id)).find((a: any) => a.enabled === false);
    if (proxy) { set('not_modeled', 'proxy_off', reasons.proxy_off); out.push(res); continue; }
    // 9. Modeled
    if (under) { res.basis = 'gap'; set('modeled', 'modeled_gap', reasons.modeled_gap.replace('{workflow}', under.plain_name)); }
    else if (core.some(w => w.mode === 'manual')) { res.basis = 'standard'; set('modeled', 'modeled_manual', reasons.modeled_manual); }
    else { res.basis = 'standard'; set('modeled', 'modeled', reasons.modeled); }
    computeFigures(ctx, def, res, branch, formula);
    out.push(res);
  }
  return out;
}

function computeFigures(ctx: Ctx, def: any, res: PackageResult, branch: Branch, formula: string) {
  const { config, inputs, overrides, settings } = ctx;
  const v = (id: string) => n(inputs, id) as number;
  const aid = def.assumptions[0];
  const rates = ratesFor(config, aid, overrides, inputs);
  const r = (s: Scenario) => asDecimal(config, aid, rates[s]);
  const marginId: string | null = byBranch(def.margin_input, branch);
  const margin = marginId ? n(inputs, marginId) : null;
  res.margin = margin;
  const openSeats = inputs.derived.open_seats_per_event.value ?? 0;
  const E = branch === 'events' ? v('EV1') : 0;
  const curve: number[] = assumption(config, 'A14').values.curve;
  let units: ScenarioValues; let revenue: ScenarioValues; let unitValue: number;
  const bound: Partial<Record<Scenario, boolean>> = {};
  const specFor: (s: Scenario) => CashflowSpec | null = () => null;
  let mkSpec: (s: Scenario) => CashflowSpec | null = specFor;

  switch (formula) {
    case 'recurring_rate': { // P1
      const c1 = ctx.wfs.get('C1');
      const p2 = n(inputs, 'PERF2');
      const current = p2 !== null ? p2 : 0;
      res.current_attributed_orders = p2 !== null ? p2 : (c1 && c1.exists === 'missing' ? 0 : null);
      unitValue = v('EC3');
      units = fill(s => Math.max(0, v('EC5') * r(s) - current) * 12);
      revenue = fill(s => units[s] * unitValue);
      mkSpec = s => ({ formula, r: r(s), annualGross: margin === null ? 0 : revenue[s] * margin });
      break;
    }
    case 'finite_monthly': { // P2
      unitValue = v('EC3');
      units = fill(s => v('EC9') * (1 - Math.pow(1 - r(s), 12)));
      revenue = fill(s => units[s] * unitValue);
      mkSpec = s => ({ formula, r: r(s), N: v('EC9'), aov: unitValue, margin: margin ?? 0 });
      break;
    }
    case 'recurring_points': { // P3
      const k = ratesFor(config, def.assumptions[1], overrides, inputs);
      unitValue = v('EC3');
      units = fill(s => v('EC6') * r(s) * k[s]);
      revenue = fill(s => units[s] * unitValue);
      mkSpec = s => ({ formula, r: r(s), annualGross: margin === null ? 0 : revenue[s] * margin });
      break;
    }
    case 'one_time': { // P4
      unitValue = v('EC3');
      units = fill(s => v('EC8') * r(s));
      revenue = fill(s => units[s] * unitValue);
      mkSpec = s => ({ formula, r: r(s), N: v('EC8'), aov: unitValue, margin: margin ?? 0, curve });
      break;
    }
    case 'recurring_relative': { // P5 ecommerce
      unitValue = v('EC3');
      units = fill(s => v('EC2') * r(s) * 12);
      revenue = fill(s => units[s] * unitValue);
      mkSpec = s => ({ formula, r: r(s), annualGross: margin === null ? 0 : revenue[s] * margin });
      break;
    }
    case 'event_relative': { // P5 events
      unitValue = v('EV4');
      units = fill(s => v('EV3') * r(s) * E);
      revenue = fill(s => units[s] * unitValue);
      mkSpec = s => ({ formula: 'recurring_relative', r: r(s), annualGross: margin === null ? 0 : revenue[s] * margin });
      break;
    }
    case 'event_finite': { // P6
      unitValue = v('EV4');
      units = fill(s => {
        const want = v('EV11') * (1 - Math.pow(1 - r(s), E));
        const cap = openSeats * E;
        if (s !== 'none' as any && want > cap) bound[s] = true;
        return Math.min(want, cap);
      });
      revenue = fill(s => units[s] * unitValue);
      mkSpec = s => ({ formula, r: r(s), N: v('EV11'), aov: unitValue, margin: margin ?? 0, openSeats, eventsPerYear: E });
      break;
    }
    case 'event_steady_points': { // P7
      const k = ratesFor(config, def.assumptions[1], overrides, inputs);
      unitValue = v('EV4');
      units = fill(s => {
        const want = v('EV8') * r(s) * k[s];
        const cap = openSeats * E;
        if (want > cap) bound[s] = true;
        return Math.min(want, cap);
      });
      revenue = fill(s => units[s] * unitValue);
      mkSpec = s => ({ formula, r: r(s), N: v('EV8'), k: k[s], aov: unitValue, margin: margin ?? 0, openSeats, eventsPerYear: E });
      break;
    }
    case 'event_one_time': { // P8
      unitValue = v('EV4');
      units = fill(s => {
        const want = v('EV10') * r(s);
        const cap = openSeats * E;
        if (want > cap) bound[s] = true;
        return Math.min(want, cap);
      });
      revenue = fill(s => units[s] * unitValue);
      mkSpec = s => ({ formula, r: r(s), N: v('EV10'), aov: unitValue, margin: margin ?? 0, openSeats, eventsPerYear: E, curve });
      break;
    }
    case 'event_recovery': { // P9 (proxy on)
      unitValue = v('EV4');
      units = fill(s => v('EV7') * r(s) * E);
      revenue = fill(s => units[s] * unitValue);
      mkSpec = s => ({ formula, r: r(s), N: v('EV7'), aov: unitValue, margin: margin ?? 0, openSeats, eventsPerYear: E });
      break;
    }
    default: throw new Error(`Unknown formula ${formula}`);
  }
  res.units = units;
  res.revenue = revenue;
  res.monthly = fill(s => revenue[s] / 12);
  if (branch === 'events' && E > 0) res.per_event = fill(s => revenue[s] / E);
  if (margin !== null) {
    res.gross_profit = { none: 0, conservative: revenue.conservative * margin, moderate: revenue.moderate * margin, higher: revenue.higher * margin };
  } else {
    res.gross_profit = { none: null, conservative: null, moderate: null, higher: null };
  }
  // Capacity: infrastructure packages only, margin known.
  const f3 = n(inputs, 'F3') ?? 0;
  if (def.class === 'infrastructure' && margin !== null) {
    const capAt = (T: number): NullableScenarioValues => ({
      none: capacity({ formula: mkSpec('conservative')!.formula, r: 0, annualGross: 0, N: 0 }, settings, T, f3),
      conservative: capacity(mkSpec('conservative')!, settings, T, f3),
      moderate: capacity(mkSpec('moderate')!, settings, T, f3),
      higher: capacity(mkSpec('higher')!, settings, T, f3),
    });
    res.capacity = { T12: capAt(12), T18: capAt(18) };
  } else if (def.class === 'infrastructure') {
    res.capacity = { T12: { none: null, conservative: null, moderate: null, higher: null }, T18: { none: null, conservative: null, moderate: null, higher: null } };
  }
  res.capacity_bound_by = bound;
  res.capacity_bound = Object.values(bound).some(Boolean);
  for (const id of [marginId, 'PERF2'].filter(Boolean) as string[]) if (!(id in res.inputs_used) && n(inputs, id) !== null) res.inputs_used[id] = n(inputs, id);
  void SCENARIOS; void enablementQuestionFor;
}
