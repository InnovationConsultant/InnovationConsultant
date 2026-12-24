import { runAssessment, cloneConfig, type Answers, type Overrides, type Result } from '../src/engine/index';
import type { Config } from '../src/engine/config';
import t1 from './fixtures/t1-ecommerce.json';
import t2 from './fixtures/t2-events.json';

export const T1 = (): Answers => JSON.parse(JSON.stringify(t1.answers));
export const T2 = (): Answers => JSON.parse(JSON.stringify(t2.answers));

export function withInventory(a: Answers, patch: Record<string, string>): Answers {
  return { ...a, inventory: { ...(a.inventory || {}), ...patch } as Answers['inventory'] };
}

export function config(mut?: (c: Config) => void): Config {
  const c = cloneConfig();
  if (mut) mut(c);
  return c;
}

export function setVerified(c: Config, id: string, v: boolean) {
  c.assumptions.assumptions.find((a: { id: string }) => a.id === id).verified = v;
}

export function run(a: Answers, c?: Config, o?: Overrides): Result { return runAssessment(a, c, o); }

export const pkg = (r: Result, id: string) => {
  const p = r.packages.find(p => p.id === id);
  if (!p) throw new Error(`no package ${id}`);
  return p;
};

/** Every finite number anywhere in a value. */
export function numbersIn(v: unknown, out: number[] = []): number[] {
  if (typeof v === 'number' && Number.isFinite(v)) out.push(v);
  else if (Array.isArray(v)) v.forEach(x => numbersIn(x, out));
  else if (v && typeof v === 'object') Object.values(v).forEach(x => numbersIn(x, out));
  return out;
}
