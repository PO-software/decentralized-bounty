import { useState } from "react";
import { type Hash, isAddressEqual, parseEventLogs } from "viem";
import { useConfig, useWriteContract } from "wagmi";
import { getPublicClient } from "wagmi/actions";

import { shopAbi } from "../contracts";
import { describeTxError } from "../lib/errors";
import type { ReadChain } from "./useReadChain";

export type BuyState =
  | { status: "idle" }
  | { status: "wallet" }
  | { status: "mining"; hash: Hash }
  | { status: "success"; hash: Hash; minted: bigint; paid: bigint }
  | { status: "error"; message: string; hash?: Hash };

const IDLE: BuyState = { status: "idle" };

/**
 * Buys tokens: wallet confirmation, then the block, then the minted amount read
 * from the receipt's TokenPurchased event. The state belongs to one account on
 * one network: switching either (even to an unsupported network) clears it.
 */
export function useBuyTokens(read: ReadChain, onConfirmed: () => void) {
  const config = useConfig();
  const { writeContractAsync } = useWriteContract();
  const { account, chainId, deployment } = read;
  const key = `${chainId}:${account ?? ""}:${read.isWrongNetwork ? "wrong-network" : ""}`;

  const [entry, setEntry] = useState<{ key: string; state: BuyState }>({ key, state: IDLE });
  if (entry.key !== key) setEntry({ key, state: IDLE });
  const state = entry.key === key ? entry.state : IDLE;

  async function buy(wei: bigint): Promise<void> {
    if (!deployment || !account) return;
    const set = (next: BuyState) =>
      setEntry((current) => (current.key === key ? { key, state: next } : current));

    set({ status: "wallet" });
    let hash: Hash | undefined;
    try {
      hash = await writeContractAsync({
        address: deployment.shop,
        abi: shopAbi,
        functionName: "buy",
        value: wei,
        chainId,
      });
      set({ status: "mining", hash });

      // viem's own wait returns a reverted receipt (wagmi's action would throw instead),
      // and resolves with the replacement receipt if the wallet cancels or replaces the tx.
      const client = getPublicClient(config, { chainId });
      if (!client) throw new Error(`No client for chain ${chainId}`);
      const receipt = await client.waitForTransactionReceipt({ hash });
      if (receipt.status !== "success") {
        set({ status: "error", message: "The transaction failed on-chain. Nothing was bought.", hash });
        return;
      }
      const minted = parseEventLogs({ abi: shopAbi, logs: receipt.logs, eventName: "TokenPurchased" })
        .filter((log) => isAddressEqual(log.args.buyer, account))
        .reduce((sum, log) => sum + log.args.amount, 0n);
      if (minted === 0n) {
        set({ status: "error", message: "The transaction was replaced or cancelled. Nothing was bought.", hash });
        return;
      }
      set({ status: "success", hash, minted, paid: wei });
      onConfirmed();
    } catch (error) {
      set(hash ? { status: "error", message: describeTxError(error), hash } : { status: "error", message: describeTxError(error) });
    }
  }

  return { state, buy, reset: () => setEntry({ key, state: IDLE }) };
}
