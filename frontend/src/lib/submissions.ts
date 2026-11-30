import { type Address, encodePacked, getAbiItem, type Hex, keccak256, type PublicClient } from "viem";

import { bountyManagerAbi } from "../contracts";
import { blockRanges, LOG_CHUNK_SIZE } from "./purchases";

/**
 * One submission: locked by its hunter (SubmissionPreRegistered), then opened with its pull
 * request (SubmissionOpened). Ids count from 1 per bounty, in the order the commits were locked.
 */
export type SubmissionView = {
  id: bigint;
  hunter: Address;
  /** Set once the hunter sent the pull request; until then only a hash of the commit is on-chain. */
  opened?: { commitSha: Hex; prUrl: string };
};

const PRE_REGISTERED_EVENT = getAbiItem({ abi: bountyManagerAbi, name: "SubmissionPreRegistered" });
const OPENED_EVENT = getAbiItem({ abi: bountyManagerAbi, name: "SubmissionOpened" });

export type SubmissionsClient = Pick<PublicClient, "getBlockNumber" | "getLogs">;

/**
 * A bounty's submissions, in id order, from its events: the contract keeps them private
 * (the pull request URL is only in the event). Each event is final: a commit is locked once,
 * and its pull request is sent once.
 */
export async function fetchSubmissions(
  client: SubmissionsClient,
  p: { bountyManager: Address; bountyId: bigint; fromBlock: bigint; chunkSize?: bigint },
): Promise<SubmissionView[]> {
  // viem caches the block number for a few seconds: a submission just confirmed would be missed.
  const latest = await client.getBlockNumber({ cacheTime: 0 });
  const byId = new Map<bigint, SubmissionView>();
  const openedById = new Map<bigint, { commitSha: Hex; prUrl: string }>();

  for (const range of blockRanges(p.fromBlock, latest, p.chunkSize ?? LOG_CHUNK_SIZE)) {
    const filter = { address: p.bountyManager, args: { bountyId: p.bountyId }, strict: true, ...range } as const;
    const [locked, opened] = await Promise.all([
      client.getLogs({ ...filter, event: PRE_REGISTERED_EVENT }),
      client.getLogs({ ...filter, event: OPENED_EVENT }),
    ]);
    for (const { args } of locked) byId.set(args.submissionId, { id: args.submissionId, hunter: args.hunter });
    for (const { args } of opened) openedById.set(args.submissionId, { commitSha: args.commitSha, prUrl: args.prUrl });
  }

  return [...byId.values()]
    .map((submission) => {
      const opened = openedById.get(submission.id);
      return opened ? { ...submission, opened } : submission;
    })
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * The earliest submission that opened the same commit before this one, if any. Its commit was
 * hidden until it was locked, so the lowest id is the original and any later one a copy.
 */
export function copyOf(submissions: readonly SubmissionView[], submission: SubmissionView): bigint | undefined {
  const sha = submission.opened?.commitSha.toLowerCase();
  if (sha === undefined) return undefined;
  let earliest: bigint | undefined;
  for (const other of submissions) {
    if (other.id >= submission.id || other.opened?.commitSha.toLowerCase() !== sha) continue;
    if (earliest === undefined || other.id < earliest) earliest = other.id;
  }
  return earliest;
}

/** What a hunter locks: the hash the contract checks when the pull request is sent. */
export function commitment(commitSha: Hex, wallet: Address): Hex {
  return keccak256(encodePacked(["bytes20", "address"], [commitSha, wallet]));
}
