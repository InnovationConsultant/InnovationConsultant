import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  scoreAssessment, maturityFor, deriveComplexity, deriveReadiness, derivePathway, evaluate, buildPayload,
} from '../src/scoring.js';
import { allAnswers, LOW_SCORER, HIGH_SCORER } from './fixtures.js';
import { encodeResults, decodeResults, resultsUrl, RESULTS_PARAM } from '../src/results-link.js';

const scores = (s, r, d, o) => ({ strategy: s, revenue: r, systems: d, operations: o });
// A minimal `result` for pathway tests.
const res = (pillars, { maturity, visibilityFlag = false } = {}) => {
  const overall = Math.round((pillars.strategy + pillars.revenue + pillars.systems + pillars.operations) / 4);
  return { pillars, overall, maturity: maturity ?? maturityFor(overall), visibilityFlag };
};

test('all zeros', () => {
  const r = scoreAssessment(allAnswers(0));
  assert.deepEqual(r.pillars, scores(0, 0, 0, 0));
  assert.equal(r.overall, 0);
  assert.equal(r.maturity, 'Foundational');
  assert.equal(r.notSureCount, 0);
  assert.equal(r.visibilityFlag, false);
  // all tied: priority order Revenue, Systems, Operations, Strategy
  assert.equal(r.priority, 'revenue');
  assert.equal(r.secondary, 'systems');
  // strongest uses the reverse order
  assert.equal(r.strongest, 'strategy');
});

test('all threes', () => {
  const r = scoreAssessment(allAnswers(3));
  assert.deepEqual(r.pillars, scores(100, 100, 100, 100));
  assert.equal(r.overall, 100);
  assert.equal(r.maturity, 'Advanced');
});

test('mixed answers', () => {
  const a = { ...allAnswers(0),
    S1: 3, S2: 2, S3: 1, S4: 0, // 6/12 = 50
    J1: 1, J2: 1, J3: 0, J4: 0, // 2/12 = 17 (16.67)
    D1: 3, D2: 3, D3: 2, D4: 2, // 10/12 = 83 (83.33)
    O1: 2, O2: 2, O3: 2, O4: 1, // 7/12 = 58 (58.33)
  };
  const r = scoreAssessment(a);
  assert.deepEqual(r.pillars, scores(50, 17, 83, 58));
  assert.equal(r.overall, 52); // (50+17+83+58)/4 = 52
  assert.equal(r.maturity, 'Developing');
  assert.equal(r.priority, 'revenue');
  assert.equal(r.secondary, 'strategy');
  assert.equal(r.strongest, 'systems');
  assert.equal(r.pillarMaturity.systems, 'Advanced');
});

test('overall rounds the average of rounded pillar scores', () => {
  // pillars 100, 100, 100, 92 (11/12) -> 98
  const r = scoreAssessment({ ...allAnswers(3), O4: 2 });
  assert.equal(r.pillars.operations, 92);
  assert.equal(r.overall, 98);
});

test('maturity band boundaries', () => {
  assert.equal(maturityFor(39), 'Foundational');
  assert.equal(maturityFor(40), 'Developing');
  assert.equal(maturityFor(59), 'Developing');
  assert.equal(maturityFor(60), 'Established');
  assert.equal(maturityFor(79), 'Established');
  assert.equal(maturityFor(80), 'Advanced');
  assert.equal(maturityFor(100), 'Advanced');
});

test('ties: priority and secondary follow Revenue, Systems, Operations, Strategy', () => {
  // strategy 0, operations 0 lowest; revenue/systems 100
  const a = { ...allAnswers(3), S1: 0, S2: 0, S3: 0, S4: 0, O1: 0, O2: 0, O3: 0, O4: 0 };
  const r = scoreAssessment(a);
  assert.equal(r.priority, 'operations');
  assert.equal(r.secondary, 'strategy');
  // strongest tie between revenue and systems -> reverse order prefers systems
  assert.equal(r.strongest, 'systems');
});

test('ties: three-way low tie', () => {
  const a = { ...allAnswers(1), S1: 3 }; // strategy higher; others tied at 33
  const r = scoreAssessment(a);
  assert.equal(r.priority, 'revenue');
  assert.equal(r.secondary, 'systems');
  assert.equal(r.strongest, 'strategy');
});

test('ties: strongest with all tied except one low pillar', () => {
  const a = { ...allAnswers(2), J1: 0 }; // revenue lower, others tied at 67
  const r = scoreAssessment(a);
  assert.equal(r.priority, 'revenue');
  assert.equal(r.secondary, 'systems');
  assert.equal(r.strongest, 'strategy');
});

