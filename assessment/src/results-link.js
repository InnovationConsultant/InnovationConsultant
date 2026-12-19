// Personal results links. A link carries what is needed to redraw someone's
// results and PDF: their answers, name, organization, role, scope and date.
// The email address and the other qualification answers are never included.
// Pure module (no DOM); runs in browsers and in Node 18+.

import { QUESTIONS, NOT_SURE, ONE_SYSTEM, QUAL } from './content.js';

export const RESULTS_PARAM = 'ria';
const VERSION = 1;
const MAX_TEXT = 200;

const toCode = (v) => (v === NOT_SURE ? 'N' : v === ONE_SYSTEM ? 'O' : String(v));
const fromCode = (c) => (c === 'N' ? NOT_SURE : c === 'O' ? ONE_SYSTEM : Number(c));

function base64url(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function unbase64url(s) {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

const ymd = (d) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;

/** Encode results into a URL-safe token. */
export function encodeResults({ answers, contact, qual, date = new Date() }) {
  const codes = QUESTIONS.map((q) => toCode(answers[q.id])).join('');
  const scope = QUAL.scope.options.indexOf(qual.scope);
  return base64url(JSON.stringify([
    VERSION, codes, scope, ymd(date),
    contact.first_name, contact.last_name, contact.organization, contact.role,
  ]));
}

/** Decode a token. Returns null if it is missing or malformed. */
export function decodeResults(token) {
  try {
    const [v, codes, scope, d, first, last, org, role] = JSON.parse(unbase64url(String(token)));
    if (v !== VERSION || typeof codes !== 'string' || codes.length !== QUESTIONS.length) return null;
    if (!/^[0-3NO]+$/.test(codes) || !/^\d{8}$/.test(d)) return null;
    const answers = {};
    QUESTIONS.forEach((q, i) => { answers[q.id] = fromCode(codes[i]); });
    const text = (s) => String(s ?? '').slice(0, MAX_TEXT);
    const date = new Date(Number(d.slice(0, 4)), Number(d.slice(4, 6)) - 1, Number(d.slice(6, 8)));
    if (Number.isNaN(date.getTime())) return null;
    return {
      answers,
      contact: { first_name: text(first), last_name: text(last), organization: text(org), role: text(role), email: '' },
      qual: { scope: QUAL.scope.options[scope] || '' },
      date,
    };
  } catch {
    return null;
  }
}

/** Full results URL on the given page URL. */
export function resultsUrl(pageUrl, data) {
  const u = new URL(pageUrl);
  u.hash = '';
  // Drop campaign tracking so a forwarded link doesn't credit the original campaign.
  for (const k of [...u.searchParams.keys()]) {
    if (k === RESULTS_PARAM || /^utm_/i.test(k) || ['gclid', 'fbclid', 'msclkid', 'mc_cid', 'mc_eid'].includes(k)) u.searchParams.delete(k);
  }
  u.searchParams.set(RESULTS_PARAM, encodeResults(data));
  return u.href;
}
