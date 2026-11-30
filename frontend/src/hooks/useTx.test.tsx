import { act, renderHook } from "@testing-library/react";
import { type Address, type Hash, type TransactionReceipt, UserRejectedRequestError } from "viem";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ReadChain } from "./useReadChain";
import { useTx } from "./useTx";

const mocks = vi.hoisted(() => ({ waitForReceipt: vi.fn(), invalidate: vi.fn() }));

vi.mock("@tanstack/react-query", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-query")>()),
  useQueryClient: () => ({ invalidateQueries: mocks.invalidate }),
}));

vi.mock("wagmi", () => ({ useConfig: () => ({}) }));
// viem's public-client wait returns reverted receipts as-is (wagmi's action would throw instead).
vi.mock("wagmi/actions", () => ({
  getPublicClient: () => ({ waitForTransactionReceipt: mocks.waitForReceipt }),
}));

const USER1: Address = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const USER2: Address = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC";
const HASH: Hash = `0x${"cd".repeat(32)}`;

const read = (account: Address = USER1, chainId: ReadChain["chainId"] = 31337): ReadChain => ({
  chainId,
  chainName: "Hardhat",
  account,
  isConnected: true,
  isWrongNetwork: false,
  deployment: undefined,
  defaultChainName: "Hardhat",
  switchToDefault: () => {},
});

const receipt = (status: "success" | "reverted") => ({ status, transactionHash: HASH }) as unknown as TransactionReceipt;

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

describe("useTx", () => {
  beforeEach(() => {
    mocks.waitForReceipt.mockReset();
    mocks.invalidate.mockReset();
  });

  it("re-reads every balance and the history once a transaction is confirmed", async () => {
    mocks.waitForReceipt.mockResolvedValue(receipt("success"));
    const order: string[] = [];
    mocks.invalidate.mockImplementation(({ queryKey }: { queryKey: string[] }) => order.push(queryKey[0]));
    const { result } = renderHook(() => useTx<{ ok: true }>(read()));

    await act(() => result.current.run(async () => HASH, () => ({ ok: true }), () => order.push("onConfirmed")));

    expect(mocks.invalidate).toHaveBeenCalledWith({ queryKey: ["readContract"] });
    expect(mocks.invalidate).toHaveBeenCalledWith({ queryKey: ["history"] });
    expect(order.at(-1)).toBe("onConfirmed");
  });

  it("re-reads nothing when the transaction fails or is rejected", async () => {
    const { result } = renderHook(() => useTx<{ ok: true }>(read()));

    mocks.waitForReceipt.mockResolvedValue(receipt("reverted"));
    await act(() => result.current.run(async () => HASH, () => ({ ok: true })));
    await act(() =>
      result.current.run(
        async () => {
          throw new UserRejectedRequestError(new Error("rejected"));
        },
        () => ({ ok: true }),
      ),
    );

    expect(mocks.invalidate).not.toHaveBeenCalled();
  });


  it("goes wallet → mining → success, keeps the result and calls onConfirmed with it", async () => {
    const signed = deferred<Hash>();
    const mined = deferred<TransactionReceipt>();
    mocks.waitForReceipt.mockReturnValue(mined.promise);
    const onConfirmed = vi.fn();
    const { result } = renderHook(() => useTx<{ reviewer: Address }>(read()));

    let done!: Promise<unknown>;
    act(() => {
      done = result.current.run(() => signed.promise, () => ({ reviewer: USER2 }), onConfirmed);
    });
    expect(result.current.state).toEqual({ status: "wallet" });

    await act(async () => signed.resolve(HASH));
    expect(result.current.state).toEqual({ status: "mining", hash: HASH });
    expect(mocks.waitForReceipt).toHaveBeenCalledWith({ hash: HASH });
    expect(onConfirmed).not.toHaveBeenCalled();

    await act(async () => {
      mined.resolve(receipt("success"));
      await done;
    });
    expect(result.current.state).toEqual({ status: "success", hash: HASH, result: { reviewer: USER2 } });
    expect(onConfirmed).toHaveBeenCalledExactlyOnceWith({ reviewer: USER2 });
  });

  it("builds the result from the confirmed receipt", async () => {
    mocks.waitForReceipt.mockResolvedValue(receipt("success"));
    const onConfirmed = vi.fn();
    const { result } = renderHook(() => useTx<Hash>(read()));

    await act(() => result.current.run(async () => HASH, (mined) => mined.transactionHash, onConfirmed));

    expect(result.current.state).toEqual({ status: "success", hash: HASH, result: HASH });
    expect(onConfirmed).toHaveBeenCalledExactlyOnceWith(HASH);
  });

  it("reports a reverted transaction as an error with its hash, without calling onConfirmed", async () => {
    mocks.waitForReceipt.mockResolvedValue(receipt("reverted"));
    const onConfirmed = vi.fn();
    const { result } = renderHook(() => useTx<null>(read()));

    await act(() => result.current.run(async () => HASH, () => null, onConfirmed));

    expect(result.current.state).toEqual({
      status: "error",
      message: "The transaction failed on-chain. Nothing changed.",
      hash: HASH,
    });
    expect(onConfirmed).not.toHaveBeenCalled();
  });

  it("explains a rejection in the wallet, with no hash", async () => {
    const { result } = renderHook(() => useTx<null>(read()));

    await act(() =>
      result.current.run(
        async () => {
          throw new UserRejectedRequestError(new Error("rejected"));
        },
        () => null,
      ),
    );

    expect(result.current.state).toEqual({
      status: "error",
      message: "You rejected the transaction in your wallet. Nothing was spent.",
    });
  });

  it("resolves to the result on success, and to undefined when it reverts or the wallet refuses", async () => {
    const { result } = renderHook(() => useTx<{ amount: bigint }>(read()));

    mocks.waitForReceipt.mockResolvedValue(receipt("success"));
    let outcome: { amount: bigint } | undefined;
    await act(async () => {
      outcome = await result.current.run(async () => HASH, () => ({ amount: 5n }));
    });
    expect(outcome).toEqual({ amount: 5n });

    mocks.waitForReceipt.mockResolvedValue(receipt("reverted"));
    await act(async () => {
      outcome = await result.current.run(async () => HASH, () => ({ amount: 5n }));
    });
    expect(outcome).toBeUndefined();

    await act(async () => {
      outcome = await result.current.run(
        async () => {
          throw new UserRejectedRequestError(new Error("rejected"));
        },
        () => ({ amount: 5n }),
      );
    });
    expect(outcome).toBeUndefined();
  });

  it("goes back to idle when the account or the chain changes", async () => {
    mocks.waitForReceipt.mockResolvedValue(receipt("success"));
    const { result, rerender } = renderHook(({ r }) => useTx<null>(r), { initialProps: { r: read(USER1) } });
    await act(() => result.current.run(async () => HASH, () => null));
    expect(result.current.state.status).toBe("success");

    rerender({ r: read(USER2) });
    expect(result.current.state).toEqual({ status: "idle" });

    await act(() => result.current.run(async () => HASH, () => null));
    rerender({ r: read(USER2, 11155111) });
    expect(result.current.state).toEqual({ status: "idle" });
  });

  it("goes back to idle on reset", async () => {
    mocks.waitForReceipt.mockResolvedValue(receipt("success"));
    const { result } = renderHook(() => useTx<null>(read()));
    await act(() => result.current.run(async () => HASH, () => null));

    act(() => result.current.reset());

    expect(result.current.state).toEqual({ status: "idle" });
  });
});
