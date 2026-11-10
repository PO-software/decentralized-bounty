import { act, renderHook } from "@testing-library/react";
import {
  type Address,
  encodeAbiParameters,
  encodeEventTopics,
  type Hash,
  type TransactionReceipt,
} from "viem";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { bountyManagerAbi } from "../contracts";
import type { Ladder } from "../lib/ladder";
import { useCreateBounty } from "./useCreateBounty";
import type { ReadChain } from "./useReadChain";

const mocks = vi.hoisted(() => ({ writeContractAsync: vi.fn(), waitForReceipt: vi.fn() }));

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
const HASH: Hash = `0x${"12".repeat(32)}`;
const URL = "https://github.com/a/b/issues/7";
const LINT = 10n ** 18n;
const TIERS: Ladder = [100n * LINT, 200n * LINT, 300n * LINT, 400n * LINT];
const DELAY = 8n * 7n * 86400n + 3600n;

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

const bountyCreatedLog = (owner: Address, id: bigint) => ({
  address: BOUNTY_MANAGER,
  topics: encodeEventTopics({ abi: bountyManagerAbi, eventName: "BountyCreated", args: { owner, id } }),
  data: encodeAbiParameters([{ type: "string" }], [URL]),
});

const minedWith = (logs: unknown[]) =>
  ({ status: "success", transactionHash: HASH, logs }) as unknown as TransactionReceipt;

describe("useCreateBounty", () => {
  beforeEach(() => {
    mocks.writeContractAsync.mockReset().mockResolvedValue(HASH);
    mocks.waitForReceipt.mockReset();
  });

  it("sends createBounty with the issue URL, the four tiers and the delay", async () => {
    mocks.waitForReceipt.mockResolvedValue(minedWith([bountyCreatedLog(USER1, 7n)]));
    const { result } = renderHook(() => useCreateBounty(read));

    await act(() => result.current.create({ issueUrl: URL, tiers: TIERS, delay: DELAY }, () => {}));

    expect(mocks.writeContractAsync).toHaveBeenCalledWith({
      address: BOUNTY_MANAGER,
      abi: bountyManagerAbi,
      functionName: "createBounty",
      args: [URL, TIERS, DELAY],
      chainId: 31337,
    });
  });

  it("reads the new bounty's id from the receipt and hands it over", async () => {
    mocks.waitForReceipt.mockResolvedValue(minedWith([bountyCreatedLog(USER2, 6n), bountyCreatedLog(USER1, 7n)]));
    const onCreated = vi.fn();
    const { result } = renderHook(() => useCreateBounty(read));

    await act(() => result.current.create({ issueUrl: URL, tiers: TIERS, delay: DELAY }, onCreated));

    expect(result.current.state).toEqual({ status: "success", hash: HASH, result: { id: 7n } });
    expect(onCreated).toHaveBeenCalledExactlyOnceWith(7n);
  });

  it("reports a receipt without the account's BountyCreated as replaced or cancelled", async () => {
    mocks.waitForReceipt.mockResolvedValue(minedWith([bountyCreatedLog(USER2, 6n)]));
    const onCreated = vi.fn();
    const { result } = renderHook(() => useCreateBounty(read));

    await act(() => result.current.create({ issueUrl: URL, tiers: TIERS, delay: DELAY }, onCreated));

    expect(result.current.state).toEqual({
      status: "error",
      message: "The transaction was replaced or cancelled. No bounty was created.",
      hash: HASH,
    });
    expect(onCreated).not.toHaveBeenCalled();
  });
});
