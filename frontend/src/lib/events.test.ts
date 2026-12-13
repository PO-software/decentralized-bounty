import {
  type Abi,
  type AbiEvent,
  type Address,
  encodeAbiParameters,
  encodeEventTopics,
  getAbiItem,
  type Hash,
  type Log,
} from "viem";
import { describe, expect, it, vi } from "vitest";

import { bountyManagerAbi, shopAbi } from "../contracts";
import { blockRanges, type EventScan, eventsNamed, scanEvents } from "./events";

const SHOP: Address = "0x5FbDB2315678afecb367f032d93F642f64180aa3";
const BOUNTY_MANAGER: Address = "0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512";
const USER1: Address = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const USER2: Address = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC";
const hash = (n: number): Hash => `0x${n.toString(16).padStart(64, "0")}`;
const TIME = (block: bigint) => 1_794_000_000n + block * 12n;

/** A log as the node returns it (viem-formatted), for `eventName` of `abi` emitted by `address`. */
function rawLog(
  address: Address,
  abi: Abi,
  eventName: string,
  args: Record<string, unknown>,
  blockNumber: bigint,
  p: { logIndex?: number; withTime?: boolean } = {},
): Log<bigint, number, false> {
  const item = getAbiItem({ abi, name: eventName }) as AbiEvent;
  const topics = encodeEventTopics({ abi, eventName, args } as Parameters<typeof encodeEventTopics>[0]);
  const plain = item.inputs.filter((input) => !input.indexed);
  const data = encodeAbiParameters(
    plain,
    plain.map((input) => args[input.name ?? ""]),
  );
  const logIndex = p.logIndex ?? 0;
  return {
    address: address.toLowerCase() as Address,
    topics: topics as Log["topics"],
    data,
    blockNumber,
    blockHash: hash(Number(blockNumber)),
    logIndex,
    transactionHash: hash(Number(blockNumber) * 10 + logIndex),
    transactionIndex: 0,
    removed: false,
    ...(p.withTime === false ? {} : { blockTimestamp: TIME(blockNumber) }),
  } as Log<bigint, number, false>;
}

const purchased = (block: bigint, p?: { withTime?: boolean }) =>
  rawLog(SHOP, shopAbi, "TokenPurchased", { buyer: USER1, amount: 500n }, block, p);
const created = (block: bigint, id: bigint, p?: { logIndex?: number; withTime?: boolean }) =>
  rawLog(BOUNTY_MANAGER, bountyManagerAbi, "BountyCreated", { owner: USER1, id, issueUrl: `https://github.com/PO-software/decentralized-bounty-testing/issues/${id}`, bountyFees: 10n }, block, p);

function fakeClient(latest: bigint, logs: Log<bigint, number, false>[]) {
  return {
    getBlockNumber: vi.fn(async () => latest),
    getLogs: vi.fn(async ({ fromBlock, toBlock }: { address: Address[]; fromBlock: bigint; toBlock: bigint }) =>
      logs.filter((log) => log.blockNumber >= fromBlock && log.blockNumber <= toBlock),
    ),
    getBlock: vi.fn(async ({ blockNumber }: { blockNumber: bigint }) => ({ timestamp: TIME(blockNumber) })),
  };
}

const scanOf = (client: ReturnType<typeof fakeClient>, previous?: EventScan) =>
  scanEvents(client as unknown as Parameters<typeof scanEvents>[0], {
    shop: SHOP,
    bountyManager: BOUNTY_MANAGER,
    fromBlock: 100n,
    previous,
  });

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

