import { useQuery } from "@tanstack/react-query";
import { usePublicClient } from "wagmi";

import type { BountyView } from "../lib/bounties";
import { readShare, type Share, type ShareView } from "../lib/claims";
import type { ReadChain } from "./useReadChain";

export type ShareResult = {
  view?: ShareView;
  isLoading: boolean;
  isError: boolean;
  refetch: () => void;
};

// BountyState in the contract: claims only exist once the bounty is closed or cancelled.
const CLOSED = 3;
const CANCELLED = 4;

/** The connected wallet's share of a closed or cancelled bounty: the contract's dry-run answer, and its past claim. */
export function useShare(read: ReadChain, bounty: BountyView, share: Share | undefined): ShareResult {
  const { chainId, deployment, account } = read;
  const client = usePublicClient({ chainId });
  const ended = bounty.state === CLOSED || bounty.state === CANCELLED;

  const query = useQuery({
    queryKey: ["share", chainId, deployment?.bountyManager, account, bounty.id.toString()],
    queryFn: () =>
      readShare(client!, {
        bountyManager: deployment!.bountyManager,
        account: account!,
        bountyId: bounty.id,
        share: share!,
        fromBlock: deployment!.bountyManagerDeployBlock,
      }),
    enabled: client !== undefined && deployment !== undefined && account !== undefined && share !== undefined && ended,
  });

  return {
    view: query.data,
    isLoading: query.isLoading,
    isError: query.isError,
    refetch: () => void query.refetch(),
  };
}
