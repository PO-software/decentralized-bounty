import type { Address } from "viem";

import { deployments } from "./deployments";

export { bountyManagerAbi, chbTokenAbi, shopAbi } from "./abis";

/** Where the shop and its token live on one chain. */
export type Deployment = {
  shop: Address;
  chbToken: Address;
  /** Block of the shop's deployment: purchase history is read from here. */
  shopDeployBlock: bigint;
};

const byChain: Partial<Record<number, Deployment>> = deployments;

/** The shop deployment on `chainId`, or undefined when the shop isn't deployed there. */
export function getDeployment(chainId: number): Deployment | undefined {
  const deployment = byChain[chainId];
  if (!deployment) return undefined;
  const { shop, chbToken, shopDeployBlock } = deployment;
  return { shop, chbToken, shopDeployBlock };
}
