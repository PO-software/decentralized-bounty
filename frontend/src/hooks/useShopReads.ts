import { useBalance, useReadContract } from "wagmi";

import { lintTokenAbi, shopAbi } from "../contracts";
import type { ReadChain } from "./useReadChain";

export type ShopReads = {
  /** Tokens per ETH, read from Shop.RATE(). */
  rate?: bigint;
  /** The token's symbol, read from the token contract (e.g. "LINT"). */
  symbol?: string;
  tokenBalance?: bigint;
  ethBalance?: bigint;
  refetchBalances: () => Promise<void>;
};

export function useShopReads(read: ReadChain): ShopReads {
  const { chainId, account, deployment } = read;

  const rate = useReadContract({
    address: deployment?.shop,
    abi: shopAbi,
    functionName: "RATE",
    chainId,
    query: { enabled: deployment !== undefined, staleTime: Infinity },
  });
  const symbol = useReadContract({
    address: deployment?.lintToken,
    abi: lintTokenAbi,
    functionName: "symbol",
    chainId,
    query: { enabled: deployment !== undefined, staleTime: Infinity },
  });
  const tokens = useReadContract({
    address: deployment?.lintToken,
    abi: lintTokenAbi,
    functionName: "balanceOf",
    args: account ? [account] : undefined,
    chainId,
    query: { enabled: deployment !== undefined && account !== undefined },
  });
  const eth = useBalance({ address: account, chainId, query: { enabled: account !== undefined } });

  return {
    rate: rate.data === undefined ? undefined : BigInt(rate.data),
    symbol: symbol.data,
    tokenBalance: tokens.data,
    ethBalance: eth.data?.value,
    refetchBalances: async () => {
      await Promise.all([tokens.refetch(), eth.refetch()]);
    },
  };
}
