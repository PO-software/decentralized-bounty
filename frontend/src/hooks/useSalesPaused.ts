import { useReadContract } from "wagmi";

import { shopAbi } from "../contracts";
import type { ReadChain } from "./useReadChain";

/**
 * Whether the shop's sales are paused (Shop.paused()). Undefined while loading, and on a shop
 * deployed before the pause existed, whose call fails: the page then lets the contract decide.
 * A confirmed pause or resume re-reads it (useTx invalidates every contract read).
 */
export function useSalesPaused(read: ReadChain): boolean | undefined {
  const { chainId, deployment } = read;
  const paused = useReadContract({
    address: deployment?.shop,
    abi: shopAbi,
    functionName: "paused",
    chainId,
    query: { enabled: deployment !== undefined },
  });
  return paused.data;
}
