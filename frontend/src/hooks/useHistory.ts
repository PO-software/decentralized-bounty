import { useQuery } from "@tanstack/react-query";
import { usePublicClient } from "wagmi";

import type { BountyView } from "../lib/bounties";
import { fetchHistory, type HistoryRow } from "../lib/history";
import { useEvents } from "./useEvents";
import type { ReadChain } from "./useReadChain";

export type HistoryResult = {
  /** Newest first. */
  rows?: HistoryRow[];
  isLoading: boolean;
  isError: boolean;
};

/**
 * The connected wallet's LINT history on the read chain: purchases, LINT spent in the app,
 * claims, from the shared event scan (only the burned-stake check asks the contract).
 */
export function useHistory(
  read: ReadChain,
  bounties: readonly BountyView[] | undefined,
  rate: bigint | undefined,
): HistoryResult {
  const { chainId, deployment, account } = read;
  const client = usePublicClient({ chainId });
  const { scan, isError: scanFailed } = useEvents(read);

  const query = useQuery({
    queryKey: [
      "history",
      chainId,
      deployment?.bountyManager,
      account,
      (bounties ?? []).map((bounty) => `${bounty.id}:${bounty.state}`).join(","),
      // A refresh that found no event changes nothing: no dry run again.
      scan && scan.shop.length + scan.bountyManager.length,
    ],
    queryFn: () =>
      fetchHistory(client!, {
        scan: scan!,
        bountyManager: deployment!.bountyManager,
        account: account!,
        rate: rate!,
        bounties: bounties!,
      }),
    enabled:
      client !== undefined &&
      deployment !== undefined &&
      account !== undefined &&
      rate !== undefined &&
      bounties !== undefined &&
      scan !== undefined,
  });

  return { rows: query.data, isLoading: query.isLoading, isError: query.isError || scanFailed };
}
