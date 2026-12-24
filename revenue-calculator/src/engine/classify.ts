// Workflow classification: four dimensions per workflow, derived display state,
// and the four coverage metrics (never merged).
import type { Answers, Coverage, DerivedState, Inputs, Pair, WorkflowState } from './types';
import { type Config, assumption } from './config';
import { applies } from './applicability';

/* eslint-disable @typescript-eslint/no-explicit-any */
export function enablementQuestionFor(config: Config, workflowId: string): any {
  return config.questionnaire.modules.D.find((d: any) => d.workflow === workflowId);
}

export function deriveState(w: Pick<WorkflowState, 'exists' | 'mode' | 'measured' | 'effectiveness'>): DerivedState {
  if (w.exists === 'not_applicable') return 'Not applicable';
  if (w.exists === 'unknown') return 'Unknown';
  if (w.exists === 'missing') return 'Missing';
  if (w.effectiveness === 'effective') return 'Effective';
  if (w.effectiveness === 'underperforming') return 'Underperforming';
  if (w.measured === true) return 'Measured';
  if (w.mode === 'manual') return 'Manual';
  return 'Automated, unmeasured';
}

/**
 * Classify every library workflow that serves an active branch.
 * part = 1: no inventory yet; Part One assumes related workflows are not in place.
 */
export function classifyWorkflows(answers: Answers, inputs: Inputs, config: Config, part: 1 | 2): WorkflowState[] {
  const inv = answers.inventory || {};
  const tracked = new Set(answers.tracked || []);
  const a1 = assumption(config, 'A1');
  const out: WorkflowState[] = [];
  for (const def of config.library.workflows) {
    if (def.status !== 'active') continue;
    if (!def.models.some((m: string) => inputs.branches.includes(m as any))) continue;
    const w: WorkflowState = {
      id: def.id, name: def.name, plain_name: def.plain_name, stage: def.stage, effort: def.effort,
      exists: 'missing', mode: null, measured: null, effectiveness: 'not_evaluated', observed: null,
      derived_state: 'Missing',
    };
    if (!applies(def.applies_when, inputs, config, def.models)) {
      w.exists = 'not_applicable';
    } else if (part === 1) {
      w.exists = 'missing';
    } else if (def.stage === 'enablement') {
      const q = enablementQuestionFor(config, def.id);
      const s = q ? (answers as any)[q.id] : undefined;
      if (s === 'unsure' || s === undefined || s === null) w.exists = 'unknown';
      else if (s === 0) w.exists = 'missing';
      else {
        w.exists = 'exists';
        w.mode = s === 1 ? 'manual' : 'automated';
        if (s === 2) w.gaps_noted = true;
      }
      // Only D5 sets measured (for E5).
      if (def.id === 'E5' && w.exists === 'exists') w.measured = (s as number) >= 2;
    } else {
      const a = inv[def.id];
      if (a === 'na') w.exists = 'not_applicable';
      else if (a === 'missing') w.exists = 'missing';
      else if (a === 'manual' || a === 'automated') { w.exists = 'exists'; w.mode = a; w.measured = tracked.has(def.id); }
      else w.exists = 'unknown';
    }
    // Effectiveness (v1: evaluable workflows with a comparison assumption, i.e. C1).
    if (part === 2 && def.evaluable && def.comparison_assumption) {
      const comp = def.comparison_assumption === a1.id ? a1 : assumption(config, def.comparison_assumption);
      const p1 = inputs.num.PERF1, p2 = inputs.num.PERF2;
      if (w.exists === 'exists' && w.measured === true && p1 && !p1.unknown && (p1.value as number) > 0 && p2 && !p2.unknown) {
        w.observed = (p2.value as number) / (p1.value as number);
        if (comp.verified === true) {
          w.effectiveness = w.observed >= comp.values.conservative ? 'effective' : 'underperforming';
        }
      }
    }
    w.derived_state = deriveState(w);
    out.push(w);
  }
  return out;
}

export function computeCoverage(workflows: WorkflowState[], projectedIds: Set<string> = new Set(), verifyIds: Set<string> = new Set()): Coverage {
  const applicable = workflows.filter(w => w.exists !== 'not_applicable');
  const existing = applicable.filter(w => w.exists === 'exists');
  const automated = applicable.filter(w => w.exists === 'exists' && w.mode === 'automated');
  const measured = existing.filter(w => w.measured === true);
  const effective = applicable.filter(w => w.effectiveness === 'effective');
  const evaluated = applicable.filter(w => w.effectiveness !== 'not_evaluated');
  const projExists = applicable.filter(w => w.exists === 'exists' || projectedIds.has(w.id));
  const projAuto = applicable.filter(w => (w.exists === 'exists' && w.mode === 'automated') || projectedIds.has(w.id));
  const projMeasured = projExists.filter(w => w.measured === true || verifyIds.has(w.id) || (w.id === 'E5' && projectedIds.has(w.id)));
  const p = (n: number, d: number): Pair => [n, d];
  return {
    existence: p(existing.length, applicable.length),
    automation: p(automated.length, applicable.length),
    measurement: p(measured.length, existing.length),
    effectiveness: p(effective.length, evaluated.length),
    unknown_count: applicable.filter(w => w.exists === 'unknown').length,
    projected_existence: p(projExists.length, applicable.length),
    projected_automation: p(projAuto.length, applicable.length),
    projected_measurement: p(projMeasured.length, projExists.length),
  };
}
