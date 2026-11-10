import { useQuery } from "@tanstack/react-query";
import type { Address } from "viem";
import { usePublicClient } from "wagmi";

import { fetchReviewers } from "../lib/reviewers";
import type { ReadChain } from "./useReadChain";

export type ReviewersResult = {
  reviewers?: Address[];
  isLoading: boolean;
  isError: boolean;
  refetch: () => void;
};

/** The reviewer whitelist on the read chain, rebuilt from the bounty manager's events. */
export function useReviewers(read: ReadChain): ReviewersResult {
  const { chainId, deployment } = read;
  const client = usePublicClient({ chainId });

  const query = useQuery({
    queryKey: ["reviewers", chainId, deployment?.bountyManager],
    queryFn: () =>
      fetchReviewers(client!, { bountyManager: deployment!.bountyManager, fromBlock: deployment!.bountyManagerDeployBlock }),
    enabled: client !== undefined && deployment !== undefined,
  });

  return {
    reviewers: query.data,
    isLoading: query.isLoading,
    isError: query.isError,
    refetch: () => void query.refetch(),
  };
}
