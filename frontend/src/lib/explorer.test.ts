import { describe, expect, it } from "vitest";

import { txUrl } from "./explorer";

describe("txUrl", () => {
  it("links Sepolia transactions to Etherscan", () => {
    expect(txUrl(11155111, "0xabc")).toBe("https://sepolia.etherscan.io/tx/0xabc");
  });

  it("has no explorer for the local chain", () => {
    expect(txUrl(31337, "0xabc")).toBeUndefined();
  });
});
