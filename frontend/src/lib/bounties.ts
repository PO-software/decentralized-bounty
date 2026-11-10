import type { Address, PublicClient } from "viem";

import { bountyManagerAbi } from "../contracts";
import type { Ladder } from "./ladder";
import { blockRanges, LOG_CHUNK_SIZE } from "./purchases";

/** What only the BountyCreated event (and its block) knows about a bounty. */
export type BountyCreation = { id: bigint; owner: Address; issueUrl: string; createdAt: bigint };

/** The part of getBounty(id) the pages use. */
export type OnchainBounty = { state: number; owner: Address; rewardLadder: Ladder; deadline: bigint };

export type BountyView = OnchainBounty & { id: bigint; issueUrl: string; createdAt: bigint };

export type BountiesClient = Pick<PublicClient, "getBlockNumber" | "getContractEvents" | "getBlock">;

/**
 * Every bounty's issue URL and creation time, by id, from the bounty manager's
 * BountyCreated events (the contract doesn't store them).
 */
export async function fetchBountyCreations(
  client: BountiesClient,
  p: { bountyManager: Address; fromBlock: bigint; chunkSize?: bigint },
): Promise<Map<bigint, BountyCreation>> {
  // viem caches the block number for a few seconds: a bounty just created would be missed.
  const latest = await client.getBlockNumber({ cacheTime: 0 });

  const events = [];
  for (const range of blockRanges(p.fromBlock, latest, p.chunkSize ?? LOG_CHUNK_SIZE)) {
    events.push(
      ...(await client.getContractEvents({
        address: p.bountyManager,
        abi: bountyManagerAbi,
        eventName: "BountyCreated",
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

  return new Map(
    events.map((event) => {
      const { id, owner, issueUrl } = event.args;
      return [id, { id, owner, issueUrl, createdAt: timestamps.get(event.blockNumber) ?? 0n }];
    }),
  );
}

/** getBounty(1..n) results joined with their creation events, newest first. */
export function joinBounties(onchain: readonly OnchainBounty[], creations: Map<bigint, BountyCreation>): BountyView[] {
  const bounties: BountyView[] = [];
  onchain.forEach((bounty, index) => {
    const id = BigInt(index + 1);
    const creation = creations.get(id);
    if (!creation) return;
    const { state, owner, rewardLadder, deadline } = bounty;
    bounties.push({ state, owner, rewardLadder, deadline, id, issueUrl: creation.issueUrl, createdAt: creation.createdAt });
  });
  return bounties.reverse();
}
