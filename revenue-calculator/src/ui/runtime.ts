// Runtime settings: config/runtime.json merged with window.RIC_CONFIG from the host page.
import base from '../config/runtime.json';

/* eslint-disable @typescript-eslint/no-explicit-any */
export type Runtime = typeof base;
declare global { interface Window { RIC_CONFIG?: Partial<Runtime> & Record<string, any> } }

function merge(a: any, b: any): any {
  if (!b || typeof b !== 'object') return a;
  const out: any = Array.isArray(a) ? [...a] : { ...a };
  for (const [k, v] of Object.entries(b)) out[k] = v && typeof v === 'object' && !Array.isArray(v) && a?.[k] && typeof a[k] === 'object' ? merge(a[k], v) : v;
  return out;
}

export const runtime: Runtime = merge(base, (typeof window !== 'undefined' && window.RIC_CONFIG) || {});

export const isLive = (u: string | undefined | null) => !!u && u !== 'TODO' && /^https?:\/\//.test(u);
