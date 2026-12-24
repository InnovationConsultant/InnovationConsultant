// runAssessment(answers, config, overrides) → Result. Pure and deterministic.
import type { Answers, Headline, Overrides, PackageResult, Result, Finding, WorkflowState } from './types';
import { type Config, defaultConfig, ASSESSMENT_VERSION, packageDef, workflowDef } from './config';
import { normalizeInputs } from './inputs';
import { classifyWorkflows, computeCoverage } from './classify';
import { evaluatePackages } from './packages';
import { evaluateFindings } from './findings';
import { buildList } from './buildlist';
import { recommend } from './recommend';
import { settingsFrom, assumptionsUsed } from './rates';

export * from './types';
export { defaultConfig, cloneConfig } from './config';
export { validateAnswers, hasBlockingErrors, normalizeInputs } from './inputs';
export { buildPayload, buildPartialPayload } from './payload';
export { ramp, eventMonths, cashflow } from './cashflow';

/* eslint-disable @typescript-eslint/no-explicit-any */
export interface RunOptions { part?: 1 | 2 }

export function chooseHeadline(config: Config, pkgs: PackageResult[], findings: Finding[], wfs: WorkflowState[]): Headline {
  const FC = config.findings;
  const infra = pkgs.filter(p => p.status === 'modeled' && p.class === 'infrastructure' && p.revenue);
  const perf = pkgs.find(p => p.status === 'modeled' && p.class === 'performance' && p.revenue);
  const byId = new Map(wfs.map(w => [w.id, w]));
  if (infra.length) {
    const h = infra.reduce((best, p) => (p.revenue!.moderate > best.revenue!.moderate ? p : best));
    const preventing: string[] = [];
    for (const g of h.unmet_gates) {
      const w = byId.get(g);
      if (w) preventing.push(FC.preventing_text.gate.replace('{name}', w.plain_name).replace('{state}', w.derived_state.toLowerCase()));
    }
    for (const id of packageDef(config, h.id).core as string[]) {
      const w = byId.get(id);
      if (w && ['Missing', 'Unknown', 'Manual', 'Underperforming'].includes(w.derived_state)) preventing.push(FC.preventing_text.core.replace('{name}', w.plain_name).replace('{state}', w.derived_state.toLowerCase()));
    }
    const contribution = h.gross_profit && h.gross_profit.moderate !== null ? null : null;
    void contribution;
    return {
      type: 'package', id: h.id, text: h.name,
      range_low: h.revenue!.conservative, range_high: h.revenue!.higher, moderate: h.revenue!.moderate,
      incremental_contribution: null,
      performance_note: perf && perf.revenue!.moderate > h.revenue!.moderate ? FC.performance_note.replace('{package}', perf.name) : null,
      preventing,
    };
  }
  const rank: string[] = FC.headline_rank;
  const top = rank.map(id => findings.find(f => f.id === id)).find(Boolean) || findings.find(f => f.id === 'F5') || null;
  return {
    type: 'finding', id: top?.id ?? 'none', text: FC.headline_unpriced_text,
    range_low: null, range_high: null, moderate: null, incremental_contribution: null,
    performance_note: perf ? FC.performance_note.replace('{package}', perf.name) : null,
    preventing: top ? [top.text] : [],
  };
}

export function runAssessment(answers: Answers, config: Config = defaultConfig, overrides: Overrides = {}, opts: RunOptions = {}): Result {
  const part = opts.part ?? 2;
  const inputs = normalizeInputs(answers, config);
  const settings = settingsFrom(config, overrides);
  const workflows = classifyWorkflows(answers, inputs, config, part);
  const wfs = new Map(workflows.map(w => [w.id, w]));
  const packages = evaluatePackages({ config, inputs, wfs, overrides, settings, answers });
  const coverage0 = computeCoverage(workflows);
  const findings = part === 2 ? evaluateFindings(answers, inputs, config, workflows, packages, coverage0) : [];
  const headline = chooseHeadline(config, packages, findings, workflows);
  // Incremental contribution on the headline card only (tool cost is shared).
  if (headline.type === 'package') {
    const h = packages.find(p => p.id === headline.id)!;
    const f3 = inputs.num.F3 && !inputs.num.F3.unknown ? (inputs.num.F3.value as number) : 0;
    headline.incremental_contribution = h.gross_profit && h.gross_profit.moderate !== null ? (h.gross_profit.moderate as number) - f3 * 12 : null;
  }
  const build = part === 2 ? buildList(config, workflows, packages, findings, headline) : [];
  const projected = new Set(build.filter(b => b.kind !== 'verify').map(b => b.workflow_id));
  const verify = new Set(build.filter(b => b.kind === 'verify').map(b => b.workflow_id));
  const coverage = computeCoverage(workflows, projected, verify);
  const recommendation = part === 2 ? recommend(config, answers, inputs, workflows, packages, coverage, build, headline, settings.T, settings.T_alt) : null;
  const usedIds = [...new Set(packages.filter(p => p.status !== 'dropped').flatMap(p => p.assumptions_used))];
  const a = answers as any;
  const enablement_scores: Record<string, number | 'unsure' | null> = {};
  for (const d of config.questionnaire.modules.D) enablement_scores[d.id] = a[d.id] ?? null;
  const data_actions = packages.flatMap(p => p.data_actions);
  void workflowDef;
  return {
    versions: {
      assessment_version: ASSESSMENT_VERSION,
      library_version: config.library.library_version,
      assumptions_version: config.assumptions.assumptions_version,
      questionnaire_version: config.questionnaire.questionnaire_version,
    },
    part, settings, inputs, workflows, coverage, packages, headline, findings, build_list: build, recommendation,
    assumptions_used: assumptionsUsed(config, usedIds, overrides, inputs),
    assumption_overrides: { ...(overrides.assumptions || {}) },
    enablement_scores, data_actions,
    notes: { overlap: config.packages.overlap_note, attributed: config.packages.attributed_note, capacity_label: config.packages.capacity_label },
  };
}