test('D1 "We use one main system" is excluded from Systems', () => {
  const a = { ...allAnswers(3), D1: 'ONE', D2: 0 }; // systems = 6/9 = 67
  const r = scoreAssessment(a);
  assert.equal(r.counted.systems, 3);
  assert.equal(r.pillars.systems, 67);
  assert.equal(r.notSureCount, 0);
  // the same answers with D1 = 0 counted would give 6/12 = 50
  assert.equal(scoreAssessment({ ...a, D1: 0 }).pillars.systems, 50);
});

test('"We use one main system" is rejected for any question other than D1', () => {
  assert.throws(() => scoreAssessment({ ...allAnswers(1), D2: 'ONE' }));
});

test('"Not sure" scores 0, counts as answered, increments notSureCount', () => {
  const r = scoreAssessment({ ...allAnswers(3), S1: 'NS', J1: 'NS', D1: 'NS' });
  assert.equal(r.notSureCount, 3);
  assert.equal(r.visibilityFlag, false);
  assert.equal(r.pillars.strategy, 75); // 9/12
  assert.equal(r.counted.systems, 4);
});

test('4+ "Not sure" answers set the visibility flag', () => {
  const r = scoreAssessment({ ...allAnswers(3), S1: 'NS', J1: 'NS', D1: 'NS', O1: 'NS' });
  assert.equal(r.notSureCount, 4);
  assert.equal(r.visibilityFlag, true);
  const r6 = scoreAssessment({ ...allAnswers(2), S1: 'NS', S2: 'NS', J1: 'NS', J2: 'NS', D3: 'NS', O4: 'NS' });
  assert.equal(r6.notSureCount, 6);
  assert.equal(r6.visibilityFlag, true);
});

test('missing or invalid answers throw', () => {
  const a = allAnswers(1); delete a.O4;
  assert.throws(() => scoreAssessment(a), /Missing answer for O4/);
  assert.throws(() => scoreAssessment({ ...allAnswers(1), S1: 4 }), /Invalid answer/);
});

test('complexity', () => {
  assert.equal(deriveComplexity({ org_type: 'Small business', team_size: '250+' }), 'Enterprise');
  assert.equal(deriveComplexity({ org_type: 'Enterprise / multi-location', team_size: 'Just me' }), 'Enterprise');
  assert.equal(deriveComplexity({ org_type: 'Higher education', team_size: '2–10' }), 'Enterprise');
  assert.equal(deriveComplexity({ org_type: 'Government', team_size: '11–50' }), 'Enterprise');
  assert.equal(deriveComplexity({ org_type: 'Nonprofit', team_size: 'Just me' }), 'Solo');
  assert.equal(deriveComplexity({ org_type: 'K-12', team_size: '2–10' }), 'Small');
  assert.equal(deriveComplexity({ org_type: 'Other', team_size: '11–50' }), 'Mid');
  assert.equal(deriveComplexity({ org_type: 'Nonprofit', team_size: '51–250' }), 'Mid');
});

test('readiness', () => {
  assert.equal(deriveReadiness({ timeline: 'Just exploring', budget: 'Yes' }), 'Exploring');
  assert.equal(deriveReadiness({ timeline: 'Now', budget: 'Not yet' }), 'Exploring');
  assert.equal(deriveReadiness({ timeline: 'Now', budget: 'Yes' }), 'Ready');
  assert.equal(deriveReadiness({ timeline: 'Now', budget: 'Planning for it' }), 'Ready');
  assert.equal(deriveReadiness({ timeline: 'In the next 3–6 months', budget: 'Yes' }), 'Evaluating');
  assert.equal(deriveReadiness({ timeline: 'In the next 3–6 months', budget: 'Planning for it' }), 'Evaluating');
});

// ---- Pathway rules (first match wins) ----------------------------------

test('pathway rule 1: Exploring -> Nurture, even when later rules would match', () => {
  assert.equal(derivePathway({ readiness: 'Exploring', complexity: 'Enterprise', result: res(scores(10, 10, 10, 10), { visibilityFlag: true }) }), 'Nurture');
});

test('pathway rule 2: Enterprise -> Comprehensive Diagnostic', () => {
  assert.equal(derivePathway({ readiness: 'Ready', complexity: 'Enterprise', result: res(scores(90, 90, 90, 90)) }), 'Comprehensive Diagnostic');
});

