import type { Address, Hex } from "viem";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { lockedCommit, rememberLockedCommit } from "./lockedCommit";

const USER1: Address = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const USER2: Address = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC";
const SHA1: Hex = `0x${"a1".repeat(20)}`;
const MANAGER: Address = "0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512";
const KEY = { chainId: 31337, bountyManager: MANAGER, bountyId: 3n, account: USER1 };

describe("lockedCommit", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it("remembers a locked commit per chain, bounty and account", () => {
    rememberLockedCommit(KEY, SHA1);

    expect(lockedCommit(KEY)).toBe(SHA1);
    expect(lockedCommit({ ...KEY, account: USER1.toLowerCase() as Address })).toBe(SHA1);
    expect(lockedCommit({ ...KEY, bountyId: 4n })).toBeUndefined();
    expect(lockedCommit({ ...KEY, chainId: 11155111 })).toBeUndefined();
    expect(lockedCommit({ ...KEY, account: USER2 })).toBeUndefined();
  });

  it("keeps a redeployed manager's bounty apart: bounty ids restart at 1", () => {
    rememberLockedCommit(KEY, SHA1);

    expect(lockedCommit({ ...KEY, bountyManager: "0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0" })).toBeUndefined();
    expect(lockedCommit({ ...KEY, bountyManager: MANAGER.toLowerCase() as Address })).toBe(SHA1);
  });

  it("reads nothing, and throws nothing, when storage fails", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });

    expect(() => rememberLockedCommit(KEY, SHA1)).not.toThrow();
    expect(lockedCommit(KEY)).toBeUndefined();
  });

  it("ignores a stored value that isn't a commit hash", () => {
    rememberLockedCommit(KEY, SHA1);
    const [storageKey] = Object.keys(localStorage);
    localStorage.setItem(storageKey!, "not a hash");

    expect(lockedCommit(KEY)).toBeUndefined();
  });
});
