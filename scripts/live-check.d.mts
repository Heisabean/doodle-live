export type LiveCheckOptions = {
  dryRun: boolean;
  maxUpstream: number;
  out: string | null;
  log: boolean;
  help: boolean;
};

export type LiveCheckPlanItem = {
  id: string;
  kind: 'fresh' | 'followup';
  purpose: string;
  input: string;
  pose: string | null;
  previousFrom: string | null;
};

export function parseArgs(argv: string[]): LiveCheckOptions;
export function buildPlan(): LiveCheckPlanItem[];
export function shouldStopBeforeRequest(
  upstreamCalls: number,
  maxUpstream: number,
): boolean;
