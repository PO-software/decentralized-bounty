import { type Address, encodePacked, type Hex, keccak256 } from "viem";

import { type EventScan, eventsNamed } from "./events";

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

/**
 * A bounty's submissions, in id order, from its events: the contract keeps them private
 * (the pull request URL is only in the event). Each event is final: a commit is locked once,
 * and its pull request is sent once.
 */
export function submissionsOf(scan: Pick<EventScan, "bountyManager">, bountyId: bigint): SubmissionView[] {
  const opened = new Map(
    eventsNamed(scan.bountyManager, "SubmissionOpened")
      .filter(({ args }) => args.bountyId === bountyId)
      .map(({ args }) => [args.submissionId, { commitSha: args.commitSha, prUrl: args.prUrl }]),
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
