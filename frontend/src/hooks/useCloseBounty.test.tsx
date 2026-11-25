import { act, renderHook } from "@testing-library/react";
import { type Address, encodeAbiParameters, encodeEventTopics, type Hash, type TransactionReceipt } from "viem";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { bountyManagerAbi } from "../contracts";
import type { ReadChain } from "./useReadChain";
import { useCloseBounty } from "./useCloseBounty";

const mocks = vi.hoisted(() => ({ writeContractAsync: vi.fn(), waitForReceipt: vi.fn() }));

vi.mock("@tanstack/react-query", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-query")>()),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));
vi.mock("wagmi", () => ({
  useConfig: () => ({}),
  useWriteContract: () => ({ writeContractAsync: mocks.writeContractAsync }),
}));
vi.mock("wagmi/actions", () => ({ getPublicClient: () => ({ waitForTransactionReceipt: mocks.waitForReceipt }) }));

const BOUNTY_MANAGER: Address = "0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0";
const USER6: Address = "0x976EA74026E726554dB657fA54763abd0C3a0aa9";
const CLOSE_HASH: Hash = `0x${"78".repeat(32)}`;

const read: ReadChain = {
  chainId: 31337,
  chainName: "Hardhat",
  account: USER6,
  isConnected: true,
  isWrongNetwork: false,
  deployment: {
    shop: "0xCf7Ed3AccA5a467e9e704C703E8D87F634fB0Fc9",
    lintToken: "0xd8058efe0198ae9dD7D563e1b4938Dcbc86A1F81",
    bountyManager: BOUNTY_MANAGER,
    shopDeployBlock: 3n,
    bountyManagerDeployBlock: 2n,
  },
  defaultChainName: "Hardhat",
  switchToDefault: () => {},
};

const statusUpdate = (id: bigint, state: number) => ({
  address: BOUNTY_MANAGER,
  topics: encodeEventTopics({ abi: bountyManagerAbi, eventName: "BountyStatusUpdate", args: { id } }),
  data: encodeAbiParameters([{ type: "uint8" }], [state]),
});
const mined = (logs: unknown[]) => ({ status: "success", transactionHash: CLOSE_HASH, logs }) as unknown as TransactionReceipt;

describe("useCloseBounty", () => {
  beforeEach(() => {
    mocks.writeContractAsync.mockReset().mockResolvedValue(CLOSE_HASH);
    mocks.waitForReceipt.mockReset();
  });

  it("ends the submissions with openReview", async () => {
    mocks.waitForReceipt.mockResolvedValue(mined([statusUpdate(7n, 2)]));
    const { result } = renderHook(() => useCloseBounty(read));

    await act(() => result.current.close(7n, "openReview"));

    expect(mocks.writeContractAsync).toHaveBeenCalledExactlyOnceWith({
      address: BOUNTY_MANAGER,
      abi: expect.arrayContaining([...bountyManagerAbi]),
      functionName: "openReview",
      args: [7n],
      chainId: 31337,
    });
    expect(result.current.state).toEqual({ status: "success", hash: CLOSE_HASH, result: { state: 2 } });
  });

  it("closes with finalize, and reads the new state from the receipt", async () => {
    mocks.waitForReceipt.mockResolvedValue(mined([statusUpdate(7n, 3)]));
    const { result } = renderHook(() => useCloseBounty(read));

    await act(() => result.current.close(7n, "finalize"));

    expect(mocks.writeContractAsync).toHaveBeenCalledWith(expect.objectContaining({ functionName: "finalize", args: [7n] }));
    expect(result.current.state).toEqual({ status: "success", hash: CLOSE_HASH, result: { state: 3 } });
  });

  it("fails when the receipt lacks this bounty's BountyStatusUpdate", async () => {
    mocks.waitForReceipt.mockResolvedValue(mined([statusUpdate(8n, 3)]));
    const { result } = renderHook(() => useCloseBounty(read));

    await act(() => result.current.close(7n, "finalize"));

    expect(result.current.state).toEqual({
      status: "error",
      message: "The transaction was replaced or cancelled. The bounty didn't move.",
      hash: CLOSE_HASH,
    });
  });
});
