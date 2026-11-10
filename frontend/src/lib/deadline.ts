/** Room for the time between the click and the block, so the delay never falls short of the minimum. */
export const MIN_DEADLINE_MARGIN = 600n;

/** The earliest deadline the create page accepts (unix seconds). */
export function minDeadline(now: bigint, registrationDelay: bigint, openDelay: bigint): bigint {
  return now + registrationDelay + openDelay + MIN_DEADLINE_MARGIN;
}

const PICKER_VALUE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

/** A `datetime-local` value (viewer's time zone) as unix seconds, or undefined if it isn't one. */
export function parseDeadlineInput(value: string): bigint | undefined {
  if (!PICKER_VALUE.test(value)) return undefined;
  const ms = new Date(value).getTime(); // no zone in the string: read as local time
  if (Number.isNaN(ms) || toDateTimeLocal(BigInt(ms / 1000)) !== value) return undefined;
  return BigInt(ms / 1000);
}

/** Unix seconds as a `datetime-local` value in the viewer's time zone (minutes precision). */
export function toDateTimeLocal(seconds: bigint): string {
  const d = new Date(Number(seconds) * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
