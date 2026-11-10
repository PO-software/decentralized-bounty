import type { Address, Hash } from "viem";
import { describe, expect, it, vi } from "vitest";

import { blockRanges, fetchPurchases, type PurchasesClient } from "./purchases";

const SHOP: Address = "0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512";
const USER1: Address = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const hash = (n: number): Hash => `0x${n.toString(16).padStart(64, "0")}`;

describe("blockRanges", () => {
  it("splits a block span into chunks", () => {
    expect(blockRanges(0n, 25_000n, 10_000n)).toEqual([
      { fromBlock: 0n, toBlock: 9_999n },
      { fromBlock: 10_000n, toBlock: 19_999n },
      { fromBlock: 20_000n, toBlock: 25_000n },
    ]);
  });

  it("returns nothing for an empty span", () => {
    expect(blockRanges(5n, 4n, 10n)).toEqual([]);
  });
});

describe("fetchPurchases", () => {
  const events = [
    { blockNumber: 3n, transactionHash: hash(3), args: { buyer: USER1, amount: 500n * 10n ** 18n } },
    { blockNumber: 20_001n, transactionHash: hash(20_001), args: { buyer: USER1, amount: 250n * 10n ** 18n } },
  ];

  function fakeClient() {
    return {
      getBlockNumber: vi.fn(async () => 25_000n),
      getContractEvents: vi.fn(async ({ fromBlock, toBlock }: { fromBlock: bigint; toBlock: bigint }) =>
        events.filter((e) => e.blockNumber >= fromBlock && e.blockNumber <= toBlock),
      ),
      getBlock: vi.fn(async ({ blockNumber }: { blockNumber: bigint }) => ({ timestamp: 1_794_000_000n + blockNumber })),
    };
  }

  it("reads TokenPurchased events for the buyer in chunks, newest first", async () => {
    const client = fakeClient();

    const purchases = await fetchPurchases(client as unknown as PurchasesClient, {
      shop: SHOP,
      buyer: USER1,
      fromBlock: 0n,
      rate: 1000n,
    });

    expect(client.getContractEvents).toHaveBeenCalledTimes(3);
    expect(client.getContractEvents).toHaveBeenCalledWith(
      expect.objectContaining({ address: SHOP, eventName: "TokenPurchased", args: { buyer: USER1 } }),
    );
    expect(purchases).toEqual([
      { txHash: hash(20_001), blockNumber: 20_001n, timestamp: 1_794_020_001n, tokens: 250n * 10n ** 18n, eth: 25n * 10n ** 16n },
      { txHash: hash(3), blockNumber: 3n, timestamp: 1_794_000_003n, tokens: 500n * 10n ** 18n, eth: 5n * 10n ** 17n },
    ]);
  });

  it("reads up to the real latest block, not viem's cached one, so a purchase just confirmed is included", async () => {
    const client = fakeClient();

    await fetchPurchases(client as unknown as PurchasesClient, { shop: SHOP, buyer: USER1, fromBlock: 0n, rate: 1000n });

    expect(client.getBlockNumber).toHaveBeenCalledWith({ cacheTime: 0 });
  });

  it("reads each block's timestamp once", async () => {
    const client = fakeClient();
    events.push({ blockNumber: 3n, transactionHash: hash(4), args: { buyer: USER1, amount: 1n } });

    await fetchPurchases(client as unknown as PurchasesClient, { shop: SHOP, buyer: USER1, fromBlock: 0n, rate: 1000n });

    expect(client.getBlock).toHaveBeenCalledTimes(2);
    events.pop();
  });
});
