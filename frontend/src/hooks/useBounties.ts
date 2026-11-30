import { useQuery } from "@tanstack/react-query";
import { useConfig, usePublicClient } from "wagmi";
import { readContracts } from "wagmi/actions";

import { bountyManagerAbi } from "../contracts";
import { type BountyView, fetchBountyCreations, joinBounties } from "../lib/bounties";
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
 * BountyCreated events for the issue URL and creation time.
 */
export function useBounties(read: ReadChain): BountiesResult {
  const config = useConfig();
  const { chainId, deployment } = read;
  const client = usePublicClient({ chainId });

  const query = useQuery({
    queryKey: ["bounties", chainId, deployment?.bountyManager],
    queryFn: async () => {
      const address = deployment!.bountyManager;
      const count = await client!.readContract({ address, abi: bountyManagerAbi, functionName: "bountyCount" });
      const ids = Array.from({ length: Number(count) }, (_, i) => BigInt(i + 1));
      const onchain =
        ids.length === 0
          ? []
          : await readContracts(config, {
              allowFailure: false,
              contracts: ids.map((id) => ({
                address,
                abi: bountyManagerAbi,
                functionName: "getBounty" as const,
                args: [id] as const,
                chainId,
              })),
            });
      const creations = await fetchBountyCreations(client!, {
        bountyManager: address,
        fromBlock: deployment!.bountyManagerDeployBlock,
      });
      return joinBounties(onchain, creations);
    },
    enabled: client !== undefined && deployment !== undefined,
  });

  return {
    bounties: query.data,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isError: query.isError,
    refetch: () => void query.refetch(),
  };
}
