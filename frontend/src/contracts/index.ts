import type { Address } from "viem";

import { deployments } from "./deployments";

export { bountyManagerAbi, lintTokenAbi, shopAbi } from "./abis";

/** Where the shop and its token live on one chain. */
export type Deployment = {
  shop: Address;
  lintToken: Address;
  /** Block of the shop's deployment: purchase history is read from here. */
  shopDeployBlock: bigint;
};

const byChain: Partial<Record<number, Deployment>> = deployments;

/** The shop deployment on `chainId`, or undefined when the shop isn't deployed there. */
export function getDeployment(chainId: number): Deployment | undefined {
  const deployment = byChain[chainId];
  if (!deployment) return undefined;
  const { shop, lintToken, shopDeployBlock } = deployment;
  return { shop, lintToken, shopDeployBlock };
}
