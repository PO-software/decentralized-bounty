import { act, renderHook } from "@testing-library/react";
import { type Address, encodeEventTopics, type Hash, type TransactionReceipt, UserRejectedRequestError } from "viem";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { bountyManagerAbi } from "../contracts";
import { useJoinBounty } from "./useJoinBounty";
import type { ReadChain } from "./useReadChain";

const mocks = vi.hoisted(() => ({ writeContractAsync: vi.fn(), waitForReceipt: vi.fn(), readContract: vi.fn() }));

vi.mock("@tanstack/react-query", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-query")>()),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));
vi.mock("wagmi", () => ({
  useConfig: () => ({}),
  useWriteContract: () => ({ writeContractAsync: mocks.writeContractAsync }),
}));
vi.mock("wagmi/actions", () => ({
  getPublicClient: () => ({ waitForTransactionReceipt: mocks.waitForReceipt, readContract: mocks.readContract }),
}));

const BOUNTY_MANAGER: Address = "0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0";
const LINT_TOKEN: Address = "0xd8058efe0198ae9dD7D563e1b4938Dcbc86A1F81";
const USER1: Address = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const USER2: Address = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC";
const JOIN_HASH: Hash = `0x${"34".repeat(32)}`;
const BOUNTY = { id: 7n };

const read: ReadChain = {
  chainId: 31337,
  chainName: "Hardhat",
  account: USER1,
  isConnected: true,
  isWrongNetwork: false,
  deployment: {
    shop: "0xCf7Ed3AccA5a467e9e704C703E8D87F634fB0Fc9",
    lintToken: LINT_TOKEN,
    bountyManager: BOUNTY_MANAGER,
    shopDeployBlock: 3n,
    bountyManagerDeployBlock: 2n,
  },
  defaultChainName: "Hardhat",
  switchToDefault: () => {},
};

const joinedLog = (reviewer: Address, bountyId: bigint) => ({
  address: BOUNTY_MANAGER,
  topics: encodeEventTopics({ abi: bountyManagerAbi, eventName: "ReviewerJoinedBounty", args: { reviewer, bountyId } }),
  data: "0x",
});

const mined = (hash: Hash, logs: unknown[] = [], status = "success") =>
  ({ status, transactionHash: hash, logs }) as unknown as TransactionReceipt;

/** The function each writeContractAsync call sent, in order. */
const sent = () => mocks.writeContractAsync.mock.calls.map(([call]) => (call as { functionName: string }).functionName);

describe("useJoinBounty", () => {
  beforeEach(() => {
    mocks.writeContractAsync.mockReset().mockResolvedValue(JOIN_HASH);
    mocks.waitForReceipt.mockReset().mockResolvedValue(mined(JOIN_HASH, [joinedLog(USER1, 7n)]));
    mocks.readContract.mockReset().mockResolvedValue(0n);
  });

  it("joins the bounty in one transaction: a seat takes no LINT, so nothing is approved", async () => {
    const { result } = renderHook(() => useJoinBounty(read));

    await act(() => result.current.join(BOUNTY));

    expect(mocks.readContract).not.toHaveBeenCalled(); // no allowance check
    expect(mocks.writeContractAsync).toHaveBeenCalledExactlyOnceWith({
      address: BOUNTY_MANAGER,
      abi: expect.arrayContaining([...bountyManagerAbi]),
      functionName: "reviewerJoinBounty",
      args: [7n],
      chainId: 31337,
    });
    expect(sent()).toEqual(["reviewerJoinBounty"]);
  });

  it("doesn't confirm a join rejected in the wallet", async () => {
    mocks.writeContractAsync.mockRejectedValueOnce(new UserRejectedRequestError(new Error("rejected")));
    const onJoined = vi.fn();
    const { result } = renderHook(() => useJoinBounty(read));

    await act(() => result.current.join(BOUNTY, onJoined));

    expect(result.current.state).toMatchObject({ status: "error" });
    expect(onJoined).not.toHaveBeenCalled();
  });

  it("confirms the join from the receipt's event for this account and bounty", async () => {
    mocks.waitForReceipt.mockResolvedValue(mined(JOIN_HASH, [joinedLog(USER2, 7n), joinedLog(USER1, 7n)]));
    const onJoined = vi.fn();
    const { result } = renderHook(() => useJoinBounty(read));

    await act(() => result.current.join(BOUNTY, onJoined));

    expect(result.current.state).toEqual({ status: "success", hash: JOIN_HASH, result: { bountyId: 7n } });
    expect(onJoined).toHaveBeenCalledOnce();
  });

  it("reports a receipt without the account's join of this bounty as replaced or cancelled", async () => {
    mocks.waitForReceipt.mockResolvedValue(mined(JOIN_HASH, [joinedLog(USER2, 7n), joinedLog(USER1, 8n)]));
    const onJoined = vi.fn();
    const { result } = renderHook(() => useJoinBounty(read));

    await act(() => result.current.join(BOUNTY, onJoined));

    expect(result.current.state).toEqual({
      status: "error",
      message: "The transaction was replaced or cancelled. You didn't join the bounty.",
      hash: JOIN_HASH,
    });
    expect(onJoined).not.toHaveBeenCalled();
  });

  it("resets the join, and has no approval step", async () => {
    const { result } = renderHook(() => useJoinBounty(read));
    await act(() => result.current.join(BOUNTY));

    act(() => result.current.reset());

    expect(result.current.state).toEqual({ status: "idle" });
    expect(result.current).not.toHaveProperty("approval");
  });
});
