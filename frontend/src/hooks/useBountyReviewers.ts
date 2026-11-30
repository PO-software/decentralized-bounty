import { useQuery } from "@tanstack/react-query";
import type { Address } from "viem";
import { usePublicClient } from "wagmi";

import { fetchBountyReviewers } from "../lib/reviewers";
import type { ReadChain } from "./useReadChain";
import type { ReviewersResult } from "./useReviewers";

/** The reviewers seated on one bounty, in the order they joined, rebuilt from its ReviewerJoinedBounty events. */
export function useBountyReviewers(read: ReadChain, bountyId: bigint): ReviewersResult {
  const { chainId, deployment } = read;
  const client = usePublicClient({ chainId });

  const query = useQuery({
    queryKey: ["bountyReviewers", chainId, deployment?.bountyManager, bountyId.toString()],
    queryFn: (): Promise<Address[]> =>
      fetchBountyReviewers(client!, {
        bountyManager: deployment!.bountyManager,
        bountyId,
        fromBlock: deployment!.bountyManagerDeployBlock,
      }),
    enabled: client !== undefined && deployment !== undefined,
  });

  return {
    reviewers: query.data,
    isLoading: query.isLoading,
    isError: query.isError,
    refetch: () => void query.refetch(),
  };
}
