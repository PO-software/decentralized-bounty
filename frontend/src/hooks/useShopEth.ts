import { useBalance } from "wagmi";

import type { ReadChain } from "./useReadChain";

export type ShopEth = {
  /** The ETH the shop holds from LINT sales, in wei. Undefined while loading. */
  balance?: bigint;
  refetch: () => void;
};

/** The shop contract's ETH balance, which its owner can withdraw from the admin page. */
export function useShopEth(read: ReadChain): ShopEth {
  const { chainId, deployment } = read;
  const eth = useBalance({ address: deployment?.shop, chainId, query: { enabled: deployment !== undefined } });
  return { balance: eth.data?.value, refetch: () => void eth.refetch() };
}
