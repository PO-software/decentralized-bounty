/** What the app shows for a bounty: its stored state, completed by the clock. */
export type BountyPhase = "reviewers-join" | "open" | "review" | "ended" | "closed" | "cancelled";

/** In the order of the list filter. */
export const PHASES: readonly BountyPhase[] = ["reviewers-join", "open", "review", "ended", "closed", "cancelled"];

export const PHASE_LABELS: Record<BountyPhase, string> = {
  "reviewers-join": "reviewers join",
  open: "open",
  review: "in review",
  ended: "ended",
  closed: "closed",
  cancelled: "cancelled",
};

// BountyState in the contract.
const REVIEWERS_REGISTRATION = 0;
const OPEN = 1;
const CLOSED = 3;
const CANCELLED = 4;

/**
 * Closed and cancelled come from the contract, and so does Open: filling the last reviewer
 * seat opens a bounty, even before its registration end. Otherwise the clock decides against
 * the bounty's own stored dates, because the contract's state only moves when a transaction
 * moves it (KeeperHub will put open bounties in review at their deadline):
 * - still waiting for reviewers: joining until the registration end, which the contract
 *   enforces; after it, the bounty can't open any more and waits to be cancelled;
 * - open until the deadline, then in review until the review end, then ended until closed;
 * - open with no commit locked at the deadline: ended at once, since the next call
 *   (`openReview`) cancels it instead of starting a review.
 */
export function bountyPhase(
  b: { state: number; registrationEnd: bigint; deadline: bigint; reviewEnd: bigint; submissionCount: bigint },
  now: bigint,
): BountyPhase {
  if (b.state === CLOSED) return "closed";
  if (b.state === CANCELLED) return "cancelled";
  if (b.state === REVIEWERS_REGISTRATION) return now < b.registrationEnd ? "reviewers-join" : "ended";
  if (b.state === OPEN && now < b.deadline) return "open";
  if (b.state === OPEN && b.submissionCount === 0n) return "ended";
  if (now < b.reviewEnd) return "review";
  return "ended";
}

export function isBountyPhase(value: string | null): value is BountyPhase {
  return value !== null && (PHASES as readonly string[]).includes(value);
}
