import type { Hash } from "viem";
import { sepolia } from "wagmi/chains";

const explorers: Partial<Record<number, string>> = {
  [sepolia.id]: "https://sepolia.etherscan.io",
};

/** Block explorer link for a transaction, or undefined on chains without one (local). */
export function txUrl(chainId: number, hash: Hash): string | undefined {
  const base = explorers[chainId];
  return base ? `${base}/tx/${hash}` : undefined;
}
