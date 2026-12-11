// A small rate limiter that lives in the Worker's memory: it costs nothing and writes nothing to
// KV (the free plan allows only 1,000 KV writes a day, so counting attempts there would let a
// stranger use that up). Each Worker instance counts separately, which is enough to slow down
// guessing and form spam. Nothing here is saved, and no IP address is kept past the window.
const hits = new Map<string, number[]>();

function recent(key: string, windowMs: number, now: number): number[] {
  const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (list.length) hits.set(key, list);
  else hits.delete(key);
  return list;
}

/** How many times `key` was recorded in the last `windowMs`. */
export const count = (key: string, windowMs: number, now = Date.now()) => recent(key, windowMs, now).length;

/** Notes one hit for `key`. */
export function record(key: string, windowMs: number, now = Date.now()) {
  const list = recent(key, windowMs, now);
  list.push(now);
  hits.set(key, list);
  // Keep memory small if a lot of different callers turn up.
  if (hits.size > 5000) for (const k of hits.keys()) if (!recent(k, windowMs, now).length) hits.delete(k);
}

/** Records a hit and says whether `key` is now over `limit` within the window. */
export function overLimit(key: string, limit: number, windowMs: number, now = Date.now()): boolean {
  record(key, windowMs, now);
  return count(key, windowMs, now) > limit;
}

/** Who is calling, for counting only. */
export const callerOf = (request: Request) => request.headers.get("cf-connecting-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";

/** For tests. */
export const resetLimits = () => hits.clear();
