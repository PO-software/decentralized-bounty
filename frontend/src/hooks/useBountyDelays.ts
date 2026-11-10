import { useReadContracts } from "wagmi";

import { bountyManagerAbi } from "../contracts";
import type { ReadChain } from "./useReadChain";

export type BountyDelays = {
  /** minDelayForReviewersRegistration, in seconds. */
  registrationDelay?: bigint;
  /** minDelayForOpenBounty, in seconds. */
  openDelay?: bigint;
};

/** The bounty manager's two minimum periods (fixed in the contract, so read once). */
export function useBountyDelays(read: ReadChain): BountyDelays {
  const address = read.deployment?.bountyManager;
  const { data } = useReadContracts({
    allowFailure: false,
    contracts: [
      { address, abi: bountyManagerAbi, functionName: "minDelayForReviewersRegistration", chainId: read.chainId },
      { address, abi: bountyManagerAbi, functionName: "minDelayForOpenBounty", chainId: read.chainId },
    ],
    query: { enabled: address !== undefined, staleTime: Infinity },
  });

  return data ? { registrationDelay: BigInt(data[0]), openDelay: BigInt(data[1]) } : {};
}
