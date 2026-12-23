/** Format seconds as m:ss.t (e.g. 13.5 -> 0:13.5). */
export function formatTimecode(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  const totalTenths = Math.round(safe * 10);
  const minutes = Math.floor(totalTenths / 600);
  const restTenths = totalTenths % 600;
  const secs = Math.floor(restTenths / 10);
  const tenths = restTenths % 10;
  return `${minutes}:${String(secs).padStart(2, "0")}.${tenths}`;
}

/** Format seconds as mm:ss for compact ruler labels. */
export function formatClock(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  const total = Math.floor(safe);
  const minutes = Math.floor(total / 60);
  const secs = total % 60;
  return `${minutes}:${String(secs).padStart(2, "0")}`;
}

export function formatPercent(value: number, duration: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(duration) || duration <= 0) return 0;
  return Math.min(100, Math.max(0, (value / duration) * 100));
}
