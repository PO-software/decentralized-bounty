import { renderHook } from "@testing-library/react";
import type { Address } from "viem";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useReadContract } from "wagmi";

import { useAdmin } from "./useAdmin";
import type { ReadChain } from "./useReadChain";

vi.mock("wagmi", () => ({ useReadContract: vi.fn() }));

const SHOP: Address = "0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512";
const BOUNTY_MANAGER: Address = "0x5FbDB2315678afecb367f032d93F642f64180aa3";
const ADMIN: Address = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const USER2: Address = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC";

const read = (account?: Address): ReadChain => ({
  chainId: 31337,
  chainName: "Hardhat",
  account,
  isConnected: account !== undefined,
  isWrongNetwork: false,
  deployment: {
    shop: SHOP,
    lintToken: "0xCafac3dD18aC6c6e92c921884f9E4176737C052c",
    bountyManager: BOUNTY_MANAGER,
    shopDeployBlock: 2n,
    bountyManagerDeployBlock: 1n,
  },
  defaultChainName: "Hardhat",
  switchToDefault: () => {},
});

/** Each contract's owner() as the chain answers it; undefined = still loading. */
function owners(byContract: { shop?: Address; bountyManager?: Address }) {
  vi.mocked(useReadContract).mockImplementation(((params: { address?: Address; functionName: string }) => {
    const data = params.address === SHOP ? byContract.shop : params.address === BOUNTY_MANAGER ? byContract.bountyManager : undefined;
    return { data, isPending: data === undefined };
  }) as unknown as typeof useReadContract);
}

describe("useAdmin", () => {
  beforeEach(() => vi.clearAllMocks());

  it("recognizes the owner of both contracts, whatever the address case", () => {
    owners({ shop: ADMIN, bountyManager: ADMIN });

    const rights = renderHook(() => useAdmin(read(ADMIN.toLowerCase() as Address))).result.current;

    expect(rights).toEqual({ isLoading: false, isAdmin: true, ownsShop: true, ownsBountyManager: true });
  });

  it("gives any other wallet no rights", () => {
    owners({ shop: ADMIN, bountyManager: ADMIN });

    expect(renderHook(() => useAdmin(read(USER2))).result.current).toEqual({
      isLoading: false,
      isAdmin: false,
      ownsShop: false,
      ownsBountyManager: false,
    });
  });

  it("treats the owner of one contract as admin of that contract only", () => {
    owners({ shop: USER2, bountyManager: ADMIN });

    expect(renderHook(() => useAdmin(read(ADMIN))).result.current).toEqual({
      isLoading: false,
      isAdmin: true,
      ownsShop: false,
      ownsBountyManager: true,
    });
  });

  it("grants nothing while an owner is still loading", () => {
    owners({ shop: ADMIN });

    expect(renderHook(() => useAdmin(read(ADMIN))).result.current).toEqual({
      isLoading: true,
      isAdmin: false,
      ownsShop: false,
      ownsBountyManager: false,
    });
  });

  it("grants nothing without a connected wallet", () => {
    owners({ shop: ADMIN, bountyManager: ADMIN });

    expect(renderHook(() => useAdmin(read(undefined))).result.current.isAdmin).toBe(false);
  });
});
