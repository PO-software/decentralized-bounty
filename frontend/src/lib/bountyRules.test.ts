import { describe, expect, it } from "vitest";

import {
  formatDays,
  lockedAmount,
  parseRuleInput,
  reviewerCounts,
  validateFee,
} from "./bountyRules";

const LINT = 10n ** 18n;

describe("lockedAmount", () => {
  it("is the max reward plus one fee per reviewer", () => {
    expect(lockedAmount(400n * LINT, 3, 5n * LINT)).toBe(415n * LINT);
    expect(lockedAmount(400n * LINT, 5, 5n * LINT)).toBe(425n * LINT);
  });
});

describe("reviewerCounts", () => {
  it("lists the odd counts from the minimum to the maximum", () => {
    expect(reviewerCounts(3, 5)).toEqual([3, 5]);
    expect(reviewerCounts(3, 9)).toEqual([3, 5, 7, 9]);
  });

  it("skips an even maximum", () => {
    expect(reviewerCounts(3, 6)).toEqual([3, 5]);
  });

  it("starts at the next odd count after an even minimum", () => {
    expect(reviewerCounts(2, 5)).toEqual([3, 5]);
  });

  it("is empty when the maximum is below the minimum", () => {
    expect(reviewerCounts(3, 1)).toEqual([]);
  });
});

describe("validateFee", () => {
  it("accepts the minimum and anything above", () => {
    expect(validateFee("5", 5n * LINT)).toEqual({ ok: true, units: 5n * LINT });
    expect(validateFee("7,5", 5n * LINT)).toEqual({ ok: true, units: 75n * 10n ** 17n });
  });

  it("refuses a fee below the minimum, saying what the minimum is", () => {
    expect(validateFee("4.99", 5n * LINT)).toEqual({ ok: false, error: "At least 5 LINT per reviewer" });
    expect(validateFee("0", 5n * LINT)).toEqual({ ok: false, error: "At least 5 LINT per reviewer" });
  });

  it("accepts 0 only when the minimum is 0", () => {
    expect(validateFee("0", 0n)).toEqual({ ok: true, units: 0n });
  });

  it("explains input that isn't an amount", () => {
    expect(validateFee("abc", 5n * LINT)).toEqual({ ok: false, error: "Enter a number, like 0.5" });
    expect(validateFee(`0.${"1".repeat(19)}`, 0n)).toEqual({ ok: false, error: "LINT has at most 18 decimals" });
  });

  it("treats an empty field as not filled in yet, without a message", () => {
    expect(validateFee("", 5n * LINT)).toEqual({ ok: false });
  });
});

describe("parseRuleInput", () => {
  const DAY = 86400n;

  it("reads a max seat count: odd, from the minimum to 255, so the create page's list stays short", () => {
    expect(parseRuleInput("seats", "7", 3)).toEqual({ ok: true, value: 7n });
    expect(parseRuleInput("seats", " 255 ", 3)).toEqual({ ok: true, value: 255n });
    for (const bad of ["4", "1", "257", "65535", "5.0", "-5", "abc"]) {
      expect(parseRuleInput("seats", bad, 3)).toEqual({ ok: false, error: "An odd number from 3 to 255" });
    }
  });

  it("reads a submission cap: a whole number of at least 1, with no upper bound but uint256's", () => {
    expect(parseRuleInput("submissions", "2000", 3)).toEqual({ ok: true, value: 2000n });
    expect(parseRuleInput("submissions", " 1 ", 3)).toEqual({ ok: true, value: 1n });
    expect(parseRuleInput("submissions", "4001", 3)).toEqual({ ok: true, value: 4001n });
    const maxUint256 = (2n ** 256n - 1n).toString();
    expect(parseRuleInput("submissions", maxUint256, 3)).toEqual({ ok: true, value: 2n ** 256n - 1n });
    for (const bad of ["0", "2.5", "-3", "2k", (2n ** 256n).toString()]) {
      expect(parseRuleInput("submissions", bad, 3)).toEqual({ ok: false, error: "A whole number, at least 1" });
    }
  });

  it("reads a duration in days, decimals allowed (comma too), as whole seconds", () => {
    expect(parseRuleInput("days", "28", 3)).toEqual({ ok: true, value: 28n * DAY });
    expect(parseRuleInput("days", "0.5", 3)).toEqual({ ok: true, value: DAY / 2n });
    expect(parseRuleInput("days", "0,01", 3)).toEqual({ ok: true, value: 864n });
  });

  it("refuses a duration of 0, beyond uint32 seconds, or not a number", () => {
    expect(parseRuleInput("days", "0", 3)).toEqual({ ok: false, error: "More than 0 days" });
    expect(parseRuleInput("days", "49711", 3)).toEqual({ ok: false, error: "At most 49,710 days" });
    expect(parseRuleInput("days", "2w", 3)).toEqual({ ok: false, error: "Enter a number of days, like 28 or 0.5" });
  });

  it("reads a LINT amount, 0 included", () => {
    expect(parseRuleInput("lint", "25", 3)).toEqual({ ok: true, value: 25n * LINT });
    expect(parseRuleInput("lint", "0", 3)).toEqual({ ok: true, value: 0n });
    expect(parseRuleInput("lint", "1e3", 3)).toEqual({ ok: false, error: "Enter a number, like 0.5" });
    expect(parseRuleInput("lint", `0.${"1".repeat(19)}`, 3)).toEqual({ ok: false, error: "LINT has at most 18 decimals" });
  });

  it.each(["seats", "submissions", "days", "lint"] as const)("leaves an empty %s field invalid without a message", (kind) => {
    expect(parseRuleInput(kind, "  ", 3)).toEqual({ ok: false });
  });
});

describe("formatDays", () => {
  it("shows seconds as days, with at most 2 decimals", () => {
    expect(formatDays(28n * 86400n)).toBe("28 days");
    expect(formatDays(86400n)).toBe("1 day");
    expect(formatDays(43200n)).toBe("0.5 days");
    expect(formatDays(600n)).toBe("0.01 days");
  });
});
