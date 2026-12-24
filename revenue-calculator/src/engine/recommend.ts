// Recommendation: solution, financial outlook, readiness, next action (Section 9).
// The financial outlook never removes or replaces the infrastructure solution.
import type { Answers, BuildItem, Coverage, Headline, Inputs, Outlook, PackageResult, Recommendation, WorkflowState } from './types';
import { type Config, packageDef, questionDef } from './config';
import { manualWorkflows } from './findings';

/* eslint-disable @typescript-eslint/no-explicit-any */
export function complexityTier(config: Config, answers: Answers, inputs: Inputs, wfs: WorkflowState[], pkgs: PackageResult[], coverage: Coverage): { tier: Recommendation['complexity_tier']; signals: string[] } {
  const C = config.services.complexity;
  const a = answers as any;
  const signals: string[] = [];
  const notSure = (C.not_sure_questions as string[]).filter(q => a[q] === 'unsure').length;
  if (notSure >= C.unclear_not_sure_min) return { tier: 'unclear', signals: ['not_sure'] };
  const inList = (q: string, vals: string[]) => vals.includes(String(a[q] ?? inputs.choice[q] ?? ''));
  if (inList('A2', C.high.A2)) signals.push('custom_legacy');
  if (inList('G3', C.high.G3)) signals.push('no_connector');
  if (inList('G2', C.high.G2)) signals.push('many_databases');
  if (signals.length) return { tier: 'high', signals };
  if (inList('G2', C.moderate.G2)) signals.push('two_databases');
  if (inList('G1', C.moderate.G1)) signals.push('multi_channel');
  if (inList('G4', C.moderate.G4)) signals.push('messy_data');
  const autoRatio = coverage.automation[1] ? coverage.automation[0] / coverage.automation[1] : 0;
  const coreIds = new Set<string>(pkgs.flatMap(p => packageDef(config, p.id).core as string[]));
  const rebuild = wfs.filter(w => coreIds.has(w.id) && (w.derived_state === 'Underperforming' || w.derived_state === 'Automated, unmeasured')).length;
  if (autoRatio >= C.moderate.automation_coverage_min && rebuild >= C.moderate.rebuild_core_min) signals.push('rebuild');
  if (signals.length) return { tier: 'moderate', signals };
  return { tier: 'low', signals };
}

export function selectCapacityPackage(pkgs: PackageResult[], T: number): PackageResult | null {
  const key = (T === 18 ? 'T18' : 'T12') as 'T12' | 'T18';
  const c = pkgs.filter(p => p.status === 'modeled' && p.class === 'infrastructure' && p.capacity && p.capacity[key].moderate !== null);
  if (!c.length) return null;
  return c.reduce((best, p) => ((p.capacity![key].moderate as number) > (best.capacity![key].moderate as number) ? p : best));
}

export function outlookBand(solutionPrice: number | null, isDiagnostic: boolean, cap: PackageResult | null, T: number): Outlook {
  if (isDiagnostic) return 'not_applicable';
  const key = (T === 18 ? 'T18' : 'T12') as 'T12' | 'T18';
  if (!cap || !cap.capacity || cap.capacity[key].moderate === null || solutionPrice === null) return 'not_calculable';
  const c = cap.capacity[key].conservative as number, m = cap.capacity[key].moderate as number;
  if (c >= solutionPrice) return 'supported_conservative';
  if (m >= solutionPrice) return 'supported_moderate';
  return 'below_starting_price';
}

