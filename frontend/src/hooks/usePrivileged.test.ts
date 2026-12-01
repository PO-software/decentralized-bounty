import { renderHook } from "@testing-library/react";
import type { Address } from "viem";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { type AdminRights, useAdmin } from "./useAdmin";
import { usePrivileged } from "./usePrivileged";
import type { ReadChain } from "./useReadChain";
import { useReviewers } from "./useReviewers";

vi.mock("./useAdmin", () => ({ useAdmin: vi.fn() }));
vi.mock("./useReviewers", () => ({ useReviewers: vi.fn() }));

const USER1: Address = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const USER2: Address = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC";

const read = (account?: Address): ReadChain => ({
  chainId: 31337,
  chainName: "Hardhat",
  account,
  isConnected: account !== undefined,
  isWrongNetwork: false,
  deployment: undefined,
  defaultChainName: "Hardhat",
  switchToDefault: () => {},
});

const noRights: AdminRights = { isLoading: false, isAdmin: false, ownsShop: false, ownsBountyManager: false };

function setup(p: { account?: Address; rights?: Partial<AdminRights>; pool?: Address[]; poolLoading?: boolean } = {}) {
  vi.mocked(useAdmin).mockReturnValue({ ...noRights, ...p.rights });
  vi.mocked(useReviewers).mockReturnValue({
    reviewers: p.poolLoading ? undefined : (p.pool ?? []),
    isLoading: p.poolLoading ?? false,
    isError: false,
    refetch: () => {},
  });
  return renderHook(() => usePrivileged(read("account" in p ? p.account : USER1))).result.current;
}

describe("usePrivileged", () => {
  beforeEach(() => vi.clearAllMocks());

  it("names the bounty manager's owner the admin", () => {
    expect(setup({ rights: { isAdmin: true, ownsBountyManager: true } })).toEqual({ role: "admin", isLoading: false });
  });

  it("names a wallet in the reviewer pool a reviewer, whatever the address case", () => {
    expect(setup({ pool: [USER2, USER1.toLowerCase() as Address] })).toEqual({ role: "reviewer", isLoading: false });
  });

  it("leaves the shop's owner alone out: the bounty manager doesn't know it", () => {
    expect(setup({ rights: { isAdmin: true, ownsShop: true } })).toEqual({ role: undefined, isLoading: false });
  });

  it("leaves anyone else out", () => {
    expect(setup({ pool: [USER2] })).toEqual({ role: undefined, isLoading: false });
  });

  it("leaves a visitor without a wallet out", () => {
    expect(setup({ account: undefined, pool: [USER1] })).toEqual({ role: undefined, isLoading: false });
  });

  it("is loading while the owner or the pool loads", () => {
    expect(setup({ rights: { isLoading: true } }).isLoading).toBe(true);
    expect(setup({ poolLoading: true }).isLoading).toBe(true);
  });
});
