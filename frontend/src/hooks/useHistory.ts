import { useQuery } from "@tanstack/react-query";
import { usePublicClient } from "wagmi";

import type { BountyView } from "../lib/bounties";
import { fetchHistory, type HistoryRow } from "../lib/history";
import type { ReadChain } from "./useReadChain";

export type HistoryResult = {
  /** Newest first. */
  rows?: HistoryRow[];
  isLoading: boolean;
  isError: boolean;
};

/** The connected wallet's LINT history on the read chain: purchases, LINT spent in the app, claims. */
export function useHistory(
  read: ReadChain,
  bounties: readonly BountyView[] | undefined,
  rate: bigint | undefined,
): HistoryResult {
  const { chainId, deployment, account } = read;
  const client = usePublicClient({ chainId });

  const query = useQuery({
    queryKey: [
      "history",
      chainId,
      deployment?.bountyManager,
      account,
      (bounties ?? []).map((bounty) => `${bounty.id}:${bounty.state}`).join(","),
    ],
    queryFn: () =>
      fetchHistory(client!, {
        shop: deployment!.shop,
        bountyManager: deployment!.bountyManager,
        account: account!,
        shopFromBlock: deployment!.shopDeployBlock,
        bountyManagerFromBlock: deployment!.bountyManagerDeployBlock,
        rate: rate!,
        bounties: bounties!,
      }),
    enabled:
      client !== undefined && deployment !== undefined && account !== undefined && rate !== undefined && bounties !== undefined,
  });

  return { rows: query.data, isLoading: query.isLoading, isError: query.isError };
}
