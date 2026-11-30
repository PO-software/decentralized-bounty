import { useQuery } from "@tanstack/react-query";
import { usePublicClient } from "wagmi";

import { fetchSubmissions, type SubmissionView } from "../lib/submissions";
import type { ReadChain } from "./useReadChain";

export type SubmissionsResult = {
  /** In the order they were sent. */
  submissions?: SubmissionView[];
  isError: boolean;
  refetch: () => void;
};

/** One bounty's submissions, rebuilt from its SubmissionCreated events. */
export function useSubmissions(read: ReadChain, bountyId: bigint): SubmissionsResult {
  const { chainId, deployment } = read;
  const client = usePublicClient({ chainId });

  const query = useQuery({
    queryKey: ["submissions", chainId, deployment?.bountyManager, bountyId.toString()],
    queryFn: () =>
      fetchSubmissions(client!, {
        bountyManager: deployment!.bountyManager,
        bountyId,
        fromBlock: deployment!.bountyManagerDeployBlock,
      }),
    enabled: client !== undefined && deployment !== undefined,
  });

  return { submissions: query.data, isError: query.isError, refetch: () => void query.refetch() };
}
