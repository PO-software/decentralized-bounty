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
import { useClaim } from "./useClaim";

const mocks = vi.hoisted(() => ({ writeContractAsync: vi.fn(), waitForReceipt: vi.fn(), invalidate: vi.fn(), remove: vi.fn() }));

vi.mock("wagmi", () => ({
  useConfig: () => ({}),
  useWriteContract: () => ({ writeContractAsync: mocks.writeContractAsync }),
}));
vi.mock("wagmi/actions", () => ({ getPublicClient: () => ({ waitForTransactionReceipt: mocks.waitForReceipt }) }));
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: mocks.invalidate, removeQueries: mocks.remove }),
}));

const BOUNTY_MANAGER: Address = "0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0";
const USER1: Address = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const USER2: Address = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC";
const CLAIM_HASH: Hash = `0x${"56".repeat(32)}`;
const LINT = 10n ** 18n;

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

const amountData = (amount: bigint) => encodeAbiParameters([{ type: "uint256" }], [amount]);
const submissionClaimed = (hunter: Address, bountyId: bigint, submissionId: bigint, amount: bigint) => ({
  address: BOUNTY_MANAGER,
  topics: encodeEventTopics({ abi: bountyManagerAbi, eventName: "SubmissionClaimed", args: { hunter, bountyId, submissionId } }),
  data: amountData(amount),
});
const reviewerClaimed = (reviewer: Address, bountyId: bigint, amount: bigint) => ({
  address: BOUNTY_MANAGER,
  topics: encodeEventTopics({ abi: bountyManagerAbi, eventName: "ReviewerBountyClaimed", args: { reviewer, bountyId } }),
  data: amountData(amount),
});
const ownerClaimed = (owner: Address, bountyId: bigint, amount: bigint) => ({
  address: BOUNTY_MANAGER,
  topics: encodeEventTopics({ abi: bountyManagerAbi, eventName: "OwnerBountyClaimed", args: { owner, bountyId } }),
  data: amountData(amount),
});

const mined = (logs: unknown[], status = "success") =>
  ({ status, transactionHash: CLAIM_HASH, logs }) as unknown as TransactionReceipt;

describe("useClaim", () => {
  beforeEach(() => {
    mocks.writeContractAsync.mockReset().mockResolvedValue(CLAIM_HASH);
    mocks.waitForReceipt.mockReset().mockResolvedValue(mined([submissionClaimed(USER1, 7n, 2n, 205n * LINT)]));
    mocks.invalidate.mockReset();
    mocks.remove.mockReset();
  });

  it("sends the hunter's claim and reads the amount from the receipt", async () => {
    const { result } = renderHook(() => useClaim(read));

    await act(() => result.current.claim(7n, { role: "hunter", submissionId: 2n }));

    expect(mocks.writeContractAsync).toHaveBeenCalledExactlyOnceWith({
      address: BOUNTY_MANAGER,
      abi: expect.arrayContaining([...bountyManagerAbi]),
      functionName: "submissionClaim",
      args: [7n, 2n],
      chainId: 31337,
    });
    expect(result.current.state).toEqual({ status: "success", hash: CLAIM_HASH, result: { amount: 205n * LINT } });
  });

  it("sends the reviewer's and the owner's claim, with the bounty id only", async () => {
    mocks.waitForReceipt
      .mockResolvedValueOnce(mined([reviewerClaimed(USER1, 7n, 5n * LINT)]))
      .mockResolvedValueOnce(mined([ownerClaimed(USER1, 7n, 200n * LINT)]));
    const { result } = renderHook(() => useClaim(read));

    await act(() => result.current.claim(7n, { role: "reviewer" }));
    expect(result.current.state).toMatchObject({ status: "success", result: { amount: 5n * LINT } });
    await act(() => result.current.claim(7n, { role: "owner" }));
    expect(result.current.state).toMatchObject({ status: "success", result: { amount: 200n * LINT } });

    expect(mocks.writeContractAsync.mock.calls.map(([call]) => [call.functionName, call.args])).toEqual([
      ["reviewerBountyClaim", [7n]],
      ["ownerBountyClaim", [7n]],
    ]);
  });

  it("fails when the receipt lacks this wallet's claim of this share", async () => {
    mocks.waitForReceipt.mockResolvedValue(
      mined([submissionClaimed(USER2, 7n, 2n, 205n * LINT), submissionClaimed(USER1, 7n, 1n, 5n * LINT)]),
    );
    const onClaimed = vi.fn();
    const { result } = renderHook(() => useClaim(read));

    await act(() => result.current.claim(7n, { role: "hunter", submissionId: 2n }, onClaimed));

    expect(result.current.state).toEqual({
      status: "error",
      message: "The transaction was replaced or cancelled. Nothing was claimed.",
      hash: CLAIM_HASH,
    });
    expect(onClaimed).not.toHaveBeenCalled();
  });

  it("refreshes every share, the profile list and the balance once confirmed, then calls back", async () => {
    const onClaimed = vi.fn();
    const { result } = renderHook(() => useClaim(read));

    await act(() => result.current.claim(7n, { role: "hunter", submissionId: 2n }, onClaimed));

    expect(mocks.invalidate).toHaveBeenCalledWith({ queryKey: ["share"] });
    expect(mocks.invalidate).toHaveBeenCalledWith({ queryKey: ["myShares"] });
    expect(mocks.invalidate).toHaveBeenCalledWith({ queryKey: ["readContract"] });
    expect(onClaimed).toHaveBeenCalledOnce();
  });

  it("drops the shares cached by pages not on screen, so they never show a claim already made", async () => {
    const { result } = renderHook(() => useClaim(read));

    await act(() => result.current.claim(7n, { role: "hunter", submissionId: 2n }));

    expect(mocks.remove).toHaveBeenCalledWith({ queryKey: ["share"], type: "inactive" });
    expect(mocks.remove).toHaveBeenCalledWith({ queryKey: ["myShares"], type: "inactive" });
  });

  it("changes nothing when the claim is rejected in the wallet", async () => {
    mocks.writeContractAsync.mockRejectedValueOnce(new UserRejectedRequestError(new Error("rejected")));
    const onClaimed = vi.fn();
    const { result } = renderHook(() => useClaim(read));

    await act(() => result.current.claim(7n, { role: "owner" }, onClaimed));

    expect(result.current.state).toMatchObject({ status: "error" });
    expect(mocks.invalidate).not.toHaveBeenCalled();
    expect(mocks.remove).not.toHaveBeenCalled();
    expect(onClaimed).not.toHaveBeenCalled();
  });
});
