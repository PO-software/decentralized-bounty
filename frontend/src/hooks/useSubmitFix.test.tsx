import { act, renderHook } from "@testing-library/react";
import {
  type Address,
  encodeAbiParameters,
  encodeEventTopics,
  type Hash,
  type Hex,
  type TransactionReceipt,
  UserRejectedRequestError,
} from "viem";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { bountyManagerAbi, lintTokenAbi } from "../contracts";
import { lockedCommit } from "../lib/lockedCommit";
import { commitment } from "../lib/submissions";
import { useSubmitFix } from "./useSubmitFix";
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
const APPROVE_HASH: Hash = `0x${"ab".repeat(32)}`;
const LOCK_HASH: Hash = `0x${"12".repeat(32)}`;
const SEND_HASH: Hash = `0x${"34".repeat(32)}`;
const STAKE = 5n * 10n ** 18n;
const BOUNTY = { id: 7n, hunterStake: STAKE };
const PR_URL = "https://github.com/PO-software/decentralized-bounty-testing/pull/2";
const SHA: Hex = `0x${"ab".repeat(20)}`;
const FIX = { prUrl: PR_URL, commitSha: SHA };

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

const lockedLog = (hunter: Address, bountyId: bigint, submissionId: bigint) => ({
  address: BOUNTY_MANAGER,
  topics: encodeEventTopics({ abi: bountyManagerAbi, eventName: "SubmissionPreRegistered", args: { hunter, bountyId, submissionId } }),
  data: "0x",
});

const openedLog = (hunter: Address, bountyId: bigint, submissionId: bigint) => ({
  address: BOUNTY_MANAGER,
  topics: encodeEventTopics({ abi: bountyManagerAbi, eventName: "SubmissionOpened", args: { hunter, bountyId, submissionId } }),
  data: encodeAbiParameters([{ type: "bytes20" }, { type: "string" }], [SHA, PR_URL]),
});

const mined = (hash: Hash, logs: unknown[] = [], status = "success") =>
  ({ status, transactionHash: hash, logs }) as unknown as TransactionReceipt;

/** The function each writeContractAsync call sent, in order. */
const sent = () => mocks.writeContractAsync.mock.calls.map(([call]) => (call as { functionName: string }).functionName);

