/** Durations in seconds, like the contract's delays. */
export const MINUTE = 60n;
export const HOUR = 3600n;
export const DAY = 86400n;
export const WEEK = 7n * DAY;

/** Usual phase lengths, offered after the admin's minimum (the first few above it). */
const USUAL_LENGTHS: readonly bigint[] = [WEEK, 2n * WEEK, 4n * WEEK, 6n * WEEK, 8n * WEEK, 12n * WEEK];
const USUAL_OFFERED = 3;

const unit = (n: bigint, name: string) => `${n} ${name}${n === 1n ? "" : "s"}`;

/**
 * A phase's length: "4 weeks", "3 days", "34 days". Lengths the create page sets are whole days;
 * a demo deployment's minimum can be shorter ("6 hours", "5 minutes", "1 h 30 min").
 */
export function formatLength(seconds: bigint): string {
  if (seconds === 0n) return "0 days";
  if (seconds % WEEK === 0n) return unit(seconds / WEEK, "week");
  if (seconds % DAY === 0n) return unit(seconds / DAY, "day");
  if (seconds >= DAY) return `${unit(seconds / DAY, "day")} ${(seconds % DAY) / HOUR} h`;
  if (seconds % HOUR === 0n) return unit(seconds / HOUR, "hour");
  if (seconds >= HOUR) return `${seconds / HOUR} h ${(seconds % HOUR) / MINUTE} min`;
  return unit(seconds / MINUTE, "minute");
}

/** The lengths offered for a phase: the minimum first, then the next three usual ones above it. */
export function lengthChoices(min: bigint): bigint[] {
  return [min, ...USUAL_LENGTHS.filter((length) => length > min).slice(0, USUAL_OFFERED)];
}

/**
 * Each part's share of the timeline bar: proportional to its length, but at least `minShare`
 * so a short phase stays readable; what the short ones gain is taken from the others in
 * proportion. A negative or zero part (a date typed before its phase starts) counts as 0.
 */
export function barShares(parts: readonly bigint[], minShare = 0.1): number[] {
  const lengths = parts.map((part) => (part > 0n ? Number(part) : 0));
  const total = lengths.reduce((a, b) => a + b, 0);
  const raw = lengths.map((length) => (total === 0 ? 1 / lengths.length : length / total));
  const small = raw.map((share) => share < minShare);
  const deficit = raw.reduce((sum, share, i) => sum + (small[i] ? minShare - share : 0), 0);
  const large = raw.reduce((sum, share, i) => sum + (small[i] ? 0 : share), 0);
  return raw.map((share, i) => (small[i] ? minShare : share - (deficit * share) / large));
}

const pad = (n: number) => String(n).padStart(2, "0");

/** A timestamp's local date as a date picker value: "2027-01-14". */
export function toDateInput(seconds: bigint): string {
  const d = new Date(Number(seconds) * 1000);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const PICKER_VALUE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Whole calendar days from `from`'s local date to a picked date ("2027-02-09"), negative when
 * the picked date is earlier. Undefined if the value isn't a real date.
 */
export function daysUntilDate(from: bigint, picked: string): bigint | undefined {
  const match = PICKER_VALUE.exec(picked);
  if (!match) return undefined;
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const pickedDay = Date.UTC(y, m - 1, d);
  const check = new Date(pickedDay);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) return undefined;
  const base = new Date(Number(from) * 1000);
  const baseDay = Date.UTC(base.getFullYear(), base.getMonth(), base.getDate());
  return BigInt(Math.round((pickedDay - baseDay) / 86_400_000));
}
