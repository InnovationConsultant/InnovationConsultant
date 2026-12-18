// Assessment content: questions, answers and result copy.
// Copy here is exact client-approved text. Do not edit wording or answer order
// without sign-off: answer index = points (0, 1, 2, 3).

export const NOT_SURE = 'NS';
export const ONE_SYSTEM = 'ONE'; // D1 only: "We use one main system"

export const NOT_SURE_LABEL = 'Not sure';
export const ONE_SYSTEM_LABEL = 'We use one main system';

export const PILLARS = [
  { key: 'strategy',   name: 'Strategy & Offer',             rubric: 'The Blueprint' },
  { key: 'revenue',    name: 'Revenue & Customer Journey',   rubric: 'The Boiler Room' },
  { key: 'systems',    name: 'Systems, Data & Integration',  rubric: 'The Circuit Board' },
  { key: 'operations', name: 'Operations & Scale',           rubric: 'The Control Room' },
];

export const PILLAR_BY_KEY = Object.fromEntries(PILLARS.map((p) => [p.key, p]));

export const QUESTIONS = [
  // Strategy & Offer
  { id: 'S1', pillar: 'strategy', text: "Which best describes your organization's goals for the next 12 months?", options: [
    "They aren't written down",
    "We have general goals, but they aren't measurable",
    "They're written and measurable, but don't consistently guide decisions",
    "They're written, measurable, owned and reviewed regularly",
  ] },
  { id: 'S2', pillar: 'strategy', text: "If a new team member had to explain what you sell, who it's for and why it's different, could they?", options: [
    'No, that lives with me or one person',
    'Roughly, but it varies each time',
    'Yes for our main offer, not for everything',
    "Yes, it's documented and used consistently",
  ] },
  { id: 'S3', pillar: 'strategy', text: 'How well do you understand what makes a customer ready to buy?', options: [
    'We mostly guess',
    'We know who buys, but not why or when',
    'We know common triggers and objections informally',
    "They're documented and shape our messaging and offers",
  ] },
  { id: 'S4', pillar: 'strategy', text: 'Before launching a campaign or project, do you define how success will be measured?', options: [
    'Rarely',
    'Sometimes, usually after the fact',
    'Usually, but without baselines or targets',
    'Always, with baselines and targets',
  ] },

  // Revenue & Customer Journey
  { id: 'J1', pillar: 'revenue', text: 'When someone shows interest (website visit, event, message, referral), what happens to their information?', options: [
    'Usually nothing is captured',
    "It's captured sometimes, in different places",
    "It's captured at our main touchpoints into one system",
    "It's captured everywhere, tagged by source and followed up automatically",
  ] },
  { id: 'J2', pillar: 'revenue', text: 'What happens after someone inquires, books a call or decides not to buy?', options: [
    'It depends on whether someone remembers',
    'A one-off email or call',
    'Set follow-up for some situations',
    "Defined follow-up for each outcome: bought, didn't buy, no-show",
  ] },
  { id: 'J3', pillar: 'revenue', text: 'How do you stay in touch with past customers and inactive contacts?', options: [
    "We don't",
    'Occasional messages to everyone',
    'Regular communication, mostly the same message for all',
    'Planned retention, repeat-purchase and win-back campaigns by segment',
  ] },
  { id: 'J4', pillar: 'revenue', text: 'Do you know your conversion rate from first inquiry to paying customer?', options: [
    'No',
    'Roughly, a gut sense',
    'Yes overall, but not by stage or source',
    'Yes, by stage and source, and we know where people drop off',
  ] },

  // Systems, Data & Integration
  { id: 'D1', pillar: 'systems', allowOneSystem: true, text: 'How does information move between the software platforms your organization uses?', options: [
    'Mostly copied by hand',
    'A few connections; most transfer is manual',
    'Key platforms are connected, with some gaps',
    'Platforms exchange information reliably as the business needs',
  ] },
  { id: 'D2', pillar: 'systems', text: 'Where does your customer information live?', options: [
    'Spreadsheets, inboxes and memory',
    "Several tools that don't always match",
    'One main system, with some duplicates and gaps',
    'One trusted system of record, kept clean',
  ] },
  { id: 'D3', pillar: 'systems', text: 'How are your automated messages and workflows triggered?', options: [
    "We don't use automation",
    'The same sequence for everyone',
    'Some automations based on lists or tags',
    'Triggered by behavior and lifecycle stage, with clear entry and exit rules',
  ] },
  { id: 'D4', pillar: 'systems', text: 'How do you get the numbers you need to make decisions?', options: [
    "We usually don't have them",
    'Pulled by hand from different tools when needed',
    "Reports exist, but numbers don't always match or get used",
    'Dashboards we trust, reviewed on a set schedule',
  ] },

  // Operations & Scale
  { id: 'O1', pillar: 'operations', text: 'If you or your key person stepped away for two weeks, what would happen?', options: [
    'Things would stop',
    'Some work would continue; much would wait',
    'Most would continue, with a few gaps',
    'The business would run normally',
  ] },
  { id: 'O2', pillar: 'operations', text: 'How are your recurring tasks (launches, onboarding, reporting) managed?', options: [
    "Mostly in someone's head",
    'Scattered notes and documents',
    'Documented, but with frequent bottlenecks or rework',
    'Documented and templated, with clear owners and handoffs',
  ] },
  { id: 'O3', pillar: 'operations', text: 'How are system logins and ownership handled?', options: [
    'Shared passwords; one person knows everything',
    'Some shared access; ownership is unclear',
    'Individual logins for most systems; ownership mostly clear',
    'Individual role-based access, a named owner per system and a backup plan',
  ] },
  { id: 'O4', pillar: 'operations', text: 'If demand doubled next quarter, what would happen?', options: [
    'We would break',
    "We'd cope by working much longer hours",
    "We'd need new hires or to rebuild some systems",
    'Our systems would absorb most of it',
  ] },
];

