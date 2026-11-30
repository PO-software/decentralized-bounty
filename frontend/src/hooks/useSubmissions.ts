import { useMemo } from "react";

import { submissionsOf, type SubmissionView } from "../lib/submissions";
import { useEvents } from "./useEvents";
import type { ReadChain } from "./useReadChain";

export type SubmissionsResult = {
  /** In the order they were sent. */
  submissions?: SubmissionView[];
  isError: boolean;
  refetch: () => void;
};

/** One bounty's submissions, rebuilt from its events in the shared scan. */
export function useSubmissions(read: ReadChain, bountyId: bigint): SubmissionsResult {
  const events = useEvents(read);
  const managerEvents = events.scan?.bountyManager;
  const submissions = useMemo(
    () => managerEvents && submissionsOf({ bountyManager: managerEvents }, bountyId),
    [managerEvents, bountyId],
  );

  return { submissions, isError: events.isError, refetch: events.refetch };
}
