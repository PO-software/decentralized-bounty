import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { Hash, TransactionReceipt } from "viem";
import { useConfig } from "wagmi";
import { getPublicClient } from "wagmi/actions";

import { describeTxError } from "../lib/errors";
import type { ReadChain } from "./useReadChain";

export type TxState<T> =
  | { status: "idle" }
  | { status: "wallet" }
  | { status: "mining"; hash: Hash }
  | { status: "success"; hash: Hash; result: T }
  | { status: "error"; message: string; hash?: Hash };

const IDLE = { status: "idle" } as const;

/**
 * One transaction at a time: wallet confirmation, then the block, then success or
 * an error in plain words. The result is built from the successful receipt (throw
 * UnexpectedReceiptError when it lacks the expected effect), kept for the success
 * message and handed to `onConfirmed`; `run` also resolves to it, or to undefined when
 * the transaction didn't succeed (so a next step can wait on it). The state
 * belongs to one account on one network: switching either clears it. Once a transaction is
 * confirmed, every balance (wagmi's readContract queries), the event scan and the history are read again.
 */
export function useTx<T>(read: ReadChain) {
  const config = useConfig();
  const queryClient = useQueryClient();
  const key = `${read.chainId}:${read.account ?? ""}:${read.isWrongNetwork ? "wrong-network" : ""}`;

  const [entry, setEntry] = useState<{ key: string; state: TxState<T> }>({ key, state: IDLE });
  if (entry.key !== key) setEntry({ key, state: IDLE });
  const state: TxState<T> = entry.key === key ? entry.state : IDLE;

  async function run(
    send: () => Promise<Hash>,
    toResult: (receipt: TransactionReceipt) => T,
    onConfirmed?: (result: T) => void,
  ): Promise<T | undefined> {
    const set = (next: TxState<T>) =>
      setEntry((current) => (current.key === key ? { key, state: next } : current));

    set({ status: "wallet" });
    let hash: Hash | undefined;
    try {
      hash = await send();
      set({ status: "mining", hash });

      // viem's own wait returns a reverted receipt (wagmi's action would throw instead).
      const client = getPublicClient(config, { chainId: read.chainId });
      if (!client) throw new Error(`No client for chain ${read.chainId}`);
      const receipt = await client.waitForTransactionReceipt({ hash });
      if (receipt.status !== "success") {
        set({ status: "error", message: "The transaction failed on-chain. Nothing changed.", hash });
        return undefined;
      }
      const result = toResult(receipt);
      set({ status: "success", hash, result });
      // Any confirmed transaction may move LINT or emit events: every balance, the shared event
      // scan (it only reads the blocks added since) and the history are read again.
      for (const queryKey of [["readContract"], ["events"], ["history"]]) void queryClient.invalidateQueries({ queryKey });
      onConfirmed?.(result);
      return result;
    } catch (error) {
      set(hash ? { status: "error", message: describeTxError(error), hash } : { status: "error", message: describeTxError(error) });
      return undefined;
    }
  }

  return { state, run, reset: () => setEntry({ key, state: IDLE }) };
}
