import { useMemo } from "react";
import type { Address } from "viem";

import { reviewerPool } from "../lib/reviewers";
import { useEvents } from "./useEvents";
import type { ReadChain } from "./useReadChain";

export type ReviewersResult = {
  reviewers?: Address[];
  isLoading: boolean;
  isError: boolean;
  refetch: () => void;
};

/** The reviewer whitelist on the read chain, rebuilt from the bounty manager's events in the shared scan. */
export function useReviewers(read: ReadChain): ReviewersResult {
  const events = useEvents(read);
  const managerEvents = events.scan?.bountyManager;
  const reviewers = useMemo(() => managerEvents && reviewerPool({ bountyManager: managerEvents }), [managerEvents]);

  return { reviewers, isLoading: events.isLoading, isError: events.isError, refetch: events.refetch };
}
