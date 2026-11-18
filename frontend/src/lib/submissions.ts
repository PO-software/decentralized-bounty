import { type Address, getAbiItem, type Hex, type PublicClient } from "viem";

import { bountyManagerAbi } from "../contracts";
import { blockRanges, LOG_CHUNK_SIZE } from "./purchases";

/** One hunter's submission, as its SubmissionCreated event tells it. */
export type SubmissionView = { hunter: Address; prUrl: string; commitSha: Hex };

const SUBMITTED_EVENT = getAbiItem({ abi: bountyManagerAbi, name: "SubmissionCreated" });

export type SubmissionsClient = Pick<PublicClient, "getBlockNumber" | "getLogs">;

/**
 * A bounty's submissions, in the order they were sent, from its SubmissionCreated events:
 * the contract keeps them by hunter and has no getter (the pull request URL is only in the
 * event). A submission can't be edited, so each event is final.
 */
export async function fetchSubmissions(
  client: SubmissionsClient,
  p: { bountyManager: Address; bountyId: bigint; fromBlock: bigint; chunkSize?: bigint },
): Promise<SubmissionView[]> {
  // viem caches the block number for a few seconds: a submission just confirmed would be missed.
  const latest = await client.getBlockNumber({ cacheTime: 0 });
  const submissions: SubmissionView[] = [];

  for (const range of blockRanges(p.fromBlock, latest, p.chunkSize ?? LOG_CHUNK_SIZE)) {
    const logs = await client.getLogs({
      address: p.bountyManager,
      event: SUBMITTED_EVENT,
      args: { bountyId: p.bountyId },
      strict: true,
      ...range,
    });
    submissions.push(...logs.map(({ args: { hunter, prUrl, commitSha } }) => ({ hunter, prUrl, commitSha })));
  }
  return submissions;
}
