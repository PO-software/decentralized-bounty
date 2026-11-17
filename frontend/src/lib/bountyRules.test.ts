import { describe, expect, it } from "vitest";

import { lockedAmount, reviewerCounts, validateFee } from "./bountyRules";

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
