import { useQuery, useQueryClient } from "@tanstack/react-query";
import { usePublicClient } from "wagmi";

import { type EventScan, scanEvents } from "../lib/events";
import type { ReadChain } from "./useReadChain";

export type EventsResult = {
  scan?: EventScan;
  isLoading: boolean;
  /** A (re)scan is running, e.g. right after a transaction. */
  isFetching: boolean;
  isError: boolean;
  /** Reads the blocks added since the last scan; joins a scan already running. */
  refetch: () => void;
};

/**
 * Every event of the shop and the bounty manager on the read chain, from one shared scan that
 * every page section filters (React Query keeps it per chain and deployment). Each refresh only
 * reads the blocks added since the cached scan; every confirmed transaction triggers one (useTx).
 */
export function useEvents(read: ReadChain): EventsResult {
  const { chainId, deployment } = read;
  const client = usePublicClient({ chainId });
  const queryClient = useQueryClient();
  const queryKey = ["events", chainId, deployment?.shop, deployment?.bountyManager];

  const query = useQuery({
    queryKey,
    queryFn: () =>
      scanEvents(client!, {
        shop: deployment!.shop,
        bountyManager: deployment!.bountyManager,
        fromBlock:
          deployment!.shopDeployBlock < deployment!.bountyManagerDeployBlock
            ? deployment!.shopDeployBlock
            : deployment!.bountyManagerDeployBlock,
        previous: queryClient.getQueryData<EventScan>(queryKey),
      }),
    enabled: client !== undefined && deployment !== undefined,
    // Several sections mount together: one scan serves them all for a few seconds.
    staleTime: 10_000,
  });

  return {
    scan: query.data,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isError: query.isError,
    refetch: () => void query.refetch({ cancelRefetch: false }),
  };
}
