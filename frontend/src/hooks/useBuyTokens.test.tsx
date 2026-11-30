import { act, renderHook } from "@testing-library/react";
import {
  type Address,
  encodeAbiParameters,
  encodeEventTopics,
  type Hash,
  type TransactionReceipt,
  UserRejectedRequestError,
} from "viem";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAccount } from "wagmi";

import { shopAbi } from "../contracts";
import { useBuyTokens } from "./useBuyTokens";
import { type ReadChain, useReadChain } from "./useReadChain";

const mocks = vi.hoisted(() => ({ writeContractAsync: vi.fn(), waitForReceipt: vi.fn() }));

vi.mock("wagmi", () => ({
  useConfig: () => ({}),
  useWriteContract: () => ({ writeContractAsync: mocks.writeContractAsync }),
  useAccount: vi.fn(),
  useSwitchChain: () => ({ switchChain: vi.fn() }),
}));
// viem's public-client wait returns reverted receipts as-is (wagmi's action would throw instead).
vi.mock("wagmi/actions", () => ({
  getPublicClient: () => ({ waitForTransactionReceipt: mocks.waitForReceipt }),
}));

const USER1 = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const USER2 = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC";
const SHOP = "0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512";
const HASH: Hash = `0x${"ab".repeat(32)}`;
const HALF_ETH = 5n * 10n ** 17n;
const MINTED = 500n * 10n ** 18n;

const read = (account: Address = USER1): ReadChain => ({
  chainId: 31337,
  chainName: "Hardhat",
  account,
  isConnected: true,
  isWrongNetwork: false,
  deployment: { shop: SHOP, lintToken: "0xCafac3dD18aC6c6e92c921884f9E4176737C052c", bountyManager: "0x5FbDB2315678afecb367f032d93F642f64180aa3", shopDeployBlock: 2n, bountyManagerDeployBlock: 1n },
  defaultChainName: "Hardhat",
  switchToDefault: () => {},
});

const tokenPurchasedLog = (buyer: Address, amount: bigint) => ({
  address: SHOP,
  topics: encodeEventTopics({ abi: shopAbi, eventName: "TokenPurchased", args: { buyer } }),
  data: encodeAbiParameters([{ type: "uint256" }], [amount]),
});

function receipt(status: "success" | "reverted", logs: unknown[] = []) {
  return { status, logs, transactionHash: HASH } as unknown as TransactionReceipt;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

describe("useBuyTokens", () => {
  beforeEach(() => {
    mocks.writeContractAsync.mockReset();
    mocks.waitForReceipt.mockReset();
  });

  it("goes wallet → mining → success", async () => {
    const write = deferred<Hash>();
    const mined = deferred<TransactionReceipt>();
    mocks.writeContractAsync.mockReturnValue(write.promise);
    mocks.waitForReceipt.mockReturnValue(mined.promise);
    const onConfirmed = vi.fn();
    const { result } = renderHook(() => useBuyTokens(read(), onConfirmed));

    let done!: Promise<void>;
    act(() => {
      done = result.current.buy(HALF_ETH);
    });
    expect(result.current.state).toEqual({ status: "wallet" });

    await act(async () => write.resolve(HASH));
    expect(result.current.state).toEqual({ status: "mining", hash: HASH });
    expect(mocks.writeContractAsync).toHaveBeenCalledWith(
      expect.objectContaining({ address: SHOP, functionName: "buy", value: HALF_ETH, chainId: 31337 }),
    );
    expect(mocks.waitForReceipt).toHaveBeenCalledWith(expect.objectContaining({ hash: HASH }));

    await act(async () => {
      mined.resolve(receipt("success", [tokenPurchasedLog(USER2, 1n), tokenPurchasedLog(USER1, MINTED)]));
      await done;
    });
    expect(result.current.state).toEqual({ status: "success", hash: HASH, minted: MINTED, paid: HALF_ETH });
    expect(onConfirmed).toHaveBeenCalledOnce();
  });

  it("reports a rejection", async () => {
    mocks.writeContractAsync.mockRejectedValue(new UserRejectedRequestError(new Error("denied")));
    const { result } = renderHook(() => useBuyTokens(read(), vi.fn()));

    await act(() => result.current.buy(HALF_ETH));

    expect(result.current.state).toEqual({
      status: "error",
      message: "You rejected the transaction in your wallet. Nothing was spent.",
    });
  });

  it("reports a reverted receipt as an error", async () => {
    mocks.writeContractAsync.mockResolvedValue(HASH);
    mocks.waitForReceipt.mockResolvedValue(receipt("reverted"));
    const onConfirmed = vi.fn();
    const { result } = renderHook(() => useBuyTokens(read(), onConfirmed));

    await act(() => result.current.buy(HALF_ETH));

    expect(result.current.state).toEqual({
      status: "error",
      message: "The transaction failed on-chain. Nothing was bought.",
      hash: HASH,
    });
    expect(onConfirmed).not.toHaveBeenCalled();
  });

  it("reports a mined transaction without a purchase (cancelled or replaced) as an error", async () => {
    mocks.writeContractAsync.mockResolvedValue(HASH);
    mocks.waitForReceipt.mockResolvedValue(receipt("success", []));
    const onConfirmed = vi.fn();
    const { result } = renderHook(() => useBuyTokens(read(), onConfirmed));

    await act(() => result.current.buy(HALF_ETH));

    expect(result.current.state).toEqual({
      status: "error",
      message: "The transaction was replaced or cancelled. Nothing was bought.",
      hash: HASH,
    });
    expect(onConfirmed).not.toHaveBeenCalled();
  });

  it("resets to idle when the account or chain changes", async () => {
    mocks.writeContractAsync.mockResolvedValue(HASH);
    mocks.waitForReceipt.mockResolvedValue(receipt("success", [tokenPurchasedLog(USER1, MINTED)]));
    const { result, rerender } = renderHook(({ chain }) => useBuyTokens(chain, vi.fn()), {
      initialProps: { chain: read(USER1) },
    });
    await act(() => result.current.buy(HALF_ETH));
    expect(result.current.state.status).toBe("success");

    rerender({ chain: read(USER2) });
    expect(result.current.state).toEqual({ status: "idle" });

    rerender({ chain: { ...read(USER1), chainId: 11155111 } });
    expect(result.current.state).toEqual({ status: "idle" });

    // Coming back to the first account doesn't bring the old message back.
    rerender({ chain: read(USER1) });
    expect(result.current.state).toEqual({ status: "idle" });
  });

  it("resets to idle when the wallet moves to an unsupported network", async () => {
    mocks.writeContractAsync.mockResolvedValue(HASH);
    mocks.waitForReceipt.mockResolvedValue(receipt("success", [tokenPurchasedLog(USER1, MINTED)]));
    const onLocalChain = { isConnected: true, address: USER1, chainId: 31337 };
    vi.mocked(useAccount).mockReturnValue(onLocalChain as ReturnType<typeof useAccount>);
    const { result, rerender } = renderHook(() => useBuyTokens(useReadChain(), vi.fn()));
    await act(() => result.current.buy(HALF_ETH));
    expect(result.current.state.status).toBe("success");

    // Mainnet isn't supported: reads fall back to the same default chain, but the message must go.
    vi.mocked(useAccount).mockReturnValue({ ...onLocalChain, chainId: 1 } as ReturnType<typeof useAccount>);
    rerender();

    expect(result.current.state).toEqual({ status: "idle" });
  });
});
