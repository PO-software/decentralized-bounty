import { describe, expect, it } from "vitest";

import { minDeadline, parseDeadlineInput, toDateTimeLocal } from "./deadline";

describe("minDeadline", () => {
  it("is now + both minimum periods + a 10-minute margin", () => {
    expect(minDeadline(1000n, 100n, 200n)).toBe(1900n);
  });
});

describe("parseDeadlineInput", () => {
  it("reads a date-and-time picker value (tests run in UTC)", () => {
    expect(parseDeadlineInput("2027-01-19T16:40")).toBe(BigInt(Date.UTC(2027, 0, 19, 16, 40) / 1000));
  });

  it("round-trips with toDateTimeLocal", () => {
    expect(toDateTimeLocal(parseDeadlineInput("2027-01-19T16:40")!)).toBe("2027-01-19T16:40");
  });

  it.each(["", "nope", "2027-13-40T99:99"])("refuses %j", (value) => {
    expect(parseDeadlineInput(value)).toBeUndefined();
  });
});

describe("toDateTimeLocal", () => {
  it("drops the seconds, as the picker's value has none", () => {
    expect(toDateTimeLocal(BigInt(Date.UTC(2026, 11, 8, 9, 5, 59) / 1000))).toBe("2026-12-08T09:05");
  });
});