test('pathway rule 2: two or more pillars under 40 -> Comprehensive Diagnostic', () => {
  // Small + Developing would otherwise be Foundation
  assert.equal(derivePathway({ readiness: 'Ready', complexity: 'Small', result: res(scores(39, 39, 90, 90)) }), 'Comprehensive Diagnostic');
  // exactly one under 40 does not trigger it
  assert.equal(derivePathway({ readiness: 'Ready', complexity: 'Small', result: res(scores(39, 40, 60, 60)) }), 'Foundation');
});

test('pathway rule 2: visibility flag -> Comprehensive Diagnostic', () => {
  assert.equal(derivePathway({ readiness: 'Evaluating', complexity: 'Mid', result: res(scores(70, 70, 70, 70), { visibilityFlag: true }) }), 'Comprehensive Diagnostic');
});

test('pathway rule 3: Solo/Small with Foundational/Developing -> Foundation', () => {
  assert.equal(derivePathway({ readiness: 'Ready', complexity: 'Solo', result: res(scores(50, 50, 50, 50)) }), 'Foundation');
  assert.equal(derivePathway({ readiness: 'Evaluating', complexity: 'Small', result: res(scores(30, 45, 45, 40)) }), 'Foundation');
});

test('pathway rule 4: Small/Mid with Established -> Build-Out', () => {
  assert.equal(derivePathway({ readiness: 'Ready', complexity: 'Small', result: res(scores(70, 70, 70, 70)) }), 'Build-Out');
  assert.equal(derivePathway({ readiness: 'Ready', complexity: 'Mid', result: res(scores(60, 60, 60, 60)) }), 'Build-Out');
});

test('pathway rule 5: every pillar >= 80 -> Optimization', () => {
  assert.equal(derivePathway({ readiness: 'Ready', complexity: 'Mid', result: res(scores(80, 80, 85, 100)) }), 'Optimization');
  assert.equal(derivePathway({ readiness: 'Ready', complexity: 'Solo', result: res(scores(80, 80, 80, 80)) }), 'Optimization');
});

test('pathway rule 6: anything else -> Comprehensive Diagnostic', () => {
  // Mid + Developing
  assert.equal(derivePathway({ readiness: 'Ready', complexity: 'Mid', result: res(scores(50, 50, 50, 50)) }), 'Comprehensive Diagnostic');
  // Solo + Established
  assert.equal(derivePathway({ readiness: 'Ready', complexity: 'Solo', result: res(scores(70, 70, 70, 70)) }), 'Comprehensive Diagnostic');
  // Advanced overall but one pillar under 80
  assert.equal(derivePathway({ readiness: 'Ready', complexity: 'Mid', result: res(scores(79, 90, 90, 90)) }), 'Comprehensive Diagnostic');
});

// ---- Fixtures end to end -------------------------------------------------

test('low-scoring fixture', () => {
  const e = evaluate(LOW_SCORER.answers, LOW_SCORER.qual);
  assert.deepEqual(e.pillars, scores(8, 17, 8, 8));
  assert.equal(e.overall, 10);
  assert.equal(e.maturity, 'Foundational');
  assert.equal(e.notSureCount, 4);
  assert.equal(e.visibilityFlag, true);
  assert.equal(e.priority, 'systems');
  assert.equal(e.secondary, 'operations');
  assert.equal(e.strongest, 'revenue');
  assert.equal(e.complexity, 'Small');
  assert.equal(e.readiness, 'Evaluating');
  assert.equal(e.pathway, 'Comprehensive Diagnostic');
});

test('high-scoring fixture', () => {
  const e = evaluate(HIGH_SCORER.answers, HIGH_SCORER.qual);
  assert.deepEqual(e.pillars, scores(92, 75, 100, 83));
  assert.equal(e.overall, 88);
  assert.equal(e.maturity, 'Advanced');
  assert.equal(e.counted.systems, 3);
  assert.equal(e.priority, 'revenue');
  assert.equal(e.secondary, 'operations');
  assert.equal(e.strongest, 'systems');
  assert.equal(e.complexity, 'Mid');
  assert.equal(e.readiness, 'Ready');
  assert.equal(e.pathway, 'Comprehensive Diagnostic'); // revenue 75 < 80, so not Optimization
});

