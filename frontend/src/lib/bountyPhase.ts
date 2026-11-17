/** What the app shows for a bounty: its stored state, completed by the clock. */
export type BountyPhase = "reviewers-join" | "open" | "ended" | "closed" | "cancelled";

/** In the order of the list filter. */
export const PHASES: readonly BountyPhase[] = ["reviewers-join", "open", "ended", "closed", "cancelled"];

export const PHASE_LABELS: Record<BountyPhase, string> = {
  "reviewers-join": "reviewers join",
  open: "open",
  ended: "ended",
  closed: "closed",
  cancelled: "cancelled",
};

// BountyState in the contract.
const OPEN = 1;
const CLOSED = 2;
const CANCELLED = 3;

/**
 * Closed and cancelled come from the contract. Otherwise the clock decides against the
 * bounty's own stored registration end and deadline, since nothing on-chain moves a
 * bounty out of registration yet (a stored Open is trusted).
 */
export function bountyPhase(b: { state: number; registrationEnd: bigint; deadline: bigint }, now: bigint): BountyPhase {
  if (b.state === CLOSED) return "closed";
  if (b.state === CANCELLED) return "cancelled";
  if (b.state !== OPEN && now < b.registrationEnd) return "reviewers-join";
  if (now < b.deadline) return "open";
  return "ended";
}

export function isBountyPhase(value: string | null): value is BountyPhase {
  return value !== null && (PHASES as readonly string[]).includes(value);
}
