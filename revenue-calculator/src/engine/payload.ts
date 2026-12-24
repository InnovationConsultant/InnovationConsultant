// Webhook payload builder (payload_version ric-payload-1, Section 12.2).
// No totals across packages anywhere in the payload.
import type { Result } from './types';

/* eslint-disable @typescript-eslint/no-explicit-any */
export const PAYLOAD_VERSION = 'ric-payload-1';
export const MAX_PAYLOAD_CHARS = 100000;

export interface PayloadMeta {
  submission_id: string;
  started_at: string;
  submitted_at: string;
  time_on_form_sec: number;
  honeypot: string;
  source: Record<string, string>;
  contact: { first_name: string; email: string; business_name: string; consent_marketing: boolean; consent_text_version: string };
  answers: Record<string, unknown>;
}

function base(result: Result, meta: PayloadMeta, status: 'partial' | 'complete') {
  const a = meta.answers as any;
  const inputs: Record<string, { value: number | null; unknown: boolean }> = {};
  for (const [k, v] of Object.entries(result.inputs.num)) {
    if (result.inputs.branches.includes('ecommerce') && k.startsWith('EC')) inputs[k] = v;
    else if (result.inputs.branches.includes('events') && k.startsWith('EV')) inputs[k] = v;
  }
  if (a.EC7_mode) (inputs as any).EC7_mode = a.EC7_mode;
  if (a.EC10) (inputs as any).EC10 = a.EC10;
  if (a.EV1_type) (inputs as any).EV1_type = a.EV1_type;
  if (a.EV12) (inputs as any).EV12 = a.EV12;
  const assumptions_used: Record<string, any> = {};
  for (const [id, u] of Object.entries(result.assumptions_used)) {
    assumptions_used[id] = { conservative: u.conservative, moderate: u.moderate, higher: u.higher, type: u.type, verified: u.verified, source_label: u.source_label };
  }
  return {
    payload_version: PAYLOAD_VERSION,
    submission_id: meta.submission_id,
    assessment_type: 'revenue_infrastructure_calculator',
    ...result.versions,
    evaluator_type: 'self',
    status,
    part_completed: status === 'partial' ? 1 : 2,
    started_at: meta.started_at, submitted_at: meta.submitted_at,
    time_on_form_sec: Math.max(0, Math.round(meta.time_on_form_sec)), honeypot: meta.honeypot || '',
    source: meta.source,
    contact: meta.contact,
    profile: {
      revenue_model: result.inputs.primary,
      secondary_model: result.inputs.secondary && a.secondary_answered ? result.inputs.secondary : null,
      platform: a.A2 ?? null, email_platform: a.A3 ?? null, revenue_range: a.A4 ?? null, marketing_owner: a.A5 ?? null,
    },
    inputs,
    assumptions_used,
    assumption_overrides: result.assumption_overrides,
    settings: { T: result.settings.T, L: result.settings.L, R: result.settings.R },
    packages: result.packages.map(p => ({
      id: p.id, status: p.status, class: p.class, period_label: p.period_label_key,
      revenue: p.revenue, gross_profit: p.gross_profit, capacity: p.capacity,
      capacity_bound: p.capacity_bound, reason: p.reason, data_actions: p.data_actions,
    })),
    headline: { type: result.headline.type, id: result.headline.id, range_low: result.headline.range_low, range_high: result.headline.range_high, moderate: result.headline.moderate },
  };
}

export function buildPartialPayload(result: Result, meta: PayloadMeta) {
  return fit({ ...base(result, meta, 'partial'), foundational_findings: [] as any[] });
}

export function buildPayload(result: Result, meta: PayloadMeta) {
  const a = meta.answers as any;
  const rec = result.recommendation!;
  return fit({
    ...base(result, meta, 'complete'),
    inventory: result.workflows.map(w => ({ id: w.id, exists: w.exists, mode: w.mode, measured: w.measured, effectiveness: w.effectiveness, derived_state: w.derived_state })),
    enablement_scores: result.enablement_scores,
    performance: { PERF1: result.inputs.num.PERF1?.value ?? null, PERF2: result.inputs.num.PERF2?.value ?? null },
    complexity: { G1: a.G1 ?? null, G2: a.G2 ?? null, G3: a.G3 ?? null, G4: a.G4 ?? null, tier: rec.complexity_tier },
    timing: { F1: a.F1 ?? null, F2: a.F2 ?? null, F3: result.inputs.num.F3?.value ?? 0, F4: a.F4 ?? null },
    foundational_findings: result.findings.map(f => ({ id: f.id, text: f.text, ...(f.package ? { package: f.package } : {}) })),
    build_list: result.build_list.map(b => ({ rank: b.rank, workflow_id: b.workflow_id, tier: b.tier, timing: b.timing, packages: b.packages, reason: b.reason })),
    coverage: {
      existence: result.coverage.existence, automation: result.coverage.automation,
      measurement: result.coverage.measurement, effectiveness: result.coverage.effectiveness,
      unknown_count: result.coverage.unknown_count,
      projected_existence: result.coverage.projected_existence, projected_automation: result.coverage.projected_automation,
    },
    recommendation: {
      solution: rec.solution, solution_reasons: rec.solution_reasons, outlook: rec.outlook,
      capacity_package: rec.capacity_package, readiness: rec.readiness, next_action: rec.next_action,
      non_revenue_value: rec.non_revenue_value,
    },
  });
}

/** Keep the stringified payload under Airtable's long-text budget. Drops text fields first. */
function fit<T extends Record<string, any>>(p: T): T {
  if (JSON.stringify(p).length <= MAX_PAYLOAD_CHARS) return p;
  for (const u of Object.values(p.assumptions_used || {}) as any[]) delete u.source_label;
  if (JSON.stringify(p).length <= MAX_PAYLOAD_CHARS) return p;
  for (const pk of p.packages || []) { pk.reason = ''; for (const d of pk.data_actions || []) d.action = ''; }
  return p;
}
