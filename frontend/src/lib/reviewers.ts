import { type Address, getAbiItem, type PublicClient } from "viem";

import { bountyManagerAbi } from "../contracts";
import { blockRanges, LOG_CHUNK_SIZE } from "./purchases";

const REVIEWER_EVENTS = [
  getAbiItem({ abi: bountyManagerAbi, name: "ReviewerAdded" }),
  getAbiItem({ abi: bountyManagerAbi, name: "ReviewerRemoved" }),
] as const;

const JOINED_EVENT = getAbiItem({ abi: bountyManagerAbi, name: "ReviewerJoinedBounty" });

export type ReviewersClient = Pick<PublicClient, "getBlockNumber" | "getLogs">;

/**
 * The current reviewer whitelist, rebuilt from the bounty manager's ReviewerAdded /
 * ReviewerRemoved events (the contract has no getter for it), in the order the
 * reviewers were added. Chunks are read oldest first and the node returns each
 * chunk's logs in order, so the last event for an address wins.
 */
export async function fetchReviewers(
  client: ReviewersClient,
  p: { bountyManager: Address; fromBlock: bigint; chunkSize?: bigint },
): Promise<Address[]> {
  // viem caches the block number for a few seconds: a just-confirmed change would be missed.
  const latest = await client.getBlockNumber({ cacheTime: 0 });
  const reviewers = new Set<Address>();

  for (const range of blockRanges(p.fromBlock, latest, p.chunkSize ?? LOG_CHUNK_SIZE)) {
    const logs = await client.getLogs({ address: p.bountyManager, events: REVIEWER_EVENTS, strict: true, ...range });
    for (const log of logs) {
      if (log.eventName === "ReviewerAdded") reviewers.add(log.args.reviewer);
      else reviewers.delete(log.args.reviewer);
    }
  }
  return [...reviewers];
}

/**
 * The reviewers seated on one bounty, in the order they joined, from its ReviewerJoinedBounty
 * events (the contract keeps the seat list private). No one can leave a seat yet, so every
 * join counts.
 */
export async function fetchBountyReviewers(
  client: ReviewersClient,
  p: { bountyManager: Address; bountyId: bigint; fromBlock: bigint; chunkSize?: bigint },
): Promise<Address[]> {
  // viem caches the block number for a few seconds: a join just confirmed would be missed.
  const latest = await client.getBlockNumber({ cacheTime: 0 });
  const seated: Address[] = [];

  for (const range of blockRanges(p.fromBlock, latest, p.chunkSize ?? LOG_CHUNK_SIZE)) {
    const logs = await client.getLogs({
      address: p.bountyManager,
      event: JOINED_EVENT,
      args: { bountyId: p.bountyId },
      strict: true,
      ...range,
    });
    seated.push(...logs.map((log) => log.args.reviewer));
  }
  return seated;
}