export const QUESTION_BY_ID = Object.fromEntries(QUESTIONS.map((q) => [q.id, q]));

/** Display label for a stored answer value. */
export function answerLabel(questionId, value) {
  if (value === NOT_SURE) return NOT_SURE_LABEL;
  if (value === ONE_SYSTEM) return ONE_SYSTEM_LABEL;
  const q = QUESTION_BY_ID[questionId];
  return q && Number.isInteger(value) ? q.options[value] : '';
}

// ---- Qualification (unscored) ------------------------------------------

export const QUAL = {
  org_type: { label: 'Organization type', options: ['Small business', 'Nonprofit', 'Higher education', 'K-12', 'Government', 'Enterprise / multi-location', 'Other'] },
  team_size: { label: 'Team size', options: ['Just me', '2–10', '11–50', '51–250', '250+'] },
  scope: { label: 'What is this assessment for?', options: ['Whole organization', 'A department', 'A specific initiative'] },
  platforms: { label: 'Main platforms in use', hint: 'Select all that apply.', multi: true, options: ['Salesforce', 'HubSpot', 'Brevo', 'Mailchimp/Klaviyo', 'Shopify/WooCommerce', 'WordPress', 'Airtable', 'Zapier', 'Spreadsheets only', 'Other'] },
  timeline: { label: 'When are you looking to make improvements?', options: ['Just exploring', 'In the next 3–6 months', 'Now'] },
  budget: { label: 'Is budget allocated for this?', options: ['Yes', 'Planning for it', 'Not yet'] },
};

export const NOTE_MAX = 500;
export const NOTE_LABEL = "What's the one thing that, if fixed, would make the biggest difference?";

export const CONSENT_LABEL = 'Email me my results and occasional resources from Resilient Innovation.';

// ---- Results copy -------------------------------------------------------

export const INTRO = {
  title: 'Business Systems Assessment',
  subhead: "16 questions · about 5 minutes · see where your systems are strong, where they're leaking, and what to fix first.",
  cta: 'Start the assessment',
};

export const MATURITY_BANDS = [
  { name: 'Foundational', min: 0,  max: 39 },
  { name: 'Developing',   min: 40, max: 59 },
  { name: 'Established',  min: 60, max: 79 },
  { name: 'Advanced',     min: 80, max: 100 },
];

// TODO(copy): one-line meaning for each maturity band. Used in the PDF pillar
// row and the "How to read your scores" table. Not supplied in the brief, so
// left empty; when empty, the band name and score range are shown instead.
export const MATURITY_DESCRIPTIONS = {
  Foundational: '',
  Developing: '',
  Established: '',
  Advanced: '',
};

export const strongestLine = (pillarName) => `Your answers show ${pillarName} is your most established area.`;

export const VISIBILITY_NOTE = "You answered 'Not sure' to several questions. Not knowing is itself a finding — a full diagnostic would give you the evidence.";

export const DISCLAIMER = 'A preliminary, self-reported assessment, not a verified technical audit.';

// nextStep: plain text, or { prefix, links: [{ text, urlKey }] } where urlKey
// points into CASE_STUDY_URLS in config.js.
export const PRIORITY_COPY = {
  strategy: {
    meaning: 'Your systems may be working hard on unclear priorities. Defining goals, offers and buyers first keeps you from automating the wrong thing.',
    thisWeek: 'Write down your three measurable goals for the next 12 months and the one offer that matters most to them.',
    nextStep: { prefix: '', links: [{ text: 'A strategy session or Comprehensive Diagnostic', urlKey: null }] },
  },
  revenue: {
    meaning: 'You may be losing people between first interest and purchase. The fastest gains usually come from demand you already have.',
    thisWeek: 'List every place someone can show interest and check what happens to them next.',
    nextStep: { prefix: 'Read: ', links: [{ text: 'Before You Spend on Ads', urlKey: 'beforeYouSpendOnAds' }, { text: 'Revenue engine', urlKey: 'revenueEngine' }] },
  },
  systems: {
    meaning: 'Your tools and data may not be giving you reliable information or connected workflows.',
    thisWeek: "Map your main platforms, how information moves between them and which reports you can't trust.",
    nextStep: { prefix: 'Read: ', links: [{ text: 'Before You Migrate Your CRM', urlKey: 'beforeYouMigrateYourCrm' }, { text: 'Systems implementation', urlKey: 'systemsImplementation' }] },
  },
  operations: {
    meaning: 'Growth may be adding strain faster than revenue because too much depends on a few people.',
    thisWeek: 'Identify the three tasks that stop when your key person is out, and document one this month.',
    nextStep: { prefix: 'Read: ', links: [{ text: 'When Your Calendar Is Full', urlKey: 'whenYourCalendarIsFull' }, { text: 'Foundation build', urlKey: 'foundationBuild' }] },
  },
};

/** Plain-text version of a next step, e.g. "Read: A · B". */
export function nextStepText(pillarKey) {
  const ns = PRIORITY_COPY[pillarKey].nextStep;
  return ns.prefix + ns.links.map((l) => l.text).join(' · ');
}
