import { formatUnits } from "viem";

const MAX_FRACTION_DIGITS = 4;

/**
 * A token amount for display: thousands separators, at most 4 decimals,
 * trailing zeros trimmed. Truncates (never rounds up a balance) and shows
 * "<0.0001" rather than "0" for a tiny non-zero amount.
 */
export function formatToken(value: bigint, decimals = 18): string {
  const [whole, fraction = ""] = formatUnits(value, decimals).split(".");
  const shownFraction = fraction.slice(0, MAX_FRACTION_DIGITS).replace(/0+$/, "");
  const shownWhole = BigInt(whole).toLocaleString("en-US");

  if (value > 0n && whole === "0" && shownFraction === "") return `<0.${"0".repeat(MAX_FRACTION_DIGITS - 1)}1`;
  return shownFraction ? `${shownWhole}.${shownFraction}` : shownWhole;
}

/** "0x7a3…91c" */
export function shortAddress(address: string): string {
  return `${address.slice(0, 5)}…${address.slice(-3)}`;
}

const dateTime = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** A block timestamp (seconds) as "Nov 8, 14:52", in the viewer's time zone. */
export function formatDateTime(seconds: bigint): string {
  return dateTime.format(Number(seconds) * 1000);
}

const day = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });

/** A block timestamp (seconds) as "Dec 8", in the viewer's time zone. */
export function formatDay(seconds: bigint): string {
  return day.format(Number(seconds) * 1000);
}

const date = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });

/** A block timestamp (seconds) as "Jan 14, 2027", in the viewer's time zone. */
export function formatDate(seconds: bigint): string {
  return date.format(Number(seconds) * 1000);
}

const weekdayDate = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" });

/** A block timestamp (seconds) as "Thu, Jan 14, 2027", in the viewer's time zone. */
export function formatWeekdayDate(seconds: bigint): string {
  return weekdayDate.format(Number(seconds) * 1000);
}

/** A duration in seconds, rounded down: "41 days" (≥ 2 days), "25 hours" (≥ 2 hours), else "N minutes" (at least 1). */
export function timeLeft(seconds: bigint): string {
  const unit = (n: bigint, name: string) => `${n} ${name}${n === 1n ? "" : "s"}`;
  if (seconds >= 2n * 86400n) return unit(seconds / 86400n, "day");
  if (seconds >= 2n * 3600n) return unit(seconds / 3600n, "hour");
  const minutes = seconds / 60n;
  return unit(minutes > 0n ? minutes : 1n, "minute");
}
