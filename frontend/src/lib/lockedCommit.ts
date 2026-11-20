import type { Address, Hex } from "viem";

import { parseCommitSha } from "./pullCheck";

/**
 * Whose locked commit: one per bounty and wallet (the contract allows one submission each). The
 * manager's address is part of it, since a redeployed manager numbers its bounties from 1 again.
 */
export type LockKey = { chainId: number; bountyManager: Address; bountyId: bigint; account: Address };

const storageKey = ({ chainId, bountyManager, bountyId, account }: LockKey) =>
  `locked-commit:${chainId}:${bountyManager.toLowerCase()}:${bountyId}:${account.toLowerCase()}`;

/**
 * Remembers the commit a hunter locked, so step 2 can name it and use it when GitHub can't be
 * reached. A convenience only: the chain holds just its hash, and storage can be blocked.
 */
export function rememberLockedCommit(key: LockKey, sha: Hex): void {
  try {
    localStorage.setItem(storageKey(key), sha);
  } catch {
    // Private window or blocked storage: step 2 asks for the commit again if it needs it.
  }
}

/** The commit this wallet locked on this bounty, if this browser remembers it. */
export function lockedCommit(key: LockKey): Hex | undefined {
  try {
    const stored = localStorage.getItem(storageKey(key));
    return stored === null ? undefined : parseCommitSha(stored);
  } catch {
    return undefined;
  }
}
