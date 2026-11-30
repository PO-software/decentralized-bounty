import { parseAmountInput } from "./amount";
import { formatToken } from "./format";

/** What createBounty takes from the owner into escrow: the max reward plus each reviewer's fee. */
export function lockedAmount(maxReward: bigint, reviewers: number, feePerReviewer: bigint): bigint {
  return maxReward + feePerReviewer * BigInt(reviewers);
}

/** The reviewer counts a bounty may have: odd, as the contract requires, from `min` to `max`. */
export function reviewerCounts(min: number, max: number): number[] {
  const counts: number[] = [];
  for (let n = min % 2 === 1 ? min : min + 1; n <= max; n += 2) counts.push(n);
  return counts;
}

export type FeeResult = { ok: true; units: bigint } | { ok: false; error?: string };

/** The fee field (LINT per reviewer), checked like the contract does: at least `min`. Empty: invalid without a message. */
export function validateFee(input: string, min: bigint): FeeResult {
  const amount = parseAmountInput(input);
  if (amount.ok) {
    return amount.units >= min ? amount : { ok: false, error: `At least ${formatToken(min)} LINT per reviewer` };
  }
  if (amount.reason === "empty") return { ok: false };
  if (amount.reason === "invalid") return { ok: false, error: "Enter a number, like 0.5" };
  if (amount.reason === "too-many-decimals") return { ok: false, error: "LINT has at most 18 decimals" };
  // zero
  return min === 0n ? { ok: true, units: 0n } : { ok: false, error: `At least ${formatToken(min)} LINT per reviewer` };
}

/** What a bounty rule's admin field holds: a seat count, a submission cap, a duration in days, or a LINT amount. */
export type RuleKind = "seats" | "submissions" | "days" | "lint";

export type RuleInput = { ok: true; value: bigint } | { ok: false; error?: string };

/**
 * The contract takes up to 65,535 seats (uint16), but the create page lists every odd seat
 * count up to the maximum: 255 keeps that list at 127 entries.
 */
const MAX_SEATS = 255;
/** The submission cap is a uint256 with no upper bound: nothing loops over a bounty's submissions. */
const MAX_UINT256 = 2n ** 256n - 1n;
const MAX_UINT32 = 2n ** 32n - 1n;
const SECONDS_PER_DAY = 86400;

/**
 * An admin's new value for a bounty rule, checked like the contract does (odd max seats,
 * from `minSeats`, at most 255 for the create page; a submission cap of at least 1), plus the
 * type's range (uint256 cap, uint32 seconds). Durations are typed
 * in days and stored in whole seconds; 0 days is refused, since a bounty would then skip
 * the phase. Empty: invalid without a message.
 */
export function parseRuleInput(kind: RuleKind, input: string, minSeats: number): RuleInput {
  const text = input.trim();
  if (text === "") return { ok: false };

  if (kind === "seats") {
    const n = /^\d+$/.test(text) ? Number(text) : NaN;
    if (n >= minSeats && n <= MAX_SEATS && n % 2 === 1) return { ok: true, value: BigInt(n) };
    return { ok: false, error: `An odd number from ${minSeats} to ${MAX_SEATS.toLocaleString("en-US")}` };
  }

  if (kind === "submissions") {
    const n = /^\d+$/.test(text) ? BigInt(text) : 0n;
    if (n >= 1n && n <= MAX_UINT256) return { ok: true, value: n };
    return { ok: false, error: "A whole number, at least 1" };
  }

  if (kind === "days") {
    const decimal = text.replace(",", ".");
    if (!/^\d*\.?\d*$/.test(decimal) || !/\d/.test(decimal)) {
      return { ok: false, error: "Enter a number of days, like 28 or 0.5" };
    }
    const seconds = BigInt(Math.round(Number(decimal) * SECONDS_PER_DAY));
    if (seconds === 0n) return { ok: false, error: "More than 0 days" };
    if (seconds > MAX_UINT32) {
      return { ok: false, error: `At most ${(MAX_UINT32 / BigInt(SECONDS_PER_DAY)).toLocaleString("en-US")} days` };
    }
    return { ok: true, value: seconds };
  }

  const amount = parseAmountInput(text);
  if (amount.ok) return { ok: true, value: amount.units };
  if (amount.reason === "zero") return { ok: true, value: 0n };
  if (amount.reason === "too-many-decimals") return { ok: false, error: "LINT has at most 18 decimals" };
  return { ok: false, error: "Enter a number, like 0.5" };
}

/** A duration rule for display: "28 days", "1 day", "0.5 days" (at most 2 decimals). */
export function formatDays(seconds: bigint): string {
  const days = Number(seconds) / SECONDS_PER_DAY;
  return `${days.toLocaleString("en-US", { maximumFractionDigits: 2 })} ${days === 1 ? "day" : "days"}`;
}
