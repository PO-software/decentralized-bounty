import { parseUnits } from "viem";

export type AmountResult =
  | { ok: true; units: bigint }
  | { ok: false; reason: "empty" | "invalid" | "zero" | "too-many-decimals" };

// ETH and LINT both have 18 decimals.
const DECIMALS = 18;

/**
 * Reads an amount the user typed (ETH or LINT, 18 decimals) as base units.
 * Accepts a comma as decimal separator (French keyboards); rejects signs,
 * exponents and anything that isn't a plain decimal number.
 */
export function parseAmountInput(input: string): AmountResult {
  const text = input.trim().replace(",", ".");
  if (text === "") return { ok: false, reason: "empty" };
  if (!/^\d*\.?\d*$/.test(text) || !/\d/.test(text)) return { ok: false, reason: "invalid" };

  const fraction = text.split(".")[1] ?? "";
  if (fraction.length > DECIMALS) return { ok: false, reason: "too-many-decimals" };

  const units = parseUnits(text, DECIMALS);
  if (units === 0n) return { ok: false, reason: "zero" };
  return { ok: true, units };
}

/** Tokens (18 decimals) minted for `wei` at `rate` tokens per ETH. */
export function previewTokens(wei: bigint, rate: bigint): bigint {
  return wei * rate;
}
