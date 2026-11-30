import { type Address, isAddressEqual } from "viem";
import { useReadContract } from "wagmi";

import { bountyManagerAbi, shopAbi } from "../contracts";
import type { ReadChain } from "./useReadChain";

export type AdminRights = {
  /** An owner is still loading: grant nothing yet. */
  isLoading: boolean;
  /** Owns at least one contract: the admin page and tab are shown. */
  isAdmin: boolean;
  ownsShop: boolean;
  ownsBountyManager: boolean;
};

/** The connected wallet's admin rights: being the owner() of the shop and/or the bounty manager. */
export function useAdmin(read: ReadChain): AdminRights {
  const { chainId, account, deployment } = read;
  const enabled = deployment !== undefined && account !== undefined;

  const shopOwner = useReadContract({
    address: deployment?.shop,
    abi: shopAbi,
    functionName: "owner",
    chainId,
    query: { enabled },
  });
  const bountyManagerOwner = useReadContract({
    address: deployment?.bountyManager,
    abi: bountyManagerAbi,
    functionName: "owner",
    chainId,
    query: { enabled },
  });

  const isLoading = enabled && (shopOwner.isPending || bountyManagerOwner.isPending);
  const owns = (owner?: Address) =>
    !isLoading && account !== undefined && owner !== undefined && isAddressEqual(owner, account);
  const ownsShop = owns(shopOwner.data);
  const ownsBountyManager = owns(bountyManagerOwner.data);

  return { isLoading, isAdmin: ownsShop || ownsBountyManager, ownsShop, ownsBountyManager };
}
