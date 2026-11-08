import { useBalance, useReadContract } from "wagmi";

import { chbTokenAbi, shopAbi } from "../contracts";
import type { ReadChain } from "./useReadChain";

export type ShopReads = {
  /** CHBT per ETH, read from Shop.RATE(). */
  rate?: bigint;
  chbtBalance?: bigint;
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
  const chbt = useReadContract({
    address: deployment?.chbToken,
    abi: chbTokenAbi,
    functionName: "balanceOf",
    args: account ? [account] : undefined,
    chainId,
    query: { enabled: deployment !== undefined && account !== undefined },
  });
  const eth = useBalance({ address: account, chainId, query: { enabled: account !== undefined } });

  return {
    rate: rate.data === undefined ? undefined : BigInt(rate.data),
    chbtBalance: chbt.data,
    ethBalance: eth.data?.value,
    refetchBalances: async () => {
      await Promise.all([chbt.refetch(), eth.refetch()]);
    },
  };
}
