import { useMemo } from "react";

import { bountyReviewers } from "../lib/reviewers";
import { useEvents } from "./useEvents";
import type { ReadChain } from "./useReadChain";
import type { ReviewersResult } from "./useReviewers";

/** The reviewers seated on one bounty, in the order they joined, from its ReviewerJoinedBounty events in the shared scan. */
export function useBountyReviewers(read: ReadChain, bountyId: bigint): ReviewersResult {
  const events = useEvents(read);
  const managerEvents = events.scan?.bountyManager;
  const reviewers = useMemo(
    () => managerEvents && bountyReviewers({ bountyManager: managerEvents }, bountyId),
    [managerEvents, bountyId],
  );

  return { reviewers, isLoading: events.isLoading, isError: events.isError, refetch: events.refetch };
}
