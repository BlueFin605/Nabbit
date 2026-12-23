/**
 * One structured log line per history call (route, status, owner, optional supermarket, counts, ms).
 * The helper accepts only these fields and rebuilds the line from them, so a request value (an item
 * name, product name, tag or list reference) has no way into a log line.
 */
export interface CallLog {
  route: string;
  status: number;
  owner: string;
  supermarket?: string;
  counts?: { items?: number; leftOff?: number; removed?: number };
  ms: number;
}

const COUNT_KEYS = ['items', 'leftOff', 'removed'] as const;

export function logCall(call: CallLog): void {
  const counts: Record<string, number> = {};
  for (const k of COUNT_KEYS) {
    const v = call.counts?.[k];
    if (typeof v === 'number' && Number.isFinite(v)) counts[k] = v;
  }
  console.log(
    JSON.stringify({
      evt: 'history_call',
      route: call.route,
      status: call.status,
      owner: call.owner,
      ...(call.supermarket !== undefined ? { supermarket: call.supermarket } : {}),
      ...(Object.keys(counts).length > 0 ? { counts } : {}),
      ms: call.ms,
    }),
  );
}
