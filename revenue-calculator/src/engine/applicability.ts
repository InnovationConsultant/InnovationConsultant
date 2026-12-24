// Evaluate applies_when expressions (defined in library config) against inputs.
import type { Branch, Inputs } from './types';
import type { Config } from './config';

/* eslint-disable @typescript-eslint/no-explicit-any */
function evalRule(rule: any, inputs: Inputs, branch: Branch | null): boolean {
  switch (rule.rule) {
    case 'always_true': return true;
    case 'answer_in': return rule.values.includes(inputs.choice[rule.question] ?? null);
    case 'answer_not_in': {
      const v = inputs.choice[rule.question];
      return v === undefined || v === null ? true : !rule.values.includes(v);
    }
    case 'number_gt': {
      const n = inputs.num[rule.question];
      return !!n && !n.unknown && (n.value as number) > rule.value;
    }
    case 'by_branch': {
      const bs = branch ? [branch] : inputs.branches;
      return bs.some(b => rule[b] ? evalRule(rule[b], inputs, b) : false);
    }
    default: throw new Error(`Unknown applicability rule ${rule.rule}`);
  }
}

/** True when the expression holds for any of the branches the workflow serves. */
export function applies(expr: string, inputs: Inputs, config: Config, models: Branch[]): boolean {
  const rule = config.library.applicability[expr];
  if (!rule) throw new Error(`Unknown applies_when expression ${expr}`);
  const relevant = inputs.branches.filter(b => models.includes(b));
  if (rule.rule === 'by_branch') return relevant.some(b => evalRule(rule, inputs, b));
  return evalRule(rule, inputs, relevant[0] ?? null);
}

export function isOptional(expr: string, config: Config): boolean {
  return !!config.library.applicability[expr]?.optional;
}
