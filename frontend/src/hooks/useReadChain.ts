import type { Address } from "viem";
import { useAccount, useSwitchChain } from "wagmi";

import { appChains, DEFAULT_CHAIN, isAppChain } from "../chains";
import { getDeployment, type Deployment } from "../contracts";

export type AppChainId = (typeof appChains)[number]["id"];

export type ReadChain = {
  /** Chain used for reads: the wallet's chain when supported, else the default chain. */
  chainId: AppChainId;
  chainName: string;
  account?: Address;
  isConnected: boolean;
  /** Connected to a chain the app doesn't support. */
  isWrongNetwork: boolean;
  /** Undefined when the shop isn't deployed on `chainId`. */
  deployment?: Deployment;
  defaultChainName: string;
  switchToDefault: () => void;
};

export function useReadChain(): ReadChain {
  const { address, isConnected, chainId: walletChainId } = useAccount();
  const { switchChain } = useSwitchChain();

  const supported = isConnected && isAppChain(walletChainId);
  const chain = (supported && appChains.find((c) => c.id === walletChainId)) || DEFAULT_CHAIN;

  return {
    chainId: chain.id,
    chainName: chain.name,
    account: isConnected ? address : undefined,
    isConnected,
    isWrongNetwork: isConnected && !supported,
    deployment: getDeployment(chain.id),
    defaultChainName: DEFAULT_CHAIN.name,
    switchToDefault: () => switchChain({ chainId: DEFAULT_CHAIN.id }),
  };
}
