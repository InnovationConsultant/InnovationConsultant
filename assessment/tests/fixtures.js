// Test fixtures: complete respondents used by unit tests and sample PDFs.
// Fictional people and organizations.

const fill = (v) => Object.fromEntries(
  ['S1', 'S2', 'S3', 'S4', 'J1', 'J2', 'J3', 'J4', 'D1', 'D2', 'D3', 'D4', 'O1', 'O2', 'O3', 'O4'].map((id) => [id, v]),
);
export const allAnswers = fill;

export const LOW_SCORER = {
  contact: { first_name: 'Jordan', last_name: 'Ellis', email: 'jordan@example.org', organization: 'Northfield Community Arts Collective and Regional Youth Music Education Partnership', role: 'Executive Director' },
  qual: { org_type: 'Nonprofit', team_size: '2–10', scope: 'Whole organization', platforms: ['WordPress', 'Mailchimp/Klaviyo', 'Spreadsheets only'], timeline: 'In the next 3–6 months', budget: 'Planning for it', note: 'Our donor and student information lives in four places and nobody trusts the numbers.' },
  consent: true,
  answers: {
    S1: 1, S2: 0, S3: 'NS', S4: 0,
    J1: 1, J2: 0, J3: 1, J4: 'NS',
    D1: 0, D2: 0, D3: 1, D4: 'NS',
    O1: 0, O2: 1, O3: 0, O4: 'NS',
  },
};

export const HIGH_SCORER = {
  contact: { first_name: 'Priya', last_name: 'Raman', email: 'priya@example.com', organization: 'Brightline Outfitters', role: 'Head of Operations' },
  qual: { org_type: 'Small business', team_size: '11–50', scope: 'Whole organization', platforms: ['Shopify/WooCommerce', 'HubSpot', 'Zapier', 'Airtable'], timeline: 'Now', budget: 'Yes', note: '' },
  consent: true,
  answers: {
    S1: 3, S2: 3, S3: 2, S4: 3,
    J1: 3, J2: 2, J3: 2, J4: 2,
    D1: 'ONE', D2: 3, D3: 3, D4: 3,
    O1: 2, O2: 3, O3: 3, O4: 2,
  },
};