describe("scanEvents", () => {
  it("reads both contracts with one getLogs per 10,000-block slice, up to a fresh block number", async () => {
    const client = fakeClient(25_000n, []);
    const scan = await scanOf(client);

    expect(client.getBlockNumber).toHaveBeenCalledTimes(1);
    expect(client.getBlockNumber).toHaveBeenCalledWith({ cacheTime: 0 });
    expect(client.getLogs.mock.calls.map(([call]) => call)).toEqual([
      { address: [SHOP, BOUNTY_MANAGER], fromBlock: 100n, toBlock: 10_099n },
      { address: [SHOP, BOUNTY_MANAGER], fromBlock: 10_100n, toBlock: 20_099n },
      { address: [SHOP, BOUNTY_MANAGER], fromBlock: 20_100n, toBlock: 25_000n },
    ]);
    expect(scan).toEqual({ toBlock: 25_000n, shop: [], bountyManager: [] });
  });

  it("decodes each contract's events with its own ABI, oldest first", async () => {
    // Both contracts emit OwnershipTransferred: each must land with its own contract.
    const client = fakeClient(25_000n, [
      rawLog(SHOP, shopAbi, "OwnershipTransferred", { previousOwner: USER1, newOwner: USER2 }, 101n),
      rawLog(BOUNTY_MANAGER, bountyManagerAbi, "OwnershipTransferred", { previousOwner: USER1, newOwner: USER2 }, 102n),
      purchased(200n),
      created(15_000n, 1n),
    ]);
    const scan = await scanOf(client);

    expect(scan.shop.map((event) => event.eventName)).toEqual(["OwnershipTransferred", "TokenPurchased"]);
    expect(scan.bountyManager.map((event) => event.eventName)).toEqual(["OwnershipTransferred", "BountyCreated"]);
    const [creation] = eventsNamed(scan.bountyManager, "BountyCreated");
    expect(creation?.args).toEqual({
      owner: USER1,
      id: 1n,
      issueUrl: "https://github.com/PO-software/decentralized-bounty-testing/issues/1",
      bountyFees: 10n,
    });
    expect(creation?.blockNumber).toBe(15_000n);
  });

  it("dates each event from the log's blockTimestamp, without reading blocks", async () => {
    const client = fakeClient(25_000n, [purchased(200n), created(300n, 1n)]);
    const scan = await scanOf(client);

    expect(scan.shop[0]?.timestamp).toBe(TIME(200n));
    expect(scan.bountyManager[0]?.timestamp).toBe(TIME(300n));
    expect(client.getBlock).not.toHaveBeenCalled();
  });

  it("reads a block's time once when the node sends no blockTimestamp", async () => {
    const client = fakeClient(25_000n, [
      created(300n, 1n, { withTime: false }),
      created(300n, 2n, { logIndex: 1, withTime: false }),
      purchased(400n, { withTime: false }),
    ]);
    const scan = await scanOf(client);

    expect(client.getBlock).toHaveBeenCalledTimes(2);
    expect(scan.bountyManager.map((event) => event.timestamp)).toEqual([TIME(300n), TIME(300n)]);
    expect(scan.shop[0]?.timestamp).toBe(TIME(400n));
  });

  it("scans only the blocks after the previous scan (and its last 12 again), and appends what it finds", async () => {
    const before = await scanOf(fakeClient(20_000n, [purchased(200n), created(300n, 1n)]));
    const client = fakeClient(20_500n, [purchased(200n), created(300n, 1n), created(20_400n, 2n)]);
    const scan = await scanOf(client, before);

    expect(client.getLogs.mock.calls.map(([call]) => call)).toEqual([
      { address: [SHOP, BOUNTY_MANAGER], fromBlock: 19_989n, toBlock: 20_500n },
    ]);
    expect(scan.toBlock).toBe(20_500n);
    expect(scan.shop).toEqual(before.shop);
    expect(eventsNamed(scan.bountyManager, "BountyCreated").map((event) => event.args.id)).toEqual([1n, 2n]);
  });

  it("reads the previous scan's last blocks again: a lagging node or a reorg can't lose or keep an event there", async () => {
    // The node that served the first scan was a block behind: bounty 2 (block 20,000) was missing,
    // and the event at 19,995 was reorganised away.
    const before = await scanOf(fakeClient(20_000n, [created(300n, 1n), created(19_995n, 9n)]));
    const scan = await scanOf(fakeClient(20_010n, [created(300n, 1n), created(20_000n, 2n)]), before);

    expect(eventsNamed(scan.bountyManager, "BountyCreated").map((event) => event.args.id)).toEqual([1n, 2n]);
  });

  it("keeps the previous scan when no block was added (or the node is a block behind)", async () => {
    const before = await scanOf(fakeClient(20_000n, [created(300n, 1n)]));
    const client = fakeClient(19_999n, []);
    const scan = await scanOf(client, before);

    expect(client.getLogs).not.toHaveBeenCalled();
    expect(scan).toEqual(before);
  });
});
