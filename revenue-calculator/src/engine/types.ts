// Shared types for the Revenue Infrastructure Calculator engine.
// The engine is pure: no DOM, no network, no clock except where passed in.

export type Branch = 'ecommerce' | 'events';
export type Scenario = 'conservative' | 'moderate' | 'higher';
export const SCENARIOS: Scenario[] = ['conservative', 'moderate', 'higher'];

export type RawNumber = number | 'unknown' | null | undefined;
export type InventoryAnswer = 'na' | 'missing' | 'manual' | 'automated' | 'unsure';
export type Score = 0 | 1 | 2 | 3 | 'unsure';

/** Raw answers as the UI stores them. Keys follow questionnaire IDs. */
export interface Answers {
  [key: string]: unknown;
  A1?: 'ecommerce' | 'events' | 'both';
  A1_primary?: Branch;
  /** True when a "Both" respondent also completed the second branch's Module B. */
  secondary_answered?: boolean;
  EC7_mode?: 'pct' | 'count';
  inventory?: Record<string, InventoryAnswer>;
  tracked?: string[];
}

export interface NumInput { value: number | null; unknown: boolean }

export interface Inputs {
  primary: Branch;
  secondary: Branch | null;
  branches: Branch[];
  num: Record<string, NumInput>;
  choice: Record<string, string | null>;
  derived: { open_seats_per_event: NumInput; current_cvr: NumInput; EV9_rate: NumInput };
}

export interface Overrides {
  /** "A3.moderate": 3 style keys, values in the assumption's stored unit. */
  assumptions?: Record<string, number>;
  T?: number;
  L?: number;
  R?: number;
}

export interface Settings { T: number; L: number; R: number; T_alt: number }

export type ExistsValue = 'not_applicable' | 'missing' | 'exists' | 'unknown';
export type DerivedState =
  | 'Not applicable' | 'Unknown' | 'Missing' | 'Effective' | 'Underperforming'
  | 'Measured' | 'Manual' | 'Automated, unmeasured';

export interface WorkflowState {
  id: string;
  name: string;
  plain_name: string;
  stage: string;
  effort: string;
  exists: ExistsValue;
  mode: 'manual' | 'automated' | null;
  measured: boolean | null;
  effectiveness: 'effective' | 'underperforming' | 'not_evaluated';
  observed: number | null;
  derived_state: DerivedState;
  gaps_noted?: boolean;
}

export type Pair = [number, number];
export interface Coverage {
  existence: Pair; automation: Pair; measurement: Pair; effectiveness: Pair;
  unknown_count: number;
  projected_existence: Pair; projected_automation: Pair; projected_measurement: Pair;
}

export type ScenarioValues = { none: number; conservative: number; moderate: number; higher: number };
export type NullableScenarioValues = { none: number | null; conservative: number | null; moderate: number | null; higher: number | null };

export type PackageStatus = 'modeled' | 'not_modeled' | 'measure_first' | 'optimize' | 'strategic' | 'dropped';

export interface DataAction { input: string; label: string; action: string }

export interface PackageResult {
  id: string;
  name: string;
  class: 'infrastructure' | 'performance' | 'strategic';
  branch: Branch | null;
  status: PackageStatus;
  basis: 'standard' | 'gap' | null;
  reason_code: string;
  reason: string;
  period_label_key: string;
  period_label: string;
  revenue: ScenarioValues | null;
  monthly: ScenarioValues | null;
  per_event: ScenarioValues | null;
  units: ScenarioValues | null;
  units_label: string | null;
  gross_profit: NullableScenarioValues | null;
  margin: number | null;
  capacity: { T12: NullableScenarioValues; T18: NullableScenarioValues } | null;
  capacity_bound: boolean;
  capacity_bound_by: Partial<Record<Scenario, boolean>>;
  unmet_gates: string[];
  data_actions: DataAction[];
  assumptions_used: string[];
  source_labels: { id: string; label: string }[];
  current_attributed_orders: number | null;
  inputs_used: Record<string, number | null>;
}

export interface Finding {
  id: string;
  title: string;
  text: string;
  build: string[];
  package?: string;
  workflows?: string[];
}

export interface BuildItem {
  rank: number;
  workflow_id: string;
  plain_name: string;
  state: DerivedState;
  action: string;
  reason: string;
  depends_on: string[];
  packages: string[];
  effort: string;
  tier: 0 | 1 | 2 | 3 | 4;
  kind: 'foundational' | 'dependency' | 'quick_win' | 'headline' | 'package' | 'measurement' | 'verify';
  timing: 'now' | 'next' | 'later' | 'alongside';
}

export type Outlook = 'supported_conservative' | 'supported_moderate' | 'below_starting_price' | 'not_calculable' | 'not_applicable';

export interface Recommendation {
  complexity_tier: 'unclear' | 'high' | 'moderate' | 'low';
  solution: string;
  solution_name: string;
  solution_price: number | null;
  solution_price_label: string;
  solution_reasons: string[];
  outlook: Outlook;
  outlook_text: string;
  outlook_by_T: Record<string, Outlook>;
  capacity_package: string | null;
  capacity_package_by_T: Record<string, string | null>;
  readiness: 'ready' | 'ready_with_prerequisites' | 'not_ready';
  readiness_text: string;
  next_action: string;
  next_action_text: string;
  next_action_copy: string | null;
  solution_note: string | null;
  non_revenue_value: string[];
}

export interface Headline {
  type: 'package' | 'finding';
  id: string;
  text: string;
  range_low: number | null;
  range_high: number | null;
  moderate: number | null;
  incremental_contribution: number | null;
  performance_note: string | null;
  preventing: string[];
}

export interface Result {
  versions: { assessment_version: string; library_version: string; assumptions_version: string; questionnaire_version: string };
  part: 1 | 2;
  settings: Settings;
  inputs: Inputs;
  workflows: WorkflowState[];
  coverage: Coverage;
  packages: PackageResult[];
  headline: Headline;
  findings: Finding[];
  build_list: BuildItem[];
  recommendation: Recommendation | null;
  assumptions_used: Record<string, AssumptionUsed>;
  assumption_overrides: Record<string, number>;
  enablement_scores: Record<string, number | 'unsure' | null>;
  data_actions: DataAction[];
  notes: { overlap: string; attributed: string; capacity_label: string };
}

export interface AssumptionUsed {
  conservative: number | null; moderate: number | null; higher: number | null;
  type: string; verified: boolean; label: string; source_label: string; adjusted: string[];
}