describe("useSubmitFix", () => {
  beforeEach(() => {
    localStorage.clear();
    mocks.writeContractAsync.mockReset().mockImplementation(async ({ functionName }: { functionName: string }) =>
      functionName === "approve" ? APPROVE_HASH : functionName === "preRegisterSubmission" ? LOCK_HASH : SEND_HASH,
    );
    mocks.waitForReceipt.mockReset().mockImplementation(async ({ hash }: { hash: Hash }) =>
      hash === APPROVE_HASH
        ? mined(APPROVE_HASH)
        : hash === LOCK_HASH
          ? mined(LOCK_HASH, [lockedLog(USER1, 7n, 2n)])
          : mined(SEND_HASH, [openedLog(USER1, 7n, 2n)]),
    );
    mocks.readContract.mockReset().mockResolvedValue(0n);
  });

  describe("lock", () => {
    it("approves exactly the bounty's hunter stake, then pre-registers the hash of the commit and this wallet", async () => {
      const { result } = renderHook(() => useSubmitFix(read));

      await act(() => result.current.lock(BOUNTY, SHA));

      expect(mocks.readContract).toHaveBeenCalledWith({
        address: LINT_TOKEN,
        abi: lintTokenAbi,
        functionName: "allowance",
        args: [USER1, BOUNTY_MANAGER],
      });
      expect(mocks.writeContractAsync).toHaveBeenNthCalledWith(1, {
        address: LINT_TOKEN,
        abi: lintTokenAbi,
        functionName: "approve",
        args: [BOUNTY_MANAGER, STAKE],
        chainId: 31337,
      });
      expect(mocks.writeContractAsync).toHaveBeenNthCalledWith(2, {
        address: BOUNTY_MANAGER,
        abi: expect.arrayContaining([...bountyManagerAbi]),
        functionName: "preRegisterSubmission",
        args: [7n, commitment(SHA, USER1)],
        chainId: 31337,
      });
      expect(result.current.approval).toEqual({ status: "success", hash: APPROVE_HASH, result: { amount: STAKE } });
    });

    it("decodes the token's errors too (the stake is pulled inside the token)", async () => {
      const { result } = renderHook(() => useSubmitFix(read));

      await act(() => result.current.lock(BOUNTY, SHA));

      const lockCall = mocks.writeContractAsync.mock.calls[1][0] as { abi: readonly { type: string; name?: string }[] };
      const errors = lockCall.abi.filter((item) => item.type === "error").map((item) => item.name);
      expect(errors).toEqual(expect.arrayContaining(["ERC20InsufficientBalance", "ERC20InsufficientAllowance"]));
    });

    it("skips the approval when the allowance already covers the stake", async () => {
      mocks.readContract.mockResolvedValue(STAKE);
      const { result } = renderHook(() => useSubmitFix(read));

      await act(() => result.current.lock(BOUNTY, SHA));

      expect(sent()).toEqual(["preRegisterSubmission"]);
      expect(result.current.approval).toEqual({ status: "idle" });
    });

    it("doesn't lock when the approval is rejected in the wallet", async () => {
      mocks.writeContractAsync.mockRejectedValueOnce(new UserRejectedRequestError(new Error("rejected")));
      const onLocked = vi.fn();
      const { result } = renderHook(() => useSubmitFix(read));

      await act(() => result.current.lock(BOUNTY, SHA, onLocked));

      expect(sent()).toEqual(["approve"]);
      expect(result.current.lockState).toEqual({ status: "idle" });
      expect(onLocked).not.toHaveBeenCalled();
    });

    it("reads the submission id from the receipt's pre-registration for this wallet and bounty, and remembers the commit", async () => {
      mocks.waitForReceipt.mockImplementation(async ({ hash }: { hash: Hash }) =>
        hash === APPROVE_HASH ? mined(APPROVE_HASH) : mined(LOCK_HASH, [lockedLog(USER2, 7n, 1n), lockedLog(USER1, 7n, 2n)]),
      );
      const onLocked = vi.fn();
      const { result } = renderHook(() => useSubmitFix(read));

      await act(() => result.current.lock(BOUNTY, SHA, onLocked));

      expect(result.current.lockState).toEqual({
        status: "success",
        hash: LOCK_HASH,
        result: { bountyId: 7n, submissionId: 2n },
      });
      expect(onLocked).toHaveBeenCalledOnce();
      expect(lockedCommit({ chainId: 31337, bountyManager: BOUNTY_MANAGER, bountyId: 7n, account: USER1 })).toBe(SHA);
    });

    it("fails the lock when the receipt lacks this wallet's pre-registration to this bounty", async () => {
      mocks.waitForReceipt.mockImplementation(async ({ hash }: { hash: Hash }) =>
        hash === APPROVE_HASH ? mined(APPROVE_HASH) : mined(LOCK_HASH, [lockedLog(USER2, 7n, 1n), lockedLog(USER1, 8n, 1n)]),
      );
      const onLocked = vi.fn();
      const { result } = renderHook(() => useSubmitFix(read));

      await act(() => result.current.lock(BOUNTY, SHA, onLocked));

      expect(result.current.lockState).toEqual({
        status: "error",
        message: "The transaction was replaced or cancelled. Nothing was locked.",
        hash: LOCK_HASH,
      });
      expect(onLocked).not.toHaveBeenCalled();
      expect(lockedCommit({ chainId: 31337, bountyManager: BOUNTY_MANAGER, bountyId: 7n, account: USER1 })).toBeUndefined();
    });
  });

  describe("send", () => {
    it("sends the pull request and its commit once, without approving anything", async () => {
      const onSent = vi.fn();
      const { result } = renderHook(() => useSubmitFix(read));

      await act(() => result.current.send(BOUNTY, 2n, FIX, onSent));

      expect(sent()).toEqual(["submit"]);
      expect(mocks.readContract).not.toHaveBeenCalled();
      expect(mocks.writeContractAsync).toHaveBeenCalledWith({
        address: BOUNTY_MANAGER,
        abi: expect.arrayContaining([...bountyManagerAbi]),
        functionName: "submit",
        args: [7n, 2n, SHA, PR_URL],
        chainId: 31337,
      });
      expect(result.current.sendState).toEqual({
        status: "success",
        hash: SEND_HASH,
        result: { bountyId: 7n, submissionId: 2n },
      });
      expect(onSent).toHaveBeenCalledOnce();
    });

    it("fails the send when the receipt lacks this submission's SubmissionOpened", async () => {
      mocks.waitForReceipt.mockResolvedValue(mined(SEND_HASH, [openedLog(USER1, 7n, 3n), openedLog(USER1, 8n, 2n)]));
      const onSent = vi.fn();
      const { result } = renderHook(() => useSubmitFix(read));

      await act(() => result.current.send(BOUNTY, 2n, FIX, onSent));

      expect(result.current.sendState).toEqual({
        status: "error",
        message: "The transaction was replaced or cancelled. Nothing was sent.",
        hash: SEND_HASH,
      });
      expect(onSent).not.toHaveBeenCalled();
    });
  });

  it("resets every step", async () => {
    const { result } = renderHook(() => useSubmitFix(read));
    await act(() => result.current.lock(BOUNTY, SHA));
    await act(() => result.current.send(BOUNTY, 2n, FIX));

    act(() => result.current.reset());

    expect(result.current.approval).toEqual({ status: "idle" });
    expect(result.current.lockState).toEqual({ status: "idle" });
    expect(result.current.sendState).toEqual({ status: "idle" });
  });
});
