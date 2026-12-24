// Normalize and validate raw answers into a typed Inputs object.
// Rule: an unknown input is never zero. It is {value: null, unknown: true}.
import type { Answers, Branch, Inputs, NumInput, RawNumber } from './types';
import { type Config, numberQuestions, assumption, questionDef } from './config';

const unknownNum = (): NumInput => ({ value: null, unknown: true });

export function toNum(raw: RawNumber | unknown): NumInput {
  if (raw === 'unknown' || raw === null || raw === undefined || raw === '') return unknownNum();
  const n = typeof raw === 'number' ? raw : Number(String(raw).replace(/[,$%\s]/g, ''));
  if (!Number.isFinite(n)) return unknownNum();
  return { value: n, unknown: false };
}

export function branchesOf(answers: Answers): { primary: Branch; secondary: Branch | null; branches: Branch[] } {
  const a1 = answers.A1;
  const primary: Branch = a1 === 'both' ? (answers.A1_primary || 'ecommerce') : (a1 === 'events' ? 'events' : 'ecommerce');
  const other: Branch = primary === 'ecommerce' ? 'events' : 'ecommerce';
  const secondary = a1 === 'both' ? other : null;
  const branches: Branch[] = [primary];
  if (secondary && answers.secondary_answered) branches.push(secondary);
  return { primary, secondary, branches };
}

export function normalizeInputs(answers: Answers, config: Config): Inputs {
  const { primary, secondary, branches } = branchesOf(answers);
  const pctFields: string[] = config.questionnaire.percent_fields;
  const num: Record<string, NumInput> = {};
  for (const q of numberQuestions(config)) {
    let raw = answers[q.id];
    if ((raw === undefined || raw === null) && q.default !== undefined && q.allow_unknown === false) raw = q.default;
    const n = toNum(raw as RawNumber);
    num[q.id] = n;
  }
  // Percent fields stored as decimals. EC7 may be entered as a count.
  for (const id of pctFields) {
    const n = num[id];
    if (!n || n.unknown || n.value === null) continue;
    if (id === 'EC7' && answers.EC7_mode === 'count') {
      const ec6 = num.EC6;
      num[id] = ec6 && !ec6.unknown && ec6.value ? { value: n.value / ec6.value, unknown: false } : unknownNum();
    } else {
      num[id] = { value: n.value / 100, unknown: false };
    }
  }
  const choice: Record<string, string | null> = {};
  for (const [k, v] of Object.entries(answers)) {
    if (typeof v === 'string' && !(k in num)) choice[k] = v;
    else if ((typeof v === 'number' || v === 'unsure') && /^D\d$/.test(k)) choice[k] = String(v);
  }
  const v = (id: string) => num[id];
  const known = (n?: NumInput) => !!n && !n.unknown && n.value !== null;
  const open_seats_per_event: NumInput = known(v('EV2')) && known(v('EV3'))
    ? { value: Math.max(0, (v('EV2').value as number) - (v('EV3').value as number)), unknown: false } : unknownNum();
  const current_cvr: NumInput = known(v('EC1')) && known(v('EC2')) && (v('EC1').value as number) > 0
    ? { value: (v('EC2').value as number) / (v('EC1').value as number), unknown: false } : unknownNum();
  const EV9_rate: NumInput = known(v('EV8')) && known(v('EV9')) && (v('EV8').value as number) > 0
    ? { value: (v('EV9').value as number) / (v('EV8').value as number), unknown: false } : unknownNum();
  return { primary, secondary, branches, num, choice, derived: { open_seats_per_event, current_cvr, EV9_rate } };
}

export interface ValidationIssue { id: string; fields: string[]; message: string; level: 'error' | 'warning' | 'prompt' }

/**
 * Validate the answers for a set of visible fields (pass undefined for all).
 * Errors block progress. Warnings and prompts never block.
 */
