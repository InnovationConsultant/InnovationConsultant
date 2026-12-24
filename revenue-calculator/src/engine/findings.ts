// Quantified and unquantified (foundational) findings, Section 7.
import type { Inputs, PackageResult, WorkflowState, Finding, Coverage, Answers } from './types';
import { type Config, assumption, packageDef } from './config';
import { applies } from './applicability';

/* eslint-disable @typescript-eslint/no-explicit-any */
const fmtInt = (x: number) => Math.round(x).toLocaleString('en-US');

export function manualWorkflows(config: Config, wfs: WorkflowState[]): WorkflowState[] {
  const ex: string[] = config.findings.manual_count_excludes_stages;
  return wfs.filter(w => w.derived_state === 'Manual' && !ex.includes(w.stage));
}

export function evaluateFindings(answers: Answers, inputs: Inputs, config: Config, wfs: WorkflowState[], pkgs: PackageResult[], coverage: Coverage): Finding[] {
  const F: Record<string, any> = Object.fromEntries(config.findings.findings.map((f: any) => [f.id, f]));
  const byId = new Map(wfs.map(w => [w.id, w]));
  const num = (id: string) => { const x = inputs.num[id]; return x && !x.unknown ? (x.value as number) : null; };
  const out: Finding[] = [];
  const mk = (id: string, text: string, extra: Partial<Finding> = {}): Finding => ({ id, title: F[id].title, text, build: [...F[id].build], ...extra });

  // F1 Front door
  const a15 = assumption(config, 'A15').values;
  const fd1 = byId.get('FD1');
  const fd1Weak = !fd1 || fd1.exists === 'missing' || fd1.exists === 'unknown';
  for (const b of inputs.branches) {
    const traffic = b === 'ecommerce' ? num('EC1') : num('EV6');
    const threshold = b === 'ecommerce' ? a15.sessions_per_month : a15.event_page_visits_per_event;
    const subs = b === 'ecommerce' ? num('EC9') : num('EV11');
    if (traffic !== null && traffic >= threshold && (fd1Weak || subs === null || subs === 0)) {
      const text = b === 'ecommerce'
        ? F.F1.template.replace('{sessions}', fmtInt(traffic))
        : F.F1.template_events.replace('{visits}', fmtInt(traffic));
      out.push(mk('F1', text));
      break;
    }
  }
  // F2 Identification
  const fd2 = byId.get('FD2');
  if (fd2 && fd2.exists === 'missing' && applies('online_checkout', inputs, config, inputs.branches)) out.push(mk('F2', F.F2.template));
  // F3 Integration
  const d1 = answers.D1;
  if (typeof d1 === 'number' && d1 <= F.F3.max_score) out.push(mk('F3', F.F3.template));
  // F4 Visibility
  const d5 = answers.D5;
  if (coverage.unknown_count >= F.F4.unknown_min || (typeof d5 === 'number' && d5 <= F.F4.max_score)) {
    const verify = wfs.filter(w => w.derived_state === 'Unknown' || w.derived_state === 'Automated, unmeasured').map(w => w.id);
    out.push(mk('F4', F.F4.template, { workflows: verify }));
  }
  // F5 Data gaps: one per package that couldn't be sized for missing inputs
  for (const p of pkgs) {
    if (p.status === 'not_modeled' && p.reason_code === 'missing_inputs' && p.data_actions.length) {
      const inputsText = p.data_actions.map(d => d.label.toLowerCase()).join(' and ');
      out.push(mk('F5', F.F5.template.replace('{package}', p.name).replace('{input}', inputsText), { package: p.id }));
    }
  }
  // F6 Manual load
  const manual = manualWorkflows(config, wfs);
  if (manual.length >= F.F6.manual_min) out.push(mk('F6', F.F6.template.replace('{n}', String(manual.length)), { workflows: manual.map(w => w.id), build: manual.map(w => w.id) }));
  // F7 Recurring revenue (shown for P10 when R5 isn't N/A)
  const r5 = byId.get('R5');
  const p10 = pkgs.find(p => p.class === 'strategic');
  if (p10 && p10.status === 'strategic' && r5 && r5.exists !== 'not_applicable') out.push(mk('F7', F.F7.template, { package: p10.id }));
  // F8 No platform
  if (inputs.choice.A3 === 'none') out.push(mk('F8', F.F8.template));
  void packageDef;
  return out;
}
