// Build list: rule-based ordering, no numeric scores (Section 8).
import type { BuildItem, Finding, PackageResult, WorkflowState, Headline } from './types';
import { type Config, packageDef, workflowDef } from './config';

/* eslint-disable @typescript-eslint/no-explicit-any */
export function buildList(config: Config, wfs: WorkflowState[], pkgs: PackageResult[], findings: Finding[], headline: Headline): BuildItem[] {
  const B = config.findings.buildlist;
  const byId = new Map(wfs.map(w => [w.id, w]));
  const items: BuildItem[] = [];
  const index = new Map<string, BuildItem>();
  const activePkgIds = new Set(pkgs.filter(p => p.status !== 'dropped').map(p => p.id));
  const pkgName = (id: string) => pkgs.find(p => p.id === id)?.name ?? id;
  const actionFor = (w: WorkflowState) => {
    const t = config.library.stage_actions[w.stage]?.[w.derived_state] ?? '';
    return t.replace('{plain_name}', w.plain_name.charAt(0).toLowerCase() + w.plain_name.slice(1));
  };
  const add = (id: string, tier: BuildItem['tier'], kind: BuildItem['kind'], reason: string, pkg?: string) => {
    const w = byId.get(id);
    if (!w || w.exists === 'not_applicable' || w.derived_state === 'Effective') return;
    const existing = index.get(id);
    if (existing) { if (pkg && !existing.packages.includes(pkg)) existing.packages.push(pkg); return; }
    const def = workflowDef(config, id);
    const pk = new Set<string>();
    if (pkg) pk.add(pkg);
    for (const p of def.packages as string[]) if (activePkgIds.has(p)) pk.add(p);
    const item: BuildItem = {
      rank: 0, workflow_id: id, plain_name: w.plain_name, state: w.derived_state,
      action: kind === 'verify' ? B.verify_action.replace('{plain_name}', w.plain_name.charAt(0).toLowerCase() + w.plain_name.slice(1)) : actionFor(w),
      reason, depends_on: [...def.depends_on], packages: [...pk], effort: w.effort, tier, kind,
      timing: B.timing[String(tier)],
    };
    index.set(id, item); items.push(item);
  };
  const stateRank = (w: WorkflowState) => B.state_order.indexOf(w.derived_state);
  const effortRank = (w: WorkflowState) => B.effort_order.indexOf(w.effort);
  const excluded = new Set<string>(B.package_tiers_exclude_stages);
  const packageWorkflows = (pkgId: string): WorkflowState[] => {
    const def = packageDef(config, pkgId);
    const list: string[] = def.supporting;
    return list.map(id => byId.get(id)).filter((w): w is WorkflowState => !!w)
      .filter(w => !excluded.has(w.stage) && stateRank(w) >= 0)
      .sort((a, b) => stateRank(a) - stateRank(b) || effortRank(a) - effortRank(b) || list.indexOf(a.id) - list.indexOf(b.id));
  };

  // Tier 0: foundational findings
  const tier0: string[] = config.findings.tier0_findings;
  for (const fid of tier0) {
    const f = findings.find(x => x.id === fid);
    if (!f) continue;
    for (const id of f.build) add(id, 0, 'foundational', B.reasons.tier0.replace('{finding}', f.title.toLowerCase()));
  }
  const modeled = pkgs.filter(p => p.status === 'modeled');
  const headPkg = headline.type === 'package' ? pkgs.find(p => p.id === headline.id) : undefined;
  // Tier 1: headline package's unmet hard gates
  if (headPkg) for (const g of headPkg.unmet_gates) add(g, 1, 'dependency', B.reasons.gate.replace('{package}', headPkg.name), headPkg.id);
  // Tier 1: quick wins
  const byRevenue = [...modeled].sort((a, b) => (b.revenue?.moderate ?? 0) - (a.revenue?.moderate ?? 0));
  for (const p of byRevenue) {
    if (p.unmet_gates.length) continue;
    const def = packageDef(config, p.id);
    for (const cid of def.core as string[]) {
      const w = byId.get(cid);
      if (w && (w.derived_state === 'Missing' || w.derived_state === 'Manual') && w.effort === 'low') add(cid, 1, 'quick_win', B.reasons.quick_win.replace('{package}', p.name), p.id);
    }
  }
  // Tier 2: headline package workflows
  if (headPkg) for (const w of packageWorkflows(headPkg.id)) add(w.id, 2, 'headline', B.reasons.headline.replace('{package}', headPkg.name), headPkg.id);
  // Tier 3: other modeled packages (configured classes), by moderate revenue, dependencies first
  for (const p of byRevenue) {
    if (headPkg && p.id === headPkg.id) continue;
    if (!B.tier3_classes.includes(p.class)) continue;
    for (const g of p.unmet_gates) add(g, 3, 'dependency', B.reasons.gate.replace('{package}', p.name), p.id);
    for (const w of packageWorkflows(p.id)) add(w.id, 3, 'package', B.reasons.tier3.replace('{package}', p.name), p.id);
  }
  // Tier 4: measurement + verify actions
  const m = byId.get(B.measurement_workflow);
  if (m && m.derived_state !== 'Measured') add(m.id, 4, 'measurement', B.reasons.measurement);
  const vEx = new Set<string>(B.verify_excludes_stages);
  for (const w of wfs) if (B.verify_states.includes(w.derived_state) && !vEx.has(w.stage)) add(w.id, 4, 'verify', B.reasons.verify);

  items.sort((a, b) => a.tier - b.tier);
  items.forEach((it, i) => { it.rank = i + 1; });
  void pkgName;
  return items;
}
