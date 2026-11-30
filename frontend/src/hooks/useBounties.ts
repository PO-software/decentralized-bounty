import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { useConfig, usePublicClient } from "wagmi";
import { readContracts } from "wagmi/actions";

import { bountyManagerAbi } from "../contracts";
import { bountyCreations, type BountyView, joinBounties } from "../lib/bounties";
import { useEvents } from "./useEvents";
import type { ReadChain } from "./useReadChain";

export type BountiesResult = {
  /** Newest first. */
  bounties?: BountyView[];
  isLoading: boolean;
  /** A (re)fetch is running, e.g. right after a bounty was created. */
  isFetching: boolean;
  isError: boolean;
  refetch: () => void;
};

/**
 * All bounties on the read chain: bountyCount, then getBounty(1..n) (one multicall
 * where the chain has Multicall3, one call each otherwise), joined with their
 * BountyCreated events from the shared scan for the issue URL and creation time.
 */
export function useBounties(read: ReadChain): BountiesResult {
  const config = useConfig();
  const { chainId, deployment } = read;
  const client = usePublicClient({ chainId });

  const events = useEvents(read);

  const query = useQuery({
    queryKey: ["bounties", chainId, deployment?.bountyManager],
    queryFn: async () => {
      const address = deployment!.bountyManager;
      const count = await client!.readContract({ address, abi: bountyManagerAbi, functionName: "bountyCount" });
      const ids = Array.from({ length: Number(count) }, (_, i) => BigInt(i + 1));
      if (ids.length === 0) return [];
      return readContracts(config, {
        allowFailure: false,
        contracts: ids.map((id) => ({
          address,
          abi: bountyManagerAbi,
          functionName: "getBounty" as const,
          args: [id] as const,
          chainId,
        })),
      });
    },
    enabled: client !== undefined && deployment !== undefined,
  });

  // The scan keeps its event list's identity while no event arrives, so nothing is recomputed.
  const managerEvents = events.scan?.bountyManager;
  const onchain = query.data;
  const bounties = useMemo(
    () => (onchain && managerEvents ? joinBounties(onchain, bountyCreations({ bountyManager: managerEvents })) : undefined),
    [onchain, managerEvents],
  );

  return {
    bounties,
    isLoading: query.isLoading || events.isLoading,
    isFetching: query.isFetching || events.isFetching,
    isError: query.isError || events.isError,
    refetch: () => {
      void query.refetch();
      events.refetch();
    },
  };
}
