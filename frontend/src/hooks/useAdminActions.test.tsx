import { act, renderHook } from "@testing-library/react";
import type { Address, Hash, TransactionReceipt } from "viem";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { bountyManagerAbi, shopAbi } from "../contracts";
import { useAdminActions } from "./useAdminActions";
import type { ReadChain } from "./useReadChain";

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

const SHOP: Address = "0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512";
const BOUNTY_MANAGER: Address = "0x5FbDB2315678afecb367f032d93F642f64180aa3";
const ADMIN: Address = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const USER2: Address = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC";
const HASH: Hash = `0x${"ef".repeat(32)}`;

const read: ReadChain = {
  chainId: 31337,
  chainName: "Hardhat",
  account: ADMIN,
  isConnected: true,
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
};

function setup() {
  const callbacks = { onReviewersChanged: vi.fn(), onWithdrawn: vi.fn(), onRuleChanged: vi.fn() };
  const { result } = renderHook(() => useAdminActions(read, callbacks));
  return { result, ...callbacks };
}

describe("useAdminActions", () => {
  beforeEach(() => {
    mocks.writeContractAsync.mockReset().mockResolvedValue(HASH);
    mocks.waitForReceipt.mockReset().mockResolvedValue({ status: "success", transactionHash: HASH } as TransactionReceipt);
  });

  it("adds a reviewer on the bounty manager, then refreshes the list", async () => {
    const { result, onReviewersChanged, onWithdrawn } = setup();

    await act(() => result.current.addReviewer(USER2));

    expect(mocks.writeContractAsync).toHaveBeenCalledWith({
      address: BOUNTY_MANAGER,
      abi: bountyManagerAbi,
      functionName: "addReviewerToWhitelist",
      args: [USER2],
      chainId: 31337,
    });
    expect(result.current.reviewerTx).toEqual({ status: "success", hash: HASH, result: { reviewer: USER2, added: true } });
    expect(onReviewersChanged).toHaveBeenCalledOnce();
    expect(onWithdrawn).not.toHaveBeenCalled();
  });

  it("removes a reviewer on the bounty manager, then refreshes the list", async () => {
    const { result, onReviewersChanged } = setup();

    await act(() => result.current.removeReviewer(USER2));

    expect(mocks.writeContractAsync).toHaveBeenCalledWith(
      expect.objectContaining({ address: BOUNTY_MANAGER, functionName: "removeReviewerFromWhitelist", args: [USER2] }),
    );
    expect(result.current.reviewerTx).toEqual({ status: "success", hash: HASH, result: { reviewer: USER2, added: false } });
    expect(onReviewersChanged).toHaveBeenCalledOnce();
  });

  it("withdraws the shop's ETH, keeps the amount for the message, then refreshes the balance", async () => {
    const { result, onWithdrawn, onReviewersChanged } = setup();

    await act(() => result.current.withdraw(15n * 10n ** 17n));

    expect(mocks.writeContractAsync).toHaveBeenCalledWith({
      address: SHOP,
      abi: shopAbi,
      functionName: "withdraw",
      chainId: 31337,
    });
    expect(result.current.withdrawTx).toEqual({ status: "success", hash: HASH, result: { amount: 15n * 10n ** 17n } });
    expect(onWithdrawn).toHaveBeenCalledOnce();
    expect(onReviewersChanged).not.toHaveBeenCalled();
  });

  it.each([
    [true, "pause"],
    [false, "unpause"],
  ] as const)("sets sales paused: %s on the shop with %s, and keeps it for the message", async (paused, functionName) => {
    const { result } = setup();

    await act(() => result.current.setSalesPaused(paused));

    expect(mocks.writeContractAsync).toHaveBeenCalledWith({ address: SHOP, abi: shopAbi, functionName, chainId: 31337 });
    expect(result.current.pauseTx).toEqual({ status: "success", hash: HASH, result: { paused } });
  });

  it("tracks the reviewer and withdrawal transactions separately", async () => {
    const { result } = setup();

    await act(() => result.current.addReviewer(USER2));

    expect(result.current.reviewerTx.status).toBe("success");
    expect(result.current.withdrawTx).toEqual({ status: "idle" });
  });

  it.each([
    ["maxReviewers", 7n, "setMaxReviewersCount", 7],
    ["maxSubmissions", 3000n, "setMaxSubmissionsCount", 3000n],
    ["registrationDelay", 86400n, "setMinDelayForReviewersRegistration", 86400n],
    ["openDelay", 43200n, "setMinDelayForOpenBounty", 43200n],
    ["reviewDelay", 259200n, "setMinDelayForBountyReview", 259200n],
    ["minFee", 10n ** 18n, "setMinReviewersFees", 10n ** 18n],
    ["hunterStake", 0n, "setHuntersStake", 0n],
    ["creationFee", 10n ** 19n, "setBountyFees", 10n ** 19n],
  ] as const)("changes the %s rule with %s, then refreshes the rules", async (rule, value, functionName, arg) => {
    const { result, onRuleChanged } = setup();

    await act(() => result.current.setRule(rule, value));

    expect(mocks.writeContractAsync).toHaveBeenCalledWith({
      address: BOUNTY_MANAGER,
      abi: bountyManagerAbi,
      functionName,
      args: [arg],
      chainId: 31337,
    });
    expect(result.current.ruleTx).toEqual({ status: "success", hash: HASH, result: { rule, value } });
    expect(onRuleChanged).toHaveBeenCalledExactlyOnceWith(rule);
  });
});
