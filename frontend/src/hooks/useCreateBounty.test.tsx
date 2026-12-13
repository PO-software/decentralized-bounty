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

import { bountyManagerAbi, lintTokenAbi } from "../contracts";
import type { Ladder } from "../lib/ladder";
import { type NewBounty, useCreateBounty } from "./useCreateBounty";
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
const CREATE_HASH: Hash = `0x${"12".repeat(32)}`;
const URL = "https://github.com/a/b/issues/7";
const LINT = 10n ** 18n;
const TIERS: Ladder = [100n * LINT, 200n * LINT, 300n * LINT, 400n * LINT];
const OPEN_DELAY = 4n * 7n * 86400n + 3600n;
const REVIEW_DELAY = 3n * 86400n;
const BOUNTY: NewBounty = {
  issueUrl: URL,
  tiers: TIERS,
  openDelay: OPEN_DELAY,
  reviewDelay: REVIEW_DELAY,
  reviewers: 3,
  fee: 5n * LINT,
  creationFee: 10n * LINT,
};
// 400 max reward + 3 × 5 fee + the 10 LINT creation fee, burned by createBounty
const PAID = 425n * LINT;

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

const bountyCreatedLog = (owner: Address, id: bigint) => ({
  address: BOUNTY_MANAGER,
  topics: encodeEventTopics({ abi: bountyManagerAbi, eventName: "BountyCreated", args: { owner, id } }),
  data: encodeAbiParameters([{ type: "string" }, { type: "uint256" }], [URL, 10n * LINT]),
});

const mined = (hash: Hash, logs: unknown[] = [], status = "success") =>
  ({ status, transactionHash: hash, logs }) as unknown as TransactionReceipt;

/** The function each writeContractAsync call sent, in order. */
const sent = () => mocks.writeContractAsync.mock.calls.map(([call]) => (call as { functionName: string }).functionName);

