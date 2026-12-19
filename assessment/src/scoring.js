// Pure scoring module. No DOM, no side effects.
// Rules are fixed by the assessment brief (section 4, 6 and 8): change only with sign-off.

import { QUESTIONS, NOT_SURE, ONE_SYSTEM, MATURITY_BANDS, PILLAR_BY_KEY, answerLabel } from './content.js';

export const PILLAR_KEYS = ['strategy', 'revenue', 'systems', 'operations'];

/** Tie-break order for priority / secondary (lowest pillar wins ties in this order). */
export const PRIORITY_TIE_ORDER = ['revenue', 'systems', 'operations', 'strategy'];
/** Tie-break order for strongest pillar: the reverse of the priority order. */
export const STRONGEST_TIE_ORDER = [...PRIORITY_TIE_ORDER].reverse();

export const VISIBILITY_THRESHOLD = 4;

export function maturityFor(score) {
  const band = MATURITY_BANDS.find((b) => score >= b.min && score <= b.max);
  if (!band) throw new RangeError(`Score out of range: ${score}`);
  return band.name;
}

/** Points for one stored answer value, or null when the question is not counted. */
export function pointsFor(question, value) {
  if (value === ONE_SYSTEM) {
    if (!question.allowOneSystem) throw new Error(`"${ONE_SYSTEM}" is only valid for D1, got it for ${question.id}`);
    return null;
  }
  if (value === NOT_SURE) return 0;
  if (Number.isInteger(value) && value >= 0 && value <= 3) return value;
  throw new Error(`Invalid answer for ${question.id}: ${JSON.stringify(value)}`);
}

/**
 * Score a full set of answers.
 * @param {Record<string, number|'NS'|'ONE'>} answers keyed by question id (S1…O4)
 */
export function scoreAssessment(answers) {
  const points = Object.fromEntries(PILLAR_KEYS.map((k) => [k, 0]));
  const counted = Object.fromEntries(PILLAR_KEYS.map((k) => [k, 0]));
  let notSureCount = 0;

  for (const q of QUESTIONS) {
    if (!(q.id in answers) || answers[q.id] === undefined || answers[q.id] === null) {
      throw new Error(`Missing answer for ${q.id}`);
    }
    const value = answers[q.id];
    if (value === NOT_SURE) notSureCount += 1;
    const p = pointsFor(q, value);
    if (p === null) continue; // excluded (D1 "We use one main system")
    points[q.pillar] += p;
    counted[q.pillar] += 1;
  }

  const pillars = {};
  for (const k of PILLAR_KEYS) {
    pillars[k] = Math.round((points[k] / (3 * counted[k])) * 100);
  }

  const overall = Math.round(PILLAR_KEYS.reduce((sum, k) => sum + pillars[k], 0) / PILLAR_KEYS.length);

  const ascending = [...PRIORITY_TIE_ORDER].sort((a, b) => pillars[a] - pillars[b]
    || PRIORITY_TIE_ORDER.indexOf(a) - PRIORITY_TIE_ORDER.indexOf(b));
  const strongest = [...STRONGEST_TIE_ORDER].sort((a, b) => pillars[b] - pillars[a]
    || STRONGEST_TIE_ORDER.indexOf(a) - STRONGEST_TIE_ORDER.indexOf(b))[0];

  return {
    pillars,
    overall,
    maturity: maturityFor(overall),
    pillarMaturity: Object.fromEntries(PILLAR_KEYS.map((k) => [k, maturityFor(pillars[k])])),
    priority: ascending[0],
    secondary: ascending[1],
    strongest,
    notSureCount,
    visibilityFlag: notSureCount >= VISIBILITY_THRESHOLD,
    counted,
  };
}

// ---- Qualification-derived fields --------------------------------------

const ENTERPRISE_ORG_TYPES = ['Enterprise / multi-location', 'Higher education', 'Government'];

export function deriveComplexity({ org_type, team_size }) {
  if (team_size === '250+' || ENTERPRISE_ORG_TYPES.includes(org_type)) return 'Enterprise';
  if (team_size === 'Just me') return 'Solo';
  if (team_size === '2–10') return 'Small';
  if (team_size === '11–50' || team_size === '51–250') return 'Mid';
  throw new Error(`Unknown team size: ${team_size}`);
}

export function deriveReadiness({ timeline, budget }) {
  if (timeline === 'Just exploring' || budget === 'Not yet') return 'Exploring';
  if (timeline === 'Now' && (budget === 'Yes' || budget === 'Planning for it')) return 'Ready';
  return 'Evaluating';
}

/** Internal pathway (sent to CRM, never shown). First matching rule wins. */
export function derivePathway({ readiness, complexity, result }) {
  const scores = PILLAR_KEYS.map((k) => result.pillars[k]);
  if (readiness === 'Exploring') return 'Nurture';
  if (complexity === 'Enterprise' || scores.filter((s) => s < 40).length >= 2 || result.visibilityFlag) {
    return 'Comprehensive Diagnostic';
  }
  if ((complexity === 'Solo' || complexity === 'Small') && (result.maturity === 'Foundational' || result.maturity === 'Developing')) {
    return 'Foundation';
  }
  if ((complexity === 'Small' || complexity === 'Mid') && result.maturity === 'Established') return 'Build-Out';
  if (scores.every((s) => s >= 80)) return 'Optimization';
  return 'Comprehensive Diagnostic';
}

/** Everything derived from one completed assessment. */
export function evaluate(answers, qual) {
  const result = scoreAssessment(answers);
  const complexity = deriveComplexity(qual);
  const readiness = deriveReadiness(qual);
  const pathway = derivePathway({ readiness, complexity, result });
  return { ...result, complexity, readiness, pathway };
}

/** JSON payload for the Zapier webhook (shape fixed by the brief, section 10). */
export function buildPayload({ answers, qual, contact, consent, evaluation, resultsUrl = '', submittedAt = new Date() }) {
  const answerOut = {};
  for (const q of QUESTIONS) {
    const v = answers[q.id];
    answerOut[q.id] = { label: answerLabel(q.id, v), points: pointsFor(q, v) };
  }
  const e = evaluation;
  return {
    submitted_at: submittedAt.toISOString(),
    consent: Boolean(consent),
    contact: {
      first_name: contact.first_name, last_name: contact.last_name, email: contact.email,
      organization: contact.organization, role: contact.role,
    },
    qual: {
      org_type: qual.org_type, team_size: qual.team_size, scope: qual.scope,
      platforms: [...(qual.platforms || [])], timeline: qual.timeline, budget: qual.budget,
      note: qual.note || '',
    },
    answers: answerOut,
    scores: { overall: e.overall, ...e.pillars },
    maturity: e.maturity,
    priority: pillarName(e.priority),
    priority_2: pillarName(e.secondary),
    strongest: pillarName(e.strongest),
    not_sure_count: e.notSureCount,
    visibility_flag: e.visibilityFlag,
    complexity: e.complexity,
    readiness: e.readiness,
    pathway: e.pathway,
    // Extra field, not in the brief's shape: Zapier flattens nested JSON, so
    // this gives Airtable the raw answers as one JSON string.
    answers_json: JSON.stringify(answerOut),
    // Extra field: personal link that reopens these results (and the PDF button).
    results_url: resultsUrl,
  };
}

export const pillarName = (key) => PILLAR_BY_KEY[key].name;
