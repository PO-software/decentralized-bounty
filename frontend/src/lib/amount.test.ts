import { describe, expect, it } from "vitest";

import { parseAmountInput, previewTokens } from "./amount";

describe("parseAmountInput", () => {
  it("parses decimals", () => {
    expect(parseAmountInput("0.5")).toEqual({ ok: true, units: 500000000000000000n });
  });

  it("trims spaces", () => {
    expect(parseAmountInput("  1 ")).toEqual({ ok: true, units: 10n ** 18n });
  });

  it("accepts a comma as decimal separator", () => {
    expect(parseAmountInput("0,5")).toEqual({ ok: true, units: 500000000000000000n });
  });

  it("accepts a leading dot", () => {
    expect(parseAmountInput(".25")).toEqual({ ok: true, units: 250000000000000000n });
  });

  it.each([
    ["", "empty"],
    ["   ", "empty"],
    ["abc", "invalid"],
    [".", "invalid"],
    ["-1", "invalid"],
    ["1e3", "invalid"],
    ["1.2.3", "invalid"],
    ["0", "zero"],
    ["0.000", "zero"],
    ["0." + "0".repeat(18) + "1", "too-many-decimals"],
  ])("rejects %j as %s", (input, reason) => {
    expect(parseAmountInput(input)).toEqual({ ok: false, reason });
  });
});

describe("previewTokens", () => {
  it("multiplies by the rate", () => {
    expect(previewTokens(500000000000000000n, 1000n)).toBe(500n * 10n ** 18n);
  });
});
