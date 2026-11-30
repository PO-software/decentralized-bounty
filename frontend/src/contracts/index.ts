import type { Address } from "viem";

import { bountyManagerAbi, lintTokenAbi } from "./abis";
import { deployments } from "./deployments";

export { bountyManagerAbi, lintTokenAbi, shopAbi } from "./abis";

/**
 * The bounty manager's ABI plus the token's errors, for the calls that pull LINT
 * (createBounty, reviewerJoinBounty): their transferFrom reverts inside the token.
 */
export const bountyManagerCallAbi = [...bountyManagerAbi, ...lintTokenAbi.filter((item) => item.type === "error")];

/** Where the contracts live on one chain. */
export type Deployment = {
  shop: Address;
  lintToken: Address;
  bountyManager: Address;
  /** Block of the shop's deployment: purchase history is read from here. */
  shopDeployBlock: bigint;
  /** Block of the bounty manager's deployment: its events (reviewers, bounties) are read from here. */
  bountyManagerDeployBlock: bigint;
};

const byChain: Partial<Record<number, Deployment>> = deployments;

/** The contracts deployed on `chainId`, or undefined when they aren't deployed there. */
export function getDeployment(chainId: number): Deployment | undefined {
  const deployment = byChain[chainId];
  if (!deployment) return undefined;
  const { shop, lintToken, bountyManager, shopDeployBlock, bountyManagerDeployBlock } = deployment;
  return { shop, lintToken, bountyManager, shopDeployBlock, bountyManagerDeployBlock };
}
