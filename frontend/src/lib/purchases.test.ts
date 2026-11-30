import type { Address } from "viem";
import { describe, expect, it } from "vitest";

import { blockTime, scanOf, shopEvent, txOf } from "../test/events";
import { purchasesOf } from "./purchases";

const USER1: Address = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const USER2: Address = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC";
const LINT = 10n ** 18n;

describe("purchasesOf", () => {
  const scan = scanOf({
    shop: [
      shopEvent("TokenPurchased", { buyer: USER1, amount: 500n * LINT }, 3n),
      shopEvent("TokenPurchased", { buyer: USER2, amount: 7n * LINT }, 4n),
      shopEvent("OwnershipTransferred", { previousOwner: USER1, newOwner: USER2 }, 5n),
      shopEvent("TokenPurchased", { buyer: USER1, amount: 250n * LINT }, 20_001n),
    ],
  });

  it("lists the buyer's purchases, newest first, with the ETH paid at the shop's rate", () => {
    expect(purchasesOf(scan, USER1, 1000n)).toEqual([
      { txHash: txOf(20_001n), blockNumber: 20_001n, timestamp: blockTime(20_001n), tokens: 250n * LINT, eth: 25n * 10n ** 16n },
      { txHash: txOf(3n), blockNumber: 3n, timestamp: blockTime(3n), tokens: 500n * LINT, eth: 5n * 10n ** 17n },
    ]);
  });

  it("matches the buyer whatever the case of the address", () => {
    expect(purchasesOf(scan, USER2.toLowerCase() as Address, 1000n).map((purchase) => purchase.blockNumber)).toEqual([4n]);
  });
});