describe("useCreateBounty", () => {
  beforeEach(() => {
    mocks.writeContractAsync
      .mockReset()
      .mockImplementation(async ({ functionName }: { functionName: string }) =>
        functionName === "approve" ? APPROVE_HASH : CREATE_HASH,
      );
    mocks.waitForReceipt
      .mockReset()
      .mockImplementation(async ({ hash }: { hash: Hash }) =>
        hash === APPROVE_HASH ? mined(APPROVE_HASH) : mined(CREATE_HASH, [bountyCreatedLog(USER1, 7n)]),
      );
    mocks.readContract.mockReset().mockResolvedValue(0n);
  });

  it("first approves exactly what creating the bounty takes (max reward + one fee per reviewer + the creation fee), then creates it", async () => {
    const { result } = renderHook(() => useCreateBounty(read));

    await act(() => result.current.create(BOUNTY, () => {}));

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
      args: [BOUNTY_MANAGER, PAID],
      chainId: 31337,
    });
    expect(mocks.writeContractAsync).toHaveBeenNthCalledWith(2, {
      address: BOUNTY_MANAGER,
      abi: expect.arrayContaining([...bountyManagerAbi]),
      functionName: "createBounty",
      args: [3, URL, OPEN_DELAY, REVIEW_DELAY, 5n * LINT, TIERS],
      chainId: 31337,
    });
    expect(result.current.approval).toEqual({ status: "success", hash: APPROVE_HASH, result: { amount: PAID } });
  });

  it("decodes the token's errors for createBounty (its transferFrom runs inside the token)", async () => {
    const { result } = renderHook(() => useCreateBounty(read));

    await act(() => result.current.create(BOUNTY, () => {}));

    const createCall = mocks.writeContractAsync.mock.calls[1][0] as { abi: readonly { type: string; name?: string }[] };
    const errors = createCall.abi.filter((item) => item.type === "error").map((item) => item.name);
    expect(errors).toEqual(expect.arrayContaining(["ERC20InsufficientBalance", "ERC20InsufficientAllowance"]));
  });

  it("skips the approval when the allowance already covers the amount", async () => {
    mocks.readContract.mockResolvedValue(PAID);
    const { result } = renderHook(() => useCreateBounty(read));

    await act(() => result.current.create(BOUNTY, () => {}));

    expect(sent()).toEqual(["createBounty"]);
    expect(result.current.approval).toEqual({ status: "idle" });
  });

  it("approves again when the allowance is 1 unit short", async () => {
    mocks.readContract.mockResolvedValue(PAID - 1n);
    const { result } = renderHook(() => useCreateBounty(read));

    await act(() => result.current.create(BOUNTY, () => {}));

    expect(sent()).toEqual(["approve", "createBounty"]);
  });

  it("asks for the approval when the allowance can't be read", async () => {
    mocks.readContract.mockRejectedValue(new Error("RPC down"));
    const { result } = renderHook(() => useCreateBounty(read));

    await act(() => result.current.create(BOUNTY, () => {}));

    expect(sent()).toEqual(["approve", "createBounty"]);
  });

  it("doesn't create the bounty when the approval is rejected in the wallet", async () => {
    mocks.writeContractAsync.mockRejectedValueOnce(new UserRejectedRequestError(new Error("rejected")));
    const onCreated = vi.fn();
    const { result } = renderHook(() => useCreateBounty(read));

    await act(() => result.current.create(BOUNTY, onCreated));

    expect(sent()).toEqual(["approve"]);
    expect(result.current.approval).toEqual({
      status: "error",
      message: "You rejected the transaction in your wallet. Nothing was spent.",
    });
    expect(result.current.state).toEqual({ status: "idle" });
    expect(onCreated).not.toHaveBeenCalled();
  });

  it("doesn't create the bounty when the approval fails on-chain", async () => {
    mocks.waitForReceipt.mockResolvedValueOnce(mined(APPROVE_HASH, [], "reverted"));
    const { result } = renderHook(() => useCreateBounty(read));

    await act(() => result.current.create(BOUNTY, () => {}));

    expect(sent()).toEqual(["approve"]);
    expect(result.current.approval.status).toBe("error");
  });

  it("reads the new bounty's id from the receipt and hands it over", async () => {
    mocks.waitForReceipt.mockImplementation(async ({ hash }: { hash: Hash }) =>
      hash === APPROVE_HASH
        ? mined(APPROVE_HASH)
        : mined(CREATE_HASH, [bountyCreatedLog(USER2, 6n), bountyCreatedLog(USER1, 7n)]),
    );
    const onCreated = vi.fn();
    const { result } = renderHook(() => useCreateBounty(read));

    await act(() => result.current.create(BOUNTY, onCreated));

    expect(result.current.state).toEqual({ status: "success", hash: CREATE_HASH, result: { id: 7n } });
    expect(onCreated).toHaveBeenCalledExactlyOnceWith(7n);
  });

  it("reports a receipt without the account's BountyCreated as replaced or cancelled", async () => {
    mocks.waitForReceipt.mockImplementation(async ({ hash }: { hash: Hash }) =>
      hash === APPROVE_HASH ? mined(APPROVE_HASH) : mined(CREATE_HASH, [bountyCreatedLog(USER2, 6n)]),
    );
    const onCreated = vi.fn();
    const { result } = renderHook(() => useCreateBounty(read));

    await act(() => result.current.create(BOUNTY, onCreated));

    expect(result.current.state).toEqual({
      status: "error",
      message: "The transaction was replaced or cancelled. No bounty was created.",
      hash: CREATE_HASH,
    });
    expect(onCreated).not.toHaveBeenCalled();
  });

  it("resets both steps", async () => {
    const { result } = renderHook(() => useCreateBounty(read));
    await act(() => result.current.create(BOUNTY, () => {}));

    act(() => result.current.reset());

    expect(result.current.approval).toEqual({ status: "idle" });
    expect(result.current.state).toEqual({ status: "idle" });
  });
});
