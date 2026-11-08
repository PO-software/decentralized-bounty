import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAccount } from "wagmi";

import { useReadChain } from "./useReadChain";

const mocks = vi.hoisted(() => ({ switchChain: vi.fn() }));

vi.mock("wagmi", () => ({
  useAccount: vi.fn(),
  useSwitchChain: () => ({ switchChain: mocks.switchChain }),
}));

const USER1 = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";

function withAccount(account: Partial<ReturnType<typeof useAccount>>) {
  vi.mocked(useAccount).mockReturnValue(account as ReturnType<typeof useAccount>);
  return renderHook(() => useReadChain()).result.current;
}

// Tests run as a development build: the default chain is the local Hardhat chain.
describe("useReadChain", () => {
  beforeEach(() => mocks.switchChain.mockClear());

  it("reads the default chain when no wallet is connected", () => {
    const read = withAccount({ isConnected: false, address: undefined, chainId: undefined });

    expect(read.chainId).toBe(31337);
    expect(read.isWrongNetwork).toBe(false);
    expect(read.deployment?.shop).toBe("0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512");
  });

  it("reads the wallet's chain when the app supports it", () => {
    const read = withAccount({ isConnected: true, address: USER1, chainId: 11155111 });

    expect(read.chainId).toBe(11155111);
    expect(read.chainName).toBe("Sepolia");
    expect(read.account).toBe(USER1);
    expect(read.isWrongNetwork).toBe(false);
    expect(read.deployment).toBeUndefined();
  });

  it("flags a wallet on an unsupported chain and falls back to the default chain", () => {
    const read = withAccount({ isConnected: true, address: USER1, chainId: 1 });

    expect(read.isWrongNetwork).toBe(true);
    expect(read.chainId).toBe(31337);
    expect(read.defaultChainName).toBe("Hardhat");

    read.switchToDefault();
    expect(mocks.switchChain).toHaveBeenCalledWith({ chainId: 31337 });
  });
});
