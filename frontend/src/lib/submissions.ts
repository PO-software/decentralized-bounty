import { type Address, encodePacked, type Hex, keccak256 } from "viem";

import { type EventScan, eventsNamed } from "./events";

/** One reviewer's score of a submission (SubmissionReviewed): 0 to 4, final. */
export type Score = { reviewer: Address; score: number };

/**
 * One submission: locked by its hunter (SubmissionPreRegistered), then opened with its pull
 * request (SubmissionOpened), then scored by the seats (SubmissionReviewed). Ids count from 1
 * per bounty, in the order the commits were locked.
 */
export type SubmissionView = {
  id: bigint;
  hunter: Address;
  /**
   * Set once the hunter sent the pull request; until then only a hash of the commit is on-chain.
   * Its scores are in the order they were cast.
   */
  opened?: { commitSha: Hex; prUrl: string; scores: Score[] };
};

/**
 * A bounty's submissions, in id order, from its events: the contract keeps them private
 * (the pull request URL and the scores are only in the events). Each event is final: a commit
 * is locked once, its pull request is sent once, and each seat scores it once.
 */
export function submissionsOf(scan: Pick<EventScan, "bountyManager">, bountyId: bigint): SubmissionView[] {
  const scores = new Map<bigint, Score[]>();
  for (const { args } of eventsNamed(scan.bountyManager, "SubmissionReviewed")) {
    if (args.bountyId !== bountyId) continue;
    const list = scores.get(args.submissionId) ?? [];
    list.push({ reviewer: args.reviewer, score: args.score });
    scores.set(args.submissionId, list);
  }
  const opened = new Map(
    eventsNamed(scan.bountyManager, "SubmissionOpened")
      .filter(({ args }) => args.bountyId === bountyId)
      .map(({ args }) => [
        args.submissionId,
        { commitSha: args.commitSha, prUrl: args.prUrl, scores: scores.get(args.submissionId) ?? [] },
      ]),
  );
  return eventsNamed(scan.bountyManager, "SubmissionPreRegistered")
    .filter(({ args }) => args.bountyId === bountyId)
    .map(({ args }): SubmissionView => {
      const pr = opened.get(args.submissionId);
      return pr ? { id: args.submissionId, hunter: args.hunter, opened: pr } : { id: args.submissionId, hunter: args.hunter };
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
