import { parseEther } from "viem";

export type AmountResult =
  | { ok: true; wei: bigint }
  | { ok: false; reason: "empty" | "invalid" | "zero" | "too-many-decimals" };

const ETH_DECIMALS = 18;

/**
 * Reads what the user typed in the ETH field. Accepts a comma as decimal
 * separator (French keyboards); rejects signs, exponents and anything that
 * isn't a plain decimal number.
 */
export function parseEthInput(input: string): AmountResult {
  const text = input.trim().replace(",", ".");
  if (text === "") return { ok: false, reason: "empty" };
  if (!/^\d*\.?\d*$/.test(text) || !/\d/.test(text)) return { ok: false, reason: "invalid" };

  const fraction = text.split(".")[1] ?? "";
  if (fraction.length > ETH_DECIMALS) return { ok: false, reason: "too-many-decimals" };

  const wei = parseEther(text);
  if (wei === 0n) return { ok: false, reason: "zero" };
  return { ok: true, wei };
}

/** Tokens (18 decimals) minted for `wei` at `rate` tokens per ETH. */
export function previewTokens(wei: bigint, rate: bigint): bigint {
  return wei * rate;
}
