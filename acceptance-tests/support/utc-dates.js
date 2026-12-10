export function isYesterdayUtc(instant, now = Date.now()) {
  const endedAt = Date.parse(instant);
  if (!Number.isFinite(endedAt)) return false;
  const current = new Date(now);
  const todayUtc = Date.UTC(current.getUTCFullYear(), current.getUTCMonth(), current.getUTCDate());
  return endedAt >= todayUtc - 24 * 60 * 60 * 1000 && endedAt < todayUtc;
}
