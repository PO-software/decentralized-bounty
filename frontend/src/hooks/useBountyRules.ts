import { useReadContracts } from "wagmi";

import { bountyManagerAbi } from "../contracts";
import type { ReadChain } from "./useReadChain";

export type BountyRules = {
  /** minDelayForReviewersRegistration, in seconds. */
  registrationDelay?: bigint;
  /** minDelayForOpenBounty, in seconds: the shortest submission period, counted from the registration end. */
  openDelay?: bigint;
  /** minDelayForBountyReview, in seconds: the shortest review period, counted from the submission deadline. */
  reviewDelay?: bigint;
  /** MIN_REVIEWERS_COUNT (fixed in the contract). */
  minReviewers?: number;
  /** maxReviewersCount. */
  maxReviewers?: number;
  /** minReviewersFees: the lowest fee per reviewer, in LINT base units. */
  minFee?: bigint;
  /** reviewersStake: what each reviewer of a new bounty locks to take a seat, in LINT base units. */
  reviewerStake?: bigint;
  /** huntersStake: what each hunter of a new bounty locks to submit, in LINT base units. */
  hunterStake?: bigint;
  /** Reads them again, e.g. after the admin changed one. */
  refetch: () => void;
};

/**
 * The rules a new bounty must follow. The admin can change them (only bounties created
 * afterwards follow the new values), so they are re-read like any other contract data.
 */
export function useBountyRules(read: ReadChain): BountyRules {
  const address = read.deployment?.bountyManager;
  const chainId = read.chainId;
  const query = useReadContracts({
    allowFailure: false,
    contracts: [
      { address, abi: bountyManagerAbi, functionName: "minDelayForReviewersRegistration", chainId },
      { address, abi: bountyManagerAbi, functionName: "minDelayForOpenBounty", chainId },
      { address, abi: bountyManagerAbi, functionName: "minDelayForBountyReview", chainId },
      { address, abi: bountyManagerAbi, functionName: "MIN_REVIEWERS_COUNT", chainId },
      { address, abi: bountyManagerAbi, functionName: "maxReviewersCount", chainId },
      { address, abi: bountyManagerAbi, functionName: "minReviewersFees", chainId },
      { address, abi: bountyManagerAbi, functionName: "reviewersStake", chainId },
      { address, abi: bountyManagerAbi, functionName: "huntersStake", chainId },
    ],
    query: { enabled: address !== undefined },
  });
  const refetch = () => void query.refetch();

  if (!query.data) return { refetch };
  const [registrationDelay, openDelay, reviewDelay, minReviewers, maxReviewers, minFee, reviewerStake, hunterStake] =
    query.data;
  return {
    registrationDelay: BigInt(registrationDelay),
    openDelay: BigInt(openDelay),
    reviewDelay: BigInt(reviewDelay),
    minReviewers,
    maxReviewers,
    minFee,
    reviewerStake,
    hunterStake,
    refetch,
  };
}
