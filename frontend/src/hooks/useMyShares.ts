import { useQuery } from "@tanstack/react-query";
import { usePublicClient } from "wagmi";

import type { BountyView } from "../lib/bounties";
import { type ClaimRow, claimableShares } from "../lib/claims";
import { useEvents } from "./useEvents";
import type { ReadChain } from "./useReadChain";

export type MySharesResult = {
  /** The shares the connected wallet can claim now, newest bounty first. */
  rows?: ClaimRow[];
  isLoading: boolean;
  isError: boolean;
  refetch: () => void;
};

/**
 * Every share the connected wallet can claim now, across all bounties (the profile's "To claim"):
 * its roles come from the shared event scan, then one dry run per ended bounty.
 */
export function useMyShares(read: ReadChain, bounties: readonly BountyView[] | undefined): MySharesResult {
  const { chainId, deployment, account } = read;
  const client = usePublicClient({ chainId });
  const { scan, isError: scanFailed } = useEvents(read);

  const query = useQuery({
    queryKey: [
      "myShares",
      chainId,
      deployment?.bountyManager,
      account,
      (bounties ?? []).map((bounty) => `${bounty.id}:${bounty.state}`).join(","),
      // A refresh that found no event changes nothing: no dry run again.
      scan?.bountyManager.length,
    ],
    queryFn: () =>
      claimableShares(client!, {
        scan: scan!,
        bountyManager: deployment!.bountyManager,
        account: account!,
        bounties: bounties!,
      }),
    enabled:
      client !== undefined && deployment !== undefined && account !== undefined && bounties !== undefined && scan !== undefined,
  });

  return {
    rows: query.data,
    isLoading: query.isLoading,
    isError: query.isError || scanFailed,
    refetch: () => void query.refetch(),
  };
}
