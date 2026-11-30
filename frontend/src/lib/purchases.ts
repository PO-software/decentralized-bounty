import type { Address, Hash, PublicClient } from "viem";

import { shopAbi } from "../contracts";
import { blockRanges, LOG_CHUNK_SIZE } from "./events";

// Still imported from here by the fetchers not yet moved to the shared scan.
export { blockRanges, LOG_CHUNK_SIZE } from "./events";

export type Purchase = {
  txHash: Hash;
  blockNumber: bigint;
  /** Block timestamp, in seconds. */
  timestamp: bigint;
  tokens: bigint;
  eth: bigint;
};

export type PurchasesClient = Pick<PublicClient, "getBlockNumber" | "getContractEvents" | "getBlock">;

/** The buyer's TokenPurchased events since the shop's deployment, newest first. */
export async function fetchPurchases(
  client: PurchasesClient,
  p: { shop: Address; buyer: Address; fromBlock: bigint; rate: bigint; chunkSize?: bigint },
): Promise<Purchase[]> {
  // viem caches the block number for a few seconds: a just-confirmed change would be missed.
  const latest = await client.getBlockNumber({ cacheTime: 0 });

  const events = [];
  for (const range of blockRanges(p.fromBlock, latest, p.chunkSize ?? LOG_CHUNK_SIZE)) {
    events.push(
      ...(await client.getContractEvents({
        address: p.shop,
        abi: shopAbi,
        eventName: "TokenPurchased",
        args: { buyer: p.buyer },
        strict: true,
        ...range,
      })),
    );
  }

  const blocks = [...new Set(events.map((event) => event.blockNumber))];
  const timestamps = new Map(
    await Promise.all(
      blocks.map(async (blockNumber) => [blockNumber, (await client.getBlock({ blockNumber })).timestamp] as const),
    ),
  );

  return events
    .map((event) => ({
      txHash: event.transactionHash,
      blockNumber: event.blockNumber,
      timestamp: timestamps.get(event.blockNumber) ?? 0n,
      tokens: event.args.amount,
      eth: event.args.amount / p.rate,
    }))
    .sort((a, b) => (a.blockNumber === b.blockNumber ? 0 : a.blockNumber > b.blockNumber ? -1 : 1));
}
