import type { Address, PublicClient } from "viem";

import { bountyManagerAbi } from "../contracts";
import { type BountyPhase, bountyPhase } from "./bountyPhase";
import { type IssueRef, parseIssueUrl, sameIssue } from "./issueUrl";
import type { Ladder } from "./ladder";
import { blockRanges, LOG_CHUNK_SIZE } from "./purchases";

/** What only the BountyCreated event (and its block) knows about a bounty. */
export type BountyCreation = { id: bigint; owner: Address; issueUrl: string; createdAt: bigint };

/** The part of getBounty(id) the pages use. Its timestamps are uint256, which viem returns as bigint. */
export type OnchainBounty = {
  state: number;
  owner: Address;
  rewardLadder: Ladder;
  /** Reviewers who joined so far. */
  reviewersCount: number;
  /** Seats: the number of reviewers the bounty needs. */
  reviewersMaxCount: number;
  reviewersFees: bigint;
  huntersStake: bigint;
  reviewersRegistrationDeadline: bigint;
  openBountyDeadline: bigint;
  reviewDeadline: bigint;
  /** The leader, updated at each score and final once the bounty is closed: the winning submission, 0 when nobody leads. */
  winningSubmissionId: bigint;
  /** The leader's tier (1–4), updated at each score and final once the bounty is closed; 0 when nobody leads. */
  bestScore: number;
};

/** A bounty as the pages show it, timestamps in unix seconds as bigint (like the chain's "now"). */
export type BountyView = {
  id: bigint;
  state: number;
  owner: Address;
  rewardLadder: Ladder;
  /** Seats: the number of reviewers the bounty needs. */
  reviewerSeats: number;
  /** Seats taken so far. */
  reviewersJoined: number;
  /** Fee each reviewer earns, in LINT base units. */
  reviewerFee: bigint;
  /** LINT each hunter locks to submit, copied into the bounty when it was created. */
  hunterStake: bigint;
  issueUrl: string;
  createdAt: bigint;
  /** End of reviewer registration, as stored in the bounty when it was created. */
  registrationEnd: bigint;
  /** Submission deadline (openBountyDeadline): hunters submit until then. */
  deadline: bigint;
  /** End of the review period (reviewDeadline): reviewers score until then. */
  reviewEnd: bigint;
  /** The leader, updated at each score and final once the bounty is closed: the winning submission, 0 when nobody leads. */
  winningSubmissionId: bigint;
  /** The leader's tier (1–4), updated at each score and final once the bounty is closed; 0 when nobody leads. */
  bestScore: number;
};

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
    const { state, owner, rewardLadder } = bounty;
    bounties.push({
      id,
      state,
      owner,
      rewardLadder,
      reviewerSeats: bounty.reviewersMaxCount,
      reviewersJoined: bounty.reviewersCount,
      reviewerFee: bounty.reviewersFees,
      hunterStake: bounty.huntersStake,
      issueUrl: creation.issueUrl,
      createdAt: creation.createdAt,
      registrationEnd: bounty.reviewersRegistrationDeadline,
      deadline: bounty.openBountyDeadline,
      reviewEnd: bounty.reviewDeadline,
      winningSubmissionId: bounty.winningSubmissionId,
      bestScore: bounty.bestScore,
    });
  });
  return bounties.reverse();
}

/**
 * The bounty that still covers this issue, if any: one not closed or cancelled (an ended one
 * still locks its LINT until it is closed or cancelled). Only the app checks this: the contract accepts
 * several bounties per issue (the author's choice, 2026-11-17).
 */
export function activeBountyFor(
  issue: IssueRef,
  bounties: readonly BountyView[],
  now: bigint,
): { bounty: BountyView; phase: BountyPhase } | undefined {
  for (const bounty of bounties) {
    const ref = parseIssueUrl(bounty.issueUrl);
    if (!ref || !sameIssue(ref, issue)) continue;
    const phase = bountyPhase(bounty, now);
    if (phase !== "closed" && phase !== "cancelled") return { bounty, phase };
  }
  return undefined;
}
