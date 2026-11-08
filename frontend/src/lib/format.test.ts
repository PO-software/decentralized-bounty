import { describe, expect, it } from "vitest";

import { formatDateTime, formatToken, shortAddress } from "./format";

describe("formatToken", () => {
  it.each([
    [0n, "0"],
    [10n ** 18n * 1000n, "1,000"],
    [2400000000000000000n, "2.4"],
    [1234567800000000000000n, "1,234.5678"],
    [123456789n * 10n ** 10n, "1.2345"],
  ])("formats %s as %s", (value, text) => {
    expect(formatToken(value)).toBe(text);
  });

  it("truncates instead of rounding up", () => {
    expect(formatToken(99999n * 10n ** 13n)).toBe("0.9999");
  });

  it("shows <0.0001 for tiny non-zero values", () => {
    expect(formatToken(1000n)).toBe("<0.0001");
  });
});

describe("shortAddress", () => {
  it("shortens addresses", () => {
    expect(shortAddress("0x7a3B000000000000000000000000000000091c")).toBe("0x7a3…91c");
  });
});

describe("formatDateTime", () => {
  it("formats block timestamps", () => {
    // 2026-11-08T14:52Z; tests run in UTC.
    expect(formatDateTime(1794149520n)).toBe("Nov 8, 14:52");
  });
});
