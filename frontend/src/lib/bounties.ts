import type { Address } from "viem";

import { type BountyPhase, bountyPhase } from "./bountyPhase";
import { type EventScan, eventsNamed } from "./events";
import { type IssueRef, parseIssueUrl, sameIssue } from "./issueUrl";
import type { Ladder } from "./ladder";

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
  /** Commits locked so far (sent or not). */
  submissionCount: bigint;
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
  /** Commits locked so far, sent or not: with none at the deadline, the bounty is cancelled instead of reviewed. */
  submissionCount: bigint;
};

/**
 * Every bounty's owner, issue URL and creation time, by id, from the scan's BountyCreated events
 * (the contract doesn't store them).
 */
export function bountyCreations(scan: Pick<EventScan, "bountyManager">): Map<bigint, BountyCreation> {
  return new Map(
    eventsNamed(scan.bountyManager, "BountyCreated").map(({ args, timestamp }) => [
      args.id,
      { id: args.id, owner: args.owner, issueUrl: args.issueUrl, createdAt: timestamp },
    ]),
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
      submissionCount: bounty.submissionCount,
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