export function validateAnswers(answers: Answers, config: Config, visible?: string[]): ValidationIssue[] {
  const rules = config.questionnaire.validation;
  const issues: ValidationIssue[] = [];
  const isVisible = (f: string) => !visible || visible.includes(f);
  const raw = (id: string): number | null => {
    const n = toNum(answers[id] as RawNumber);
    return n.unknown ? null : n.value;
  };
  const thresholds = assumption(config, 'A16').values;
  const ref = (r: string) => thresholds[r.split('.')[1]];
  for (const r of rules.hard) {
    if (r.rule === 'lte' || r.rule === 'lte_count') {
      if (r.rule === 'lte_count' && answers.EC7_mode !== 'count') continue;
      if (!isVisible(r.a) && !isVisible(r.b)) continue;
      const a = raw(r.a), b = raw(r.b);
      if (a !== null && b !== null && a > b) issues.push({ id: r.id, fields: [r.a, r.b], message: r.message, level: 'error' });
    } else if (r.rule === 'gt0') {
      for (const f of r.fields) if (isVisible(f)) { const a = raw(f); if (a !== null && a <= 0) issues.push({ id: r.id, fields: [f], message: r.message, level: 'error' }); }
    } else if (r.rule === 'range') {
      for (const f of r.fields) {
        if (!isVisible(f)) continue;
        if (r.only_mode && (answers.EC7_mode || 'pct') !== r.only_mode) continue;
        const a = raw(f);
        if (a === null) continue;
        if ((r.min !== null && a < r.min) || (r.max !== null && r.max !== undefined && a > r.max)) {
          // A value below 1 in a percent field is a normalization prompt, not an error.
          const isPct = config.questionnaire.percent_fields.includes(f) && !(f === 'EC7' && answers.EC7_mode === 'count');
          if (isPct && a > 0 && a < rules.percent_normalize.below) continue;
          issues.push({ id: r.id, fields: [f], message: r.message, level: 'error' });
        }
      }
    } else if (r.rule === 'gte0') {
      for (const f of r.fields) if (isVisible(f)) { const a = raw(f); if (a !== null && a < 0) issues.push({ id: r.id, fields: [f], message: r.message, level: 'error' }); }
    }
  }
  for (const r of rules.warn) {
    if (r.rule === 'ratio_gt') {
      if (!isVisible(r.a) && !isVisible(r.b)) continue;
      const a = raw(r.a), b = raw(r.b);
      if (a !== null && b !== null && b > 0 && a / b > ref(r.threshold_ref)) issues.push({ id: r.id, fields: [r.a, r.b], message: r.message, level: 'warning' });
    } else if (r.rule === 'value_gt') {
      for (const f of r.fields) if (isVisible(f)) { const a = raw(f); if (a !== null && a > ref(r.threshold_ref)) issues.push({ id: r.id, fields: [f], message: r.message, level: 'warning' }); }
    } else if (r.rule === 'lt') {
      if (!isVisible(r.a)) continue;
      const a = raw(r.a), b = raw(r.b);
      if (a !== null && b !== null && a < b) issues.push({ id: r.id, fields: [r.a, r.b], message: r.message, level: 'warning' });
    }
  }
  for (const f of config.questionnaire.percent_fields as string[]) {
    if (!isVisible(f)) continue;
    if (f === 'EC7' && answers.EC7_mode === 'count') continue;
    const a = raw(f);
    if (a !== null && a > 0 && a < rules.percent_normalize.below) {
      const pct = +(a * 100).toFixed(4);
      issues.push({ id: 'percent_normalize', fields: [f], message: rules.percent_normalize.message.replace('{pct}', String(pct)), level: 'prompt' });
    }
  }
  return issues;
}

export const hasBlockingErrors = (issues: ValidationIssue[]) => issues.some(i => i.level === 'error');

export function inputLabel(config: Config, id: string): string {
  const q = questionDef(config, id);
  return q ? q.label : id;
}
