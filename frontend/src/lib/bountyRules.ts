import { parseAmountInput } from "./amount";
import { formatToken } from "./format";

/** What createBounty takes from the owner into escrow: the max reward plus each reviewer's fee. */
export function lockedAmount(maxReward: bigint, reviewers: number, feePerReviewer: bigint): bigint {
  return maxReward + feePerReviewer * BigInt(reviewers);
}

/** The reviewer counts a bounty may have: odd (so the median is a real score), from `min` to `max`. */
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