test('payload shape', () => {
  const evaluation = evaluate(HIGH_SCORER.answers, HIGH_SCORER.qual);
  const p = buildPayload({ ...HIGH_SCORER, evaluation, submittedAt: new Date('2026-12-18T15:00:00Z') });
  assert.equal(p.submitted_at, '2026-12-18T15:00:00.000Z');
  assert.equal(p.consent, true);
  assert.deepEqual(Object.keys(p), ['submitted_at', 'consent', 'contact', 'qual', 'answers', 'scores', 'maturity', 'priority', 'priority_2', 'strongest', 'not_sure_count', 'visibility_flag', 'complexity', 'readiness', 'pathway', 'answers_json', 'results_url']);
  assert.deepEqual(JSON.parse(p.answers_json), p.answers);
  assert.deepEqual(p.answers.D1, { label: 'We use one main system', points: null });
  assert.deepEqual(p.answers.S1, { label: "They're written, measurable, owned and reviewed regularly", points: 3 });
  assert.equal(Object.keys(p.answers).length, 16);
  assert.deepEqual(p.scores, { overall: 88, strategy: 92, revenue: 75, systems: 100, operations: 83 });
  assert.equal(p.priority, 'Revenue & Customer Journey');
  assert.equal(p.priority_2, 'Operations & Scale');
  assert.equal(p.strongest, 'Systems, Data & Integration');
  assert.equal(p.pathway, 'Comprehensive Diagnostic');
  const low = buildPayload({ ...LOW_SCORER, evaluation: evaluate(LOW_SCORER.answers, LOW_SCORER.qual) });
  assert.deepEqual(low.answers.S3, { label: 'Not sure', points: 0 });
});

// ---- Personal results links ---------------------------------------------

test('results link round-trips answers, names, scope and date', () => {
  for (const r of [LOW_SCORER, HIGH_SCORER]) {
    const date = new Date(2026, 11, 18);
    const d = decodeResults(encodeResults({ ...r, date }));
    assert.deepEqual(d.answers, r.answers);
    assert.equal(d.contact.organization, r.contact.organization);
    assert.equal(d.contact.first_name, r.contact.first_name);
    assert.equal(d.contact.role, r.contact.role);
    assert.equal(d.qual.scope, r.qual.scope);
    assert.equal(d.date.getTime(), date.getTime());
    // same scores as the original
    assert.deepEqual(scoreAssessment(d.answers).pillars, scoreAssessment(r.answers).pillars);
  }
});

test('results link never contains the email address', () => {
  const token = encodeResults(LOW_SCORER);
  const raw = Buffer.from(token.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
  assert.ok(!raw.includes(LOW_SCORER.contact.email));
  assert.equal(decodeResults(token).contact.email, '');
});

test('results link handles accents, ampersands and URL characters', () => {
  const contact = { first_name: 'José', last_name: "O'Brien", organization: 'Café & Co. / Niños #1 ?=', role: 'Directora' };
  const url = resultsUrl('https://resinnovation.org/?page_id=42&utm_source=x&fbclid=y#top', { answers: HIGH_SCORER.answers, contact, qual: HIGH_SCORER.qual });
  const u = new URL(url);
  assert.equal(u.hash, '');
  assert.equal(u.searchParams.get('page_id'), '42');
  assert.equal(u.searchParams.get('utm_source'), null);
  assert.equal(u.searchParams.get('fbclid'), null);
  const d = decodeResults(u.searchParams.get(RESULTS_PARAM));
  assert.deepEqual(d.contact, { ...contact, email: '' });
});

test('results link stays short enough for an email/CRM field', () => {
  const url = resultsUrl('https://resinnovation.org/business-systems-assessment/', LOW_SCORER);
  assert.ok(url.length < 400, `length ${url.length}`);
});

test('damaged or tampered results links are rejected', () => {
  assert.equal(decodeResults(''), null);
  assert.equal(decodeResults('not-a-token'), null);
  const good = encodeResults(HIGH_SCORER);
  assert.equal(decodeResults(good.slice(0, -6)), null);
  const bad = Buffer.from(JSON.stringify([1, '9'.repeat(16), 0, '20261218', 'a', 'b', 'c', 'd'])).toString('base64url');
  assert.equal(decodeResults(bad), null);
});

test('payload carries the results url', () => {
  const evaluation = evaluate(HIGH_SCORER.answers, HIGH_SCORER.qual);
  const p = buildPayload({ ...HIGH_SCORER, evaluation, resultsUrl: 'https://resinnovation.org/a/?ria=x' });
  assert.equal(p.results_url, 'https://resinnovation.org/a/?ria=x');
});
