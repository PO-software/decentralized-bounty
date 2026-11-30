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

import { bountyManagerAbi } from "../contracts";
import type { ReadChain } from "./useReadChain";
import { useScore } from "./useScore";

const mocks = vi.hoisted(() => ({ writeContractAsync: vi.fn(), waitForReceipt: vi.fn() }));

vi.mock("@tanstack/react-query", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-query")>()),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));
vi.mock("wagmi", () => ({
  useConfig: () => ({}),
  useWriteContract: () => ({ writeContractAsync: mocks.writeContractAsync }),
}));
vi.mock("wagmi/actions", () => ({
  getPublicClient: () => ({ waitForTransactionReceipt: mocks.waitForReceipt }),
}));

const BOUNTY_MANAGER: Address = "0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0";
const USER1: Address = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const USER2: Address = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC";
const SCORE_HASH: Hash = `0x${"56".repeat(32)}`;

const read: ReadChain = {
  chainId: 31337,
  chainName: "Hardhat",
  account: USER1,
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

const reviewedLog = (reviewer: Address, bountyId: bigint, submissionId: bigint, score: number) => ({
  address: BOUNTY_MANAGER,
  topics: encodeEventTopics({
    abi: bountyManagerAbi,
    eventName: "SubmissionReviewed",
    args: { reviewer, bountyId, submissionId },
  }),
  data: encodeAbiParameters([{ type: "uint8" }], [score]),
});

const mined = (hash: Hash, logs: unknown[] = [], status = "success") =>
  ({ status, transactionHash: hash, logs }) as unknown as TransactionReceipt;

describe("useScore", () => {
  beforeEach(() => {
    mocks.writeContractAsync.mockReset().mockResolvedValue(SCORE_HASH);
    mocks.waitForReceipt.mockReset().mockResolvedValue(mined(SCORE_HASH, [reviewedLog(USER1, 7n, 2n, 3)]));
  });

  it("sends review(bountyId, submissionId, score) in one transaction", async () => {
    const onScored = vi.fn();
    const { result } = renderHook(() => useScore(read));

    await act(() => result.current.send(7n, 2n, 3, onScored));

    expect(mocks.writeContractAsync).toHaveBeenCalledExactlyOnceWith({
      address: BOUNTY_MANAGER,
      abi: expect.arrayContaining([...bountyManagerAbi]),
      functionName: "review",
      args: [7n, 2n, 3],
      chainId: 31337,
    });
    expect(result.current.state).toEqual({ status: "success", hash: SCORE_HASH, result: { submissionId: 2n, score: 3 } });
    expect(onScored).toHaveBeenCalledOnce();
  });

  it("counts a receipt without this wallet's score as replaced", async () => {
    mocks.waitForReceipt.mockResolvedValue(mined(SCORE_HASH, [reviewedLog(USER2, 7n, 2n, 3), reviewedLog(USER1, 7n, 1n, 3)]));
    const onScored = vi.fn();
    const { result } = renderHook(() => useScore(read));

    await act(() => result.current.send(7n, 2n, 3, onScored));

    expect(result.current.state).toEqual({
      status: "error",
      message: "The transaction was replaced or cancelled. Your score wasn't recorded.",
      hash: SCORE_HASH,
    });
    expect(onScored).not.toHaveBeenCalled();
  });

  it("counts a receipt with this wallet's score of another bounty as replaced", async () => {
    mocks.waitForReceipt.mockResolvedValue(mined(SCORE_HASH, [reviewedLog(USER1, 8n, 2n, 3)]));
    const { result } = renderHook(() => useScore(read));

    await act(() => result.current.send(7n, 2n, 3));

    expect(result.current.state).toMatchObject({
      status: "error",
      message: "The transaction was replaced or cancelled. Your score wasn't recorded.",
    });
  });

  it("says so when the wallet rejects", async () => {
    mocks.writeContractAsync.mockRejectedValueOnce(new UserRejectedRequestError(new Error("rejected")));
    const { result } = renderHook(() => useScore(read));

    await act(() => result.current.send(7n, 2n, 3));

    expect(result.current.state).toEqual({
      status: "error",
      message: "You rejected the transaction in your wallet. Nothing was spent.",
    });
  });

  it("resets the score's transaction", async () => {
    const { result } = renderHook(() => useScore(read));
    await act(() => result.current.send(7n, 2n, 3));

    act(() => result.current.reset());

    expect(result.current.state).toEqual({ status: "idle" });
  });
});
