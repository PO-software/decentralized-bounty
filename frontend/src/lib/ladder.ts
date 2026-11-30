import { parseAmountInput } from "./amount";

/** The 4 reward tiers, in LINT base units (18 decimals). */
export type Ladder = readonly [bigint, bigint, bigint, bigint];

export type LadderResult =
  | { ok: true; tiers: Ladder }
  | { ok: false; errors: readonly [string?, string?, string?, string?] };

/**
 * The create page's reward fields, checked like the contract does
 * (0 < tier 1 < tier 2 < tier 3 < tier 4), with a message per field.
 * Empty fields make the ladder invalid without a message.
 */
export function validateLadder(inputs: readonly [string, string, string, string]): LadderResult {
  const parsed = inputs.map(parseAmountInput);
  const errors = parsed.map((amount, i): string | undefined => {
    const tier = i + 1;
    if (amount.ok) {
      const previous = parsed[i - 1];
      return previous?.ok && amount.units <= previous.units ? `Tier ${tier} must be above tier ${tier - 1}` : undefined;
    }
    if (amount.reason === "invalid") return "Enter a number, like 0.5";
    if (amount.reason === "too-many-decimals") return "LINT has at most 18 decimals";
    if (amount.reason === "zero") return tier === 1 ? "Tier 1 must be above 0" : `Tier ${tier} must be above tier ${tier - 1}`;
    return undefined; // empty
  });

  if (parsed.every((amount) => amount.ok) && errors.every((error) => error === undefined)) {
    const units = parsed.map((amount) => (amount.ok ? amount.units : 0n));
    return { ok: true, tiers: [units[0], units[1], units[2], units[3]] };
  }
  return { ok: false, errors: [errors[0], errors[1], errors[2], errors[3]] };
}
