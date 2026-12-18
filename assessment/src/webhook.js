// Sends the submission to the Zapier Catch Hook.
//
// Why it's sent this way:
// - Browser → Zapier directly. No API key is involved, so nothing secret is in this file.
// - No Content-Type header is set, so the browser sends the JSON string as
//   text/plain. That is a CORS "simple request": no preflight, which Zapier hooks
//   reject when a custom Content-Type is set. Zapier's Catch Hook still parses
//   the JSON body into fields.
// - mode: 'no-cors' means we can't read Zapier's reply, but a network failure still
//   throws. Retrying only on a thrown error means a request Zapier received is
//   never sent twice.

import { CONFIG, isLiveUrl } from './config.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function postOnce(url, body) {
  await fetch(url, { method: 'POST', mode: 'no-cors', body, keepalive: true, credentials: 'omit' });
}

/** Resolves true if sent, false if skipped or failed. Never throws. */
export async function sendSubmission(payload) {
  const url = CONFIG.WEBHOOK_URL;
  if (!isLiveUrl(url)) {
    console.warn('[webhook] WEBHOOK_URL is not configured; submission not sent.', payload);
    return false;
  }
  if (!payload.consent) return false; // no consent, no data out
  const body = JSON.stringify(payload);
  try {
    await postOnce(url, body);
    return true;
  } catch (first) {
    console.warn('[webhook] first attempt failed, retrying once', first);
    await sleep(CONFIG.WEBHOOK_RETRY_DELAY_MS);
    try {
      await postOnce(url, body);
      return true;
    } catch (second) {
      console.error('[webhook] submission failed after retry', second, payload);
      return false;
    }
  }
}
