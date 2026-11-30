import { useQuery } from "@tanstack/react-query";
import { usePublicClient } from "wagmi";

import type { BountyView } from "../lib/bounties";
import { type ClaimRow, claimableShares } from "../lib/claims";
import type { ReadChain } from "./useReadChain";

export type MySharesResult = {
  /** The shares the connected wallet can claim now, newest bounty first. */
  rows?: ClaimRow[];
  isLoading: boolean;
  isError: boolean;
  refetch: () => void;
};

/** Every share the connected wallet can claim now, across all bounties (the profile's "To claim"). */
export function useMyShares(read: ReadChain, bounties: readonly BountyView[] | undefined): MySharesResult {
  const { chainId, deployment, account } = read;
  const client = usePublicClient({ chainId });

  const query = useQuery({
    queryKey: [
      "myShares",
      chainId,
      deployment?.bountyManager,
      account,
      (bounties ?? []).map((bounty) => `${bounty.id}:${bounty.state}`).join(","),
    ],
    queryFn: () =>
      claimableShares(client!, {
        bountyManager: deployment!.bountyManager,
        account: account!,
        fromBlock: deployment!.bountyManagerDeployBlock,
        bounties: bounties!,
      }),
    enabled: client !== undefined && deployment !== undefined && account !== undefined && bounties !== undefined,
  });

  return {
    rows: query.data,
    isLoading: query.isLoading,
    isError: query.isError,
    refetch: () => void query.refetch(),
  };
}
