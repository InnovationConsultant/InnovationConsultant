// Config loader: bundles the versioned JSON files. Nothing in /engine hard-codes
// a rate, threshold, price, workflow list or label; it all comes from here.
import library from '../config/library.v1.0.0.json';
import assumptions from '../config/assumptions.v1.0.0.json';
import packages from '../config/packages.v1.0.0.json';
import questionnaire from '../config/questionnaire.v1.0.0.json';
import services from '../config/services.v1.0.0.json';
import findings from '../config/findings.v1.0.0.json';

export const ASSESSMENT_VERSION = 'ric-1.0.0';

// Config is typed loosely on purpose: it is data RI edits, validated by tests.
/* eslint-disable @typescript-eslint/no-explicit-any */
export type Config = {
  library: any; assumptions: any; packages: any; questionnaire: any; services: any; findings: any;
};

export const defaultConfig: Config = { library, assumptions, packages, questionnaire, services, findings };

export function cloneConfig(c: Config = defaultConfig): Config {
  return JSON.parse(JSON.stringify(c));
}

export function assumption(c: Config, id: string): any {
  const a = c.assumptions.assumptions.find((x: any) => x.id === id);
  if (!a) throw new Error(`Unknown assumption ${id}`);
  return a;
}

export function workflowDef(c: Config, id: string): any {
  return c.library.workflows.find((w: any) => w.id === id);
}

export function packageDef(c: Config, id: string): any {
  return c.packages.packages.find((p: any) => p.id === id);
}

/** All number-type question definitions across modules. */
export function numberQuestions(c: Config): any[] {
  const out: any[] = [];
  for (const list of Object.values(c.questionnaire.modules) as any[][]) {
    for (const q of list) {
      if (q.type === 'number') out.push(q);
      if (q.followup && q.followup.type === 'number') out.push(q.followup);
    }
  }
  return out;
}

export function questionDef(c: Config, id: string): any {
  for (const list of Object.values(c.questionnaire.modules) as any[][]) {
    for (const q of list) {
      if (q.id === id) return q;
      if (q.followup && q.followup.id === id) return q.followup;
    }
  }
  return null;
}