export function recommend(config: Config, answers: Answers, inputs: Inputs, wfs: WorkflowState[], pkgs: PackageResult[], coverage: Coverage, build: BuildItem[], headline: Headline, T: number, T_alt: number): Recommendation {
  const S = config.services;
  const a = answers as any;
  const { tier, signals } = complexityTier(config, answers, inputs, wfs, pkgs, coverage);
  const tier03 = build.filter(b => b.tier <= 3);
  let solution: string = S.solution_by_tier[tier];
  const reasons: string[] = signals.map(s => S.reason_templates[s]).filter(Boolean).map((t: string) => t.replace('{n}', ''));
  if (tier === 'low') {
    const perf = pkgs.find(p => p.class === 'performance' && p.status === 'modeled');
    const infraHead = headline.type === 'package' ? headline.moderate ?? 0 : 0;
    const perfLargest = !!perf && (perf.revenue?.moderate ?? 0) > infraHead;
    const effectiveCore = pkgs.some(p => p.status === 'optimize');
    if (!tier03.length && (perfLargest || effectiveCore)) { solution = 'optimization'; reasons.push(S.reason_templates.optimize); }
    if (a.G3 === 'yes') reasons.push(S.reason_templates.standard_connector);
  }
  if (tier === 'moderate' && signals.includes('rebuild')) {
    const coreIds = new Set<string>(pkgs.flatMap(p => packageDef(config, p.id).core as string[]));
    const n = wfs.filter(w => coreIds.has(w.id) && (w.derived_state === 'Underperforming' || w.derived_state === 'Automated, unmeasured')).length;
    const i = reasons.findIndex(r => r.includes('core workflows'));
    if (i >= 0) reasons[i] = S.reason_templates.rebuild.replace('{n}', String(n));
  }
  const t0 = build.filter(b => b.tier === 0);
  if (t0.length) reasons.push(S.reason_templates.tier0.replace('{items}', t0.map(b => b.plain_name.toLowerCase()).join(', ')));
  if (tier03.length) reasons.push(S.reason_templates.build_items.replace('{n}', String(tier03.length)).replace('{first}', tier03[0].plain_name.toLowerCase()));
  const solutionReasons = reasons.slice(0, 4);

  const svc = S.services[solution];
  const isDiagnostic = solution === 'diagnostic';
  const capPkg = selectCapacityPackage(pkgs, T);
  const outlook = outlookBand(svc.price, isDiagnostic, capPkg, T);
  const outlookAlt = outlookBand(svc.price, isDiagnostic, selectCapacityPackage(pkgs, T_alt), T_alt);

  // Readiness
  const R = S.readiness;
  let readiness: Recommendation['readiness'] = 'ready';
  if (R.not_ready.F1.includes(a.F1) || (R.not_ready.F2_and_F4.F2.includes(a.F2) && R.not_ready.F2_and_F4.F4.includes(a.F4))) readiness = 'not_ready';
  else if (t0.length || R.prereq.G4.includes(a.G4)) readiness = 'ready_with_prerequisites';

  // Next action (first match)
  let next: string;
  if (isDiagnostic || tier === 'high') next = 'book_diagnostic';
  else if (readiness === 'not_ready') next = 'join_workshop';
  else if (solution === 'optimization') next = 'book_strategy_session';
  else if (outlook === 'supported_conservative') next = 'book_scoping';
  else next = 'validate_business_case';
  const NA = S.next_actions[next];
  const nextText = NA.text.replace('{solution}', svc.name);
  let copy: string | null = null;
  if (next === 'validate_business_case') {
    const unknownInputs = pkgs.flatMap(p => p.data_actions.map(d => d.label.toLowerCase()));
    const basis = capPkg ? Object.keys(capPkg.inputs_used).filter(id => id !== 'PERF2').map(id => (questionDef(config, id)?.label ?? id).toLowerCase()) : [];
    const list = [...new Set([...unknownInputs, ...basis])];
    copy = NA.copy.replace('{inputs}', list.join(', '));
  }

  // Non-revenue value (qualitative, no dollars)
  const NR = S.non_revenue_value;
  const nrv: string[] = [];
  const manual = manualWorkflows(config, wfs).length;
  if (manual >= NR.manual_min) nrv.push(NR.text.manual.replace('{n}', String(manual)));
  const e1 = wfs.find(w => w.id === 'E1');
  if (e1 && e1.derived_state === 'Manual') nrv.push(NR.text.e1_manual);
  const e5 = wfs.find(w => w.id === 'E5');
  if (e5 && e5.exists !== 'not_applicable' && e5.measured !== true) nrv.push(NR.text.e5_unmeasured);
  if (coverage.unknown_count >= NR.unknown_min) nrv.push(NR.text.unknowns);
  if (NR.G4.includes(a.G4)) nrv.push(NR.text.clean_data);

  return {
    complexity_tier: tier,
    solution, solution_name: svc.name, solution_price: svc.price, solution_price_label: svc.price_label,
    solution_reasons: solutionReasons,
    outlook, outlook_text: S.outlook_text[outlook],
    outlook_by_T: { [`T${T}`]: outlook, [`T${T_alt}`]: outlookAlt },
    capacity_package: capPkg?.id ?? null,
    capacity_package_by_T: { [`T${T}`]: capPkg?.id ?? null, [`T${T_alt}`]: selectCapacityPackage(pkgs, T_alt)?.id ?? null },
    readiness, readiness_text: S.readiness_text[readiness],
    next_action: next, next_action_text: nextText, next_action_copy: copy,
    solution_note: next === 'join_workshop' ? NA.solution_note : null,
    non_revenue_value: nrv,
  };
}
