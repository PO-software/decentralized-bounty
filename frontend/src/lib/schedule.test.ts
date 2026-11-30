import { describe, expect, it } from "vitest";

import {
  barShares,
  DAY,
  daysUntilDate,
  formatLength,
  lengthChoices,
  toDateInput,
  WEEK,
} from "./schedule";

describe("formatLength", () => {
  it.each([
    [4n * WEEK, "4 weeks"],
    [WEEK, "1 week"],
    [3n * DAY, "3 days"],
    [DAY, "1 day"],
    [34n * DAY, "34 days"],
    [6n * 3600n, "6 hours"],
    [3600n, "1 hour"],
    [300n, "5 minutes"],
    [60n, "1 minute"],
    [DAY + 6n * 3600n, "1 day 6 h"],
    [90n * 60n, "1 h 30 min"],
    [0n, "0 days"],
  ])("shows %i seconds as %j", (seconds, text) => {
    expect(formatLength(seconds)).toBe(text);
  });
});

describe("lengthChoices", () => {
  it("offers the minimum first, then the next three usual lengths above it", () => {
    expect(lengthChoices(4n * WEEK)).toEqual([4n * WEEK, 6n * WEEK, 8n * WEEK, 12n * WEEK]);
    expect(lengthChoices(3n * DAY)).toEqual([3n * DAY, WEEK, 2n * WEEK, 4n * WEEK]);
  });

  it("drops the usual lengths the minimum already reaches", () => {
    expect(lengthChoices(8n * WEEK)).toEqual([8n * WEEK, 12n * WEEK]);
    expect(lengthChoices(20n * WEEK)).toEqual([20n * WEEK]);
  });

  it("keeps a demo deployment's tiny minimum", () => {
    expect(lengthChoices(300n)).toEqual([300n, WEEK, 2n * WEEK, 4n * WEEK]);
  });
});

describe("barShares", () => {
  const sum = (shares: number[]) => shares.reduce((a, b) => a + b, 0);

  it("is proportional when every part is wide enough", () => {
    expect(barShares([4n * WEEK, 4n * WEEK, 2n * WEEK])).toEqual([0.4, 0.4, 0.2]);
  });

  it("gives a tiny part the minimum share, taken from the others in proportion", () => {
    const shares = barShares([28n * DAY, 365n * DAY, 3n * DAY]);
    expect(shares[2]).toBeCloseTo(0.1);
    expect(shares[0]).toBeCloseTo(0.1); // 28 days of 396 is also below 10%
    expect(shares[1]).toBeCloseTo(0.8);
    expect(sum(shares)).toBeCloseTo(1);
  });

  it("treats a negative or zero part (an invalid date being typed) as the minimum", () => {
    const shares = barShares([4n * WEEK, -DAY, 3n * DAY]);
    expect(shares[1]).toBeCloseTo(0.1);
    expect(sum(shares)).toBeCloseTo(1);
  });
});

// Tests run in UTC.
const at = (y: number, m: number, d: number, h = 12) => BigInt(Date.UTC(y, m - 1, d, h) / 1000);

describe("toDateInput", () => {
  it("is the local date as a date picker value", () => {
    expect(toDateInput(at(2027, 1, 4, 16))).toBe("2027-01-04");
  });
});

describe("daysUntilDate", () => {
  it("counts the calendar days from a timestamp's date to a picked date", () => {
    expect(daysUntilDate(at(2026, 12, 29), "2027-02-09")).toBe(42n);
    expect(daysUntilDate(at(2026, 12, 29), "2026-12-29")).toBe(0n);
    expect(daysUntilDate(at(2026, 12, 29), "2026-12-20")).toBe(-9n);
  });

  it.each(["", "nope", "2027-13-40", "2027-02-30"])("refuses %j", (value) => {
    expect(daysUntilDate(at(2026, 12, 29), value)).toBeUndefined();
  });
});
