import type { Hash } from "viem";

import type { BountyManagerEvent, EventScan, ShopEvent } from "../lib/events";

/** Block N's time in the fixtures: 1_794_000_000 + N seconds. */
export const blockTime = (blockNumber: bigint) => 1_794_000_000n + blockNumber;

/** The transaction of a fixture event: one per block and position. */
export const txOf = (blockNumber: bigint, logIndex = 0): Hash =>
  `0x${(Number(blockNumber) * 10 + logIndex).toString(16).padStart(64, "0")}`;

type Place = { logIndex?: number };

/** A decoded bounty-manager event as the shared scan holds it (only the fields the app reads). */
export function bmEvent<N extends BountyManagerEvent["eventName"]>(
  eventName: N,
  args: Extract<BountyManagerEvent, { eventName: N }>["args"],
  blockNumber: bigint,
  { logIndex = 0 }: Place = {},
): BountyManagerEvent {
  return {
    eventName,
    args,
    blockNumber,
    logIndex,
    transactionHash: txOf(blockNumber, logIndex),
    timestamp: blockTime(blockNumber),
  } as unknown as BountyManagerEvent;
}

/** A decoded shop event as the shared scan holds it. */
export function shopEvent<N extends ShopEvent["eventName"]>(
  eventName: N,
  args: Extract<ShopEvent, { eventName: N }>["args"],
  blockNumber: bigint,
  { logIndex = 0 }: Place = {},
): ShopEvent {
  return {
    eventName,
    args,
    blockNumber,
    logIndex,
    transactionHash: txOf(blockNumber, logIndex),
    timestamp: blockTime(blockNumber),
  } as unknown as ShopEvent;
}

/** A scan holding these events (each list oldest first, as the node returns them). */
export const scanOf = (p: { bountyManager?: BountyManagerEvent[]; shop?: ShopEvent[]; toBlock?: bigint }): EventScan => ({
  toBlock: p.toBlock ?? 25_000n,
  shop: p.shop ?? [],
  bountyManager: p.bountyManager ?? [],
});
