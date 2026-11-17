import { useReadContracts } from "wagmi";

import { bountyManagerAbi } from "../contracts";
import type { ReadChain } from "./useReadChain";

export type BountyRules = {
  /** minDelayForReviewersRegistration, in seconds. */
  registrationDelay?: bigint;
  /** minDelayForOpenBounty, in seconds. */
  openDelay?: bigint;
  /** MIN_REVIEWERS_COUNT (fixed in the contract). */
  minReviewers?: number;
  /** maxReviewersCount. */
  maxReviewers?: number;
  /** minReviewersFees: the lowest fee per reviewer, in LINT base units. */
  minFee?: bigint;
};

/**
 * The rules a new bounty must follow. The admin can change them (only bounties created
 * afterwards follow the new values), so they are re-read like any other contract data.
 */
export function useBountyRules(read: ReadChain): BountyRules {
  const address = read.deployment?.bountyManager;
  const chainId = read.chainId;
  const { data } = useReadContracts({
    allowFailure: false,
    contracts: [
      { address, abi: bountyManagerAbi, functionName: "minDelayForReviewersRegistration", chainId },
      { address, abi: bountyManagerAbi, functionName: "minDelayForOpenBounty", chainId },
      { address, abi: bountyManagerAbi, functionName: "MIN_REVIEWERS_COUNT", chainId },
      { address, abi: bountyManagerAbi, functionName: "maxReviewersCount", chainId },
      { address, abi: bountyManagerAbi, functionName: "minReviewersFees", chainId },
    ],
    query: { enabled: address !== undefined },
  });

  if (!data) return {};
  const [registrationDelay, openDelay, minReviewers, maxReviewers, minFee] = data;
  return {
    registrationDelay: BigInt(registrationDelay),
    openDelay: BigInt(openDelay),
    minReviewers,
    maxReviewers,
    minFee,
  };
}
