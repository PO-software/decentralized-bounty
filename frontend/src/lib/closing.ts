/** The call that moves a bounty to its next step: anyone may send it once it is due. */
export type ClosingStep = "openReview" | "finalize";

// BountyState in the contract.
const REVIEWERS_REGISTRATION = 0;
const OPEN = 1;
const REVIEW_IN_PROGRESS = 2;

/**
 * Which call the bounty is due for, from its stored state and dates, with the contract's strict
 * comparisons (due only once `now` is past the date): `openReview` after the deadline,
 * `finalize` after the review end, or after the registration end for a bounty whose seats never
 * filled (finalize cancels it). Undefined when nothing is due.
 */
export function closingStep(
  b: { state: number; registrationEnd: bigint; deadline: bigint; reviewEnd: bigint },
  now: bigint,
): ClosingStep | undefined {
  if (b.state === OPEN && now > b.deadline) return "openReview";
  if (b.state === REVIEW_IN_PROGRESS && now > b.reviewEnd) return "finalize";
  if (b.state === REVIEWERS_REGISTRATION && now > b.registrationEnd) return "finalize";
  return undefined;
}
