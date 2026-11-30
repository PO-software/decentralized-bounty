import { type Address, isAddressEqual, type Log, parseEventLogs, type ParseEventLogsReturnType, type PublicClient } from "viem";

import { bountyManagerAbi, shopAbi } from "../contracts";

/** Blocks per eth_getLogs call: Infura refuses a wider range ("range … exceeds limit of 10000"). */
export const LOG_CHUNK_SIZE = 10_000n;

/** Splits [from, to] into consecutive inclusive ranges of at most `size` blocks. */
export function blockRanges(from: bigint, to: bigint, size: bigint): { fromBlock: bigint; toBlock: bigint }[] {
  const ranges: { fromBlock: bigint; toBlock: bigint }[] = [];
  for (let start = from; start <= to; start += size) {
    const end = start + size - 1n;
    ranges.push({ fromBlock: start, toBlock: end < to ? end : to });
  }
  return ranges;
}

/** An event with the time of its block, in unix seconds. */
export type Timed<T> = T & { timestamp: bigint };

export type ShopEvent = Timed<ParseEventLogsReturnType<typeof shopAbi, undefined, true>[number]>;
export type BountyManagerEvent = Timed<ParseEventLogsReturnType<typeof bountyManagerAbi, undefined, true>[number]>;

/** Every event of the shop and the bounty manager, oldest first, read up to `toBlock`. */
export type EventScan = { toBlock: bigint; shop: ShopEvent[]; bountyManager: BountyManagerEvent[] };

export type EventsClient = Pick<PublicClient, "getBlockNumber" | "getLogs" | "getBlock">;

/** The bounty manager's events of one kind, typed by their name. */
export function eventsNamed<N extends BountyManagerEvent["eventName"]>(
  events: readonly BountyManagerEvent[],
  name: N,
): Extract<BountyManagerEvent, { eventName: N }>[] {
  return events.filter((event): event is Extract<BountyManagerEvent, { eventName: N }> => event.eventName === name);
}

/** Each block's time: from the logs when the node sends it (Infura does), else one getBlock per block. */
async function blockTimes(client: EventsClient, logs: readonly Log<bigint, number, false>[]): Promise<Map<bigint, bigint>> {
  const times = new Map<bigint, bigint>();
  const missing = new Set<bigint>();
  for (const log of logs) {
    if (log.blockTimestamp != null) times.set(log.blockNumber, log.blockTimestamp);
    else missing.add(log.blockNumber);
  }
  await Promise.all(
    [...missing]
      .filter((blockNumber) => !times.has(blockNumber))
      .map(async (blockNumber) => times.set(blockNumber, (await client.getBlock({ blockNumber })).timestamp)),
  );
  return times;
}

/**
 * Blocks of the previous scan read again on a refresh: behind one RPC URL, the node answering
 * eth_getLogs can lag a block behind the one that gave the block number, and Sepolia can
 * reorganise its last blocks. Their events are replaced, so none is lost or kept by mistake.
 */
export const RESCAN_BLOCKS = 12n;

/**
 * Every event of the shop and the bounty manager since `fromBlock`, decoded: one eth_getLogs per
 * slice of LOG_CHUNK_SIZE blocks for both contracts together, so each page section filters the
 * same scan instead of asking the node again. With `previous`, only the blocks after it (and its
 * last RESCAN_BLOCKS) are read: a refresh costs one block number and one eth_getLogs.
 */
export async function scanEvents(
  client: EventsClient,
  p: { shop: Address; bountyManager: Address; fromBlock: bigint; previous?: EventScan; chunkSize?: bigint },
): Promise<EventScan> {
  // viem caches the block number for a few seconds: a transaction just confirmed would be missed.
  const latest = await client.getBlockNumber({ cacheTime: 0 });
  if (p.previous && latest <= p.previous.toBlock) return p.previous;
  const rescanFrom = p.previous ? p.previous.toBlock + 1n - RESCAN_BLOCKS : p.fromBlock;
  const from = rescanFrom > p.fromBlock ? rescanFrom : p.fromBlock;
  // The previous scan's events before `from` stay; those from `from` on are read again.
  const kept = <T extends { blockNumber: bigint }>(events: T[] = []) => events.filter((event) => event.blockNumber < from);

  const logs: Log<bigint, number, false>[] = [];
  for (const range of blockRanges(from, latest, p.chunkSize ?? LOG_CHUNK_SIZE)) {
    logs.push(...(await client.getLogs({ address: [p.shop, p.bountyManager], ...range })));
  }
  const times = await blockTimes(client, logs);
  const timed = <T extends { blockNumber: bigint }>(events: T[]) =>
    events.map((event) => ({ ...event, timestamp: times.get(event.blockNumber) ?? 0n }));

  // Each contract's logs are decoded with its own ABI: both emit OwnershipTransferred.
  const logsOf = (address: Address) => logs.filter((log) => isAddressEqual(log.address, address));
  return {
    toBlock: latest >= from ? latest : from - 1n,
    shop: [...kept(p.previous?.shop), ...timed(parseEventLogs({ abi: shopAbi, logs: logsOf(p.shop) }))],
    bountyManager: [
      ...kept(p.previous?.bountyManager),
      ...timed(parseEventLogs({ abi: bountyManagerAbi, logs: logsOf(p.bountyManager) })),
    ],
  };
}
