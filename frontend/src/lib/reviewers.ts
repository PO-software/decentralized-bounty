import type { Address } from "viem";

import { type EventScan, eventsNamed } from "./events";

/**
 * The current reviewer whitelist, rebuilt from the bounty manager's ReviewerAdded /
 * ReviewerRemoved events (the contract has no getter for it), in the order the reviewers were
 * added. The scan holds the events oldest first, so the last event for an address wins.
 */
export function reviewerPool(scan: Pick<EventScan, "bountyManager">): Address[] {
  const reviewers = new Set<Address>();
  for (const event of scan.bountyManager) {
    if (event.eventName === "ReviewerAdded") reviewers.add(event.args.reviewer);
    else if (event.eventName === "ReviewerRemoved") reviewers.delete(event.args.reviewer);
  }
  return [...reviewers];
}

/**
 * The reviewers seated on one bounty, in the order they joined, from its ReviewerJoinedBounty
 * events (the contract keeps the seat list private). No one can leave a seat yet, so every
 * join counts.
 */
export function bountyReviewers(scan: Pick<EventScan, "bountyManager">, bountyId: bigint): Address[] {
  return eventsNamed(scan.bountyManager, "ReviewerJoinedBounty")
    .filter(({ args }) => args.bountyId === bountyId)
    .map(({ args }) => args.reviewer);
}
