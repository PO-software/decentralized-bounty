import { isAddressEqual } from "viem";

import { useAdmin } from "./useAdmin";
import type { ReadChain } from "./useReadChain";
import { useReviewers } from "./useReviewers";

export type Privileged = {
  /** The bounty manager's admin or a reviewer in its pool: the contract refuses them a bounty or a submission. */
  role?: "admin" | "reviewer";
  isLoading: boolean;
};

/**
 * Whether the connected wallet holds a role that keeps it from creating bounties and submitting
 * fixes (PrivilegedUserNotAllowed): the bounty manager's owner, or a reviewer in the pool. The
 * shop's owner isn't one, unless it also owns the bounty manager.
 */
export function usePrivileged(read: ReadChain): Privileged {
  const rights = useAdmin(read);
  const pool = useReviewers(read);
  const { account } = read;

  let role: Privileged["role"];
  if (rights.ownsBountyManager) role = "admin";
  else if (account !== undefined && (pool.reviewers ?? []).some((reviewer) => isAddressEqual(reviewer, account)))
    role = "reviewer";

  return { role, isLoading: rights.isLoading || pool.isLoading };
}
