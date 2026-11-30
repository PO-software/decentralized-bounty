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
 * Every event of the shop and the bounty manager since `fromBlock`, decoded: one eth_getLogs per
 * slice of LOG_CHUNK_SIZE blocks for both contracts together, so each page section filters the
 * same scan instead of asking the node again. With `previous`, only the blocks after it are read
 * and its events are kept: a refresh costs one block number and one eth_getLogs.
 */
export async function scanEvents(
  client: EventsClient,
  p: { shop: Address; bountyManager: Address; fromBlock: bigint; previous?: EventScan; chunkSize?: bigint },
): Promise<EventScan> {
  // viem caches the block number for a few seconds: a transaction just confirmed would be missed.
  const latest = await client.getBlockNumber({ cacheTime: 0 });
  const from = p.previous ? p.previous.toBlock + 1n : p.fromBlock;
  if (p.previous && from > latest) return p.previous;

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
    shop: [...(p.previous?.shop ?? []), ...timed(parseEventLogs({ abi: shopAbi, logs: logsOf(p.shop) }))],
    bountyManager: [
      ...(p.previous?.bountyManager ?? []),
      ...timed(parseEventLogs({ abi: bountyManagerAbi, logs: logsOf(p.bountyManager) })),
    ],
  };
}
