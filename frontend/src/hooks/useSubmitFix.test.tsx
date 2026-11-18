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
import { useSubmitFix } from "./useSubmitFix";
import type { ReadChain } from "./useReadChain";

const mocks = vi.hoisted(() => ({ writeContractAsync: vi.fn(), waitForReceipt: vi.fn(), readContract: vi.fn() }));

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
const SUBMIT_HASH: Hash = `0x${"34".repeat(32)}`;
const STAKE = 5n * 10n ** 18n;
const BOUNTY = { id: 7n, hunterStake: STAKE };
const PR_URL = "https://github.com/acme/vault/pull/57";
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

const submittedLog = (hunter: Address, bountyId: bigint) => ({
  address: BOUNTY_MANAGER,
  topics: encodeEventTopics({ abi: bountyManagerAbi, eventName: "SubmissionCreated", args: { hunter, bountyId } }),
  data: encodeAbiParameters([{ type: "string" }, { type: "bytes20" }], [PR_URL, SHA]),
});

const mined = (hash: Hash, logs: unknown[] = [], status = "success") =>
  ({ status, transactionHash: hash, logs }) as unknown as TransactionReceipt;

/** The function each writeContractAsync call sent, in order. */
const sent = () => mocks.writeContractAsync.mock.calls.map(([call]) => (call as { functionName: string }).functionName);

describe("useSubmitFix", () => {
  beforeEach(() => {
    mocks.writeContractAsync
      .mockReset()
      .mockImplementation(async ({ functionName }: { functionName: string }) =>
        functionName === "approve" ? APPROVE_HASH : SUBMIT_HASH,
      );
    mocks.waitForReceipt
      .mockReset()
      .mockImplementation(async ({ hash }: { hash: Hash }) =>
        hash === APPROVE_HASH ? mined(APPROVE_HASH) : mined(SUBMIT_HASH, [submittedLog(USER1, 7n)]),
      );
    mocks.readContract.mockReset().mockResolvedValue(0n);
  });

  it("first approves exactly the bounty's hunter stake, then submits the pull request and its commit", async () => {
    const { result } = renderHook(() => useSubmitFix(read));

    await act(() => result.current.submit(BOUNTY, FIX));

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
      functionName: "submit",
      args: [7n, PR_URL, SHA],
      chainId: 31337,
    });
    expect(result.current.approval).toEqual({ status: "success", hash: APPROVE_HASH, result: { amount: STAKE } });
  });

  it("decodes the token's errors too (the stake is pulled inside the token)", async () => {
    const { result } = renderHook(() => useSubmitFix(read));

    await act(() => result.current.submit(BOUNTY, FIX));

    const submitCall = mocks.writeContractAsync.mock.calls[1][0] as { abi: readonly { type: string; name?: string }[] };
    const errors = submitCall.abi.filter((item) => item.type === "error").map((item) => item.name);
    expect(errors).toEqual(expect.arrayContaining(["ERC20InsufficientBalance", "ERC20InsufficientAllowance"]));
  });

  it("skips the approval when the allowance already covers the stake", async () => {
    mocks.readContract.mockResolvedValue(STAKE);
    const { result } = renderHook(() => useSubmitFix(read));

    await act(() => result.current.submit(BOUNTY, FIX));

    expect(sent()).toEqual(["submit"]);
    expect(result.current.approval).toEqual({ status: "idle" });
  });

  it("doesn't submit when the approval is rejected in the wallet", async () => {
    mocks.writeContractAsync.mockRejectedValueOnce(new UserRejectedRequestError(new Error("rejected")));
    const onSubmitted = vi.fn();
    const { result } = renderHook(() => useSubmitFix(read));

    await act(() => result.current.submit(BOUNTY, FIX, onSubmitted));

    expect(sent()).toEqual(["approve"]);
    expect(result.current.state).toEqual({ status: "idle" });
    expect(onSubmitted).not.toHaveBeenCalled();
  });

  it("confirms the submission from the receipt's event for this account and bounty", async () => {
    mocks.waitForReceipt.mockImplementation(async ({ hash }: { hash: Hash }) =>
      hash === APPROVE_HASH ? mined(APPROVE_HASH) : mined(SUBMIT_HASH, [submittedLog(USER2, 7n), submittedLog(USER1, 7n)]),
    );
    const onSubmitted = vi.fn();
    const { result } = renderHook(() => useSubmitFix(read));

    await act(() => result.current.submit(BOUNTY, FIX, onSubmitted));

    expect(result.current.state).toEqual({ status: "success", hash: SUBMIT_HASH, result: { bountyId: 7n } });
    expect(onSubmitted).toHaveBeenCalledOnce();
  });

  it("reports a receipt without the account's submission to this bounty as replaced or cancelled", async () => {
    mocks.waitForReceipt.mockImplementation(async ({ hash }: { hash: Hash }) =>
      hash === APPROVE_HASH ? mined(APPROVE_HASH) : mined(SUBMIT_HASH, [submittedLog(USER2, 7n), submittedLog(USER1, 8n)]),
    );
    const onSubmitted = vi.fn();
    const { result } = renderHook(() => useSubmitFix(read));

    await act(() => result.current.submit(BOUNTY, FIX, onSubmitted));

    expect(result.current.state).toEqual({
      status: "error",
      message: "The transaction was replaced or cancelled. Nothing was submitted.",
      hash: SUBMIT_HASH,
    });
    expect(onSubmitted).not.toHaveBeenCalled();
  });

  it("resets both steps", async () => {
    const { result } = renderHook(() => useSubmitFix(read));
    await act(() => result.current.submit(BOUNTY, FIX));

    act(() => result.current.reset());

    expect(result.current.approval).toEqual({ status: "idle" });
    expect(result.current.state).toEqual({ status: "idle" });
  });
});
