import { type Address, type Hash, isAddressEqual } from "viem";

import type { EventScan } from "./events";

export type Purchase = {
  txHash: Hash;
  blockNumber: bigint;
  /** Block timestamp, in seconds. */
  timestamp: bigint;
  tokens: bigint;
  eth: bigint;
};

/** The buyer's TokenPurchased events from the scan, newest first; the ETH paid follows from the shop's rate. */
export function purchasesOf(scan: Pick<EventScan, "shop">, buyer: Address, rate: bigint): Purchase[] {
  return scan.shop
    .flatMap((event) =>
      event.eventName === "TokenPurchased" && isAddressEqual(event.args.buyer, buyer)
        ? [
            {
              txHash: event.transactionHash,
              blockNumber: event.blockNumber,
              timestamp: event.timestamp,
              tokens: event.args.amount,
              eth: event.args.amount / rate,
            },
          ]
        : [],
    )
    .sort((a, b) => (a.blockNumber === b.blockNumber ? 0 : a.blockNumber > b.blockNumber ? -1 : 1));
}
