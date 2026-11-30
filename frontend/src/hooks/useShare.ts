import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { usePublicClient } from "wagmi";

import type { BountyView } from "../lib/bounties";
import { checkShare, pastClaim, type Share, type ShareView } from "../lib/claims";
import { useEvents } from "./useEvents";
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

/**
 * The connected wallet's share of a closed or cancelled bounty: the contract's dry-run answer,
 * and its past claim from the shared event scan.
 */
export function useShare(read: ReadChain, bounty: BountyView, share: Share | undefined): ShareResult {
  const { chainId, deployment, account } = read;
  const client = usePublicClient({ chainId });
  const events = useEvents(read);
  const ended = bounty.state === CLOSED || bounty.state === CANCELLED;

  const query = useQuery({
    queryKey: ["share", chainId, deployment?.bountyManager, account, bounty.id.toString()],
    queryFn: () => checkShare(client!, { bountyManager: deployment!.bountyManager, account: account!, bountyId: bounty.id, share: share! }),
    enabled: client !== undefined && deployment !== undefined && account !== undefined && share !== undefined && ended,
  });

  const status = query.data;
  const managerEvents = events.scan?.bountyManager;
  // A claimed share waits for the scan, so its amount and date show with it.
  const view = useMemo((): ShareView | undefined => {
    if (!status) return undefined;
    if (status.status !== "claimed") return { status };
    if (!managerEvents || !account || !share) return undefined;
    const claim = pastClaim({ bountyManager: managerEvents }, { account, bountyId: bounty.id, share });
    return claim ? { status, claim } : { status };
  }, [status, managerEvents, account, share, bounty.id]);

  return {
    view,
    isLoading: query.isLoading || (status?.status === "claimed" && events.isLoading),
    isError: query.isError || (status?.status === "claimed" && events.isError),
    refetch: () => {
      void query.refetch();
      events.refetch();
    },
  };
}
