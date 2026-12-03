import { renderHook } from "@testing-library/react";
import type { Address } from "viem";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useBalance } from "wagmi";

import type { ReadChain } from "./useReadChain";
import { useShopEth } from "./useShopEth";

vi.mock("wagmi", () => ({ useBalance: vi.fn() }));

const SHOP: Address = "0x5FbDB2315678afecb367f032d93F642f64180aa3";
const USER1: Address = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const refetch = vi.fn();

const read = (deployed: boolean): ReadChain => ({
  chainId: 31337,
  chainName: "Hardhat",
  account: USER1,
  isConnected: true,
  isWrongNetwork: false,
  deployment: deployed
    ? {
        shop: SHOP,
        lintToken: "0xa16E02E87b7454126E5E10d957A927A7F5B5d2be",
        bountyManager: "0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512",
        shopDeployBlock: 1n,
        bountyManagerDeployBlock: 2n,
      }
    : undefined,
  defaultChainName: "Hardhat",
  switchToDefault: () => {},
});

describe("useShopEth", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useBalance).mockReturnValue({ data: { value: 3n }, refetch } as unknown as ReturnType<typeof useBalance>);
  });

  it("reads the shop contract's ETH, not the connected wallet's", () => {
    const { result } = renderHook(() => useShopEth(read(true)));

    expect(useBalance).toHaveBeenCalledWith({ address: SHOP, chainId: 31337, query: { enabled: true } });
    expect(result.current.balance).toBe(3n);
    result.current.refetch();
    expect(refetch).toHaveBeenCalledOnce();
  });

  it("reads nothing where the contracts aren't deployed", () => {
    renderHook(() => useShopEth(read(false)));

    expect(useBalance).toHaveBeenCalledWith({ address: undefined, chainId: 31337, query: { enabled: false } });
  });
});
