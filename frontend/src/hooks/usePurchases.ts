import { useQuery } from "@tanstack/react-query";
import type { Address } from "viem";
import { usePublicClient } from "wagmi";

import { fetchPurchases, type Purchase } from "../lib/purchases";
import type { ReadChain } from "./useReadChain";

export type PurchasesResult = { purchases?: Purchase[]; isLoading: boolean; isError: boolean };

/** A buyer's token purchases on the read chain, from the shop's TokenPurchased events. */
export function usePurchases(read: ReadChain, buyer?: Address, rate?: bigint): PurchasesResult {
  const { chainId, deployment } = read;
  const client = usePublicClient({ chainId });

  const query = useQuery({
    queryKey: ["purchases", chainId, buyer],
    queryFn: () =>
      fetchPurchases(client!, {
        shop: deployment!.shop,
        buyer: buyer!,
        fromBlock: deployment!.shopDeployBlock,
        rate: rate!,
      }),
    enabled: client !== undefined && deployment !== undefined && buyer !== undefined && rate !== undefined,
  });

  return { purchases: query.data, isLoading: query.isLoading, isError: query.isError };
}
