// POST payloads to the Zapier Catch Hook. No API keys here: Zapier holds every credential.
// The body goes as text/plain with mode no-cors, so there is no CORS preflight.
// A thrown error (network failure) is retried; a request Zapier received is never sent twice.
import { load, save } from '../ui/storage';

const QUEUE_KEY = 'ric-v1-queue';

export interface QueueItem { key: string; body: string; queued_at: number }
export interface SubmitOptions { url: string; attempts: number; baseMs: number; fetchImpl?: typeof fetch; sleep?: (ms: number) => Promise<void> }

const defaultSleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

export function readQueue(): QueueItem[] { return load<QueueItem[]>(QUEUE_KEY) || []; }
function writeQueue(q: QueueItem[]) { save(QUEUE_KEY, q); }

/** Add or replace a queued payload. A complete payload replaces a queued partial for the same submission. */
export function enqueue(payload: { submission_id: string; status: string }): QueueItem {
  const key = `${payload.submission_id}:${payload.status}`;
  let q = readQueue().filter(i => i.key !== key);
  if (payload.status === 'complete') q = q.filter(i => i.key !== `${payload.submission_id}:partial`);
  const item = { key, body: JSON.stringify(payload), queued_at: Date.now() };
  q.push(item);
  writeQueue(q);
  return item;
}

async function postOnce(url: string, body: string, f: typeof fetch): Promise<void> {
  await f(url, { method: 'POST', mode: 'no-cors', body, keepalive: body.length < 60000 });
}

/** Try one item with retries and backoff. Resolves true when delivered. */
export async function deliver(item: QueueItem, o: SubmitOptions): Promise<boolean> {
  const f = o.fetchImpl || fetch.bind(window);
  const sleep = o.sleep || defaultSleep;
  for (let i = 0; i < o.attempts; i++) {
    try {
      await postOnce(o.url, item.body, f);
      writeQueue(readQueue().filter(q => q.key !== item.key || q.queued_at !== item.queued_at));
      return true;
    } catch {
      if (i < o.attempts - 1) await sleep(o.baseMs * Math.pow(2, i));
    }
  }
  return false;
}

let flushing: Promise<void> | null = null;
/** Send everything in the queue, oldest first. Never throws. */
export function flushQueue(o: SubmitOptions): Promise<void> {
  if (flushing) return flushing;
  flushing = (async () => {
    for (const item of readQueue()) { await deliver(item, o); }
  })().finally(() => { flushing = null; });
  return flushing;
}

export function submit(payload: { submission_id: string; status: string }, o: SubmitOptions): Promise<void> {
  enqueue(payload);
  return flushQueue(o);
}

/** Fire-and-forget on page hide. Returns true if the browser accepted the beacon. */
export function beacon(url: string, payload: unknown): boolean {
  try {
    if (!navigator.sendBeacon) return false;
    return navigator.sendBeacon(url, new Blob([JSON.stringify(payload)], { type: 'text/plain' }));
  } catch { return false; }
}
