import { hardhat, sepolia } from "wagmi/chains";

/** Sepolia always; the local Hardhat chain only in development builds. */
export const appChains = import.meta.env.DEV ? ([sepolia, hardhat] as const) : ([sepolia] as const);

/** Chain used for reads when the wallet is missing or on an unsupported chain. */
export const DEFAULT_CHAIN = import.meta.env.DEV ? hardhat : sepolia;

export function isAppChain(chainId: number | undefined): boolean {
  return appChains.some((chain) => chain.id === chainId);
}
