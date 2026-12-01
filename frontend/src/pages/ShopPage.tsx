import { useConnectModal } from "@rainbow-me/rainbowkit";
import { useState } from "react";

import { useBuyTokens } from "../hooks/useBuyTokens";
import { useReadChain } from "../hooks/useReadChain";
import { useSalesPaused } from "../hooks/useSalesPaused";
import { useShopReads } from "../hooks/useShopReads";
import { parseAmountInput, previewTokens, type AmountResult } from "../lib/amount";
import { txUrl } from "../lib/explorer";
import { formatToken } from "../lib/format";
import styles from "./ShopPage.module.css";

type Invalid = Extract<AmountResult, { ok: false }>["reason"];

const invalidMessages: Record<Exclude<Invalid, "empty">, string> = {
  invalid: "Enter a number, like 0.5",
  zero: "Enter an amount above 0",
  "too-many-decimals": "ETH has at most 18 decimals",
};

export function ShopPage() {
  const read = useReadChain();
  const { rate, symbol, tokenBalance, ethBalance, refetchBalances } = useShopReads(read);
  // Unknown (loading, or a shop without the pause) counts as open: the contract has the last word.
  const paused = useSalesPaused(read) === true;
  const unit = symbol ?? "…";
  const { openConnectModal } = useConnectModal();
  const [input, setInput] = useState("");
  const { state, buy, reset } = useBuyTokens(read, () => {
    setInput("");
    void refetchBalances();
  });
  const busy = state.status === "wallet" || state.status === "mining";
  const link = "hash" in state && state.hash ? txUrl(read.chainId, state.hash) : undefined;

  const showBalances = read.isConnected && !read.isWrongNetwork;
  const amount = parseAmountInput(input);
  const tooMuch = amount.ok && showBalances && ethBalance !== undefined && amount.units > ethBalance;
  // Never send before the user has seen the tokens they'll get (needs the rate), and only
  // from a supported network.
  const canBuy = amount.ok && !tooMuch && !busy && !paused && rate !== undefined && showBalances;

  let hint = "";
  if (!amount.ok && amount.reason !== "empty") hint = invalidMessages[amount.reason];
  else if (tooMuch) hint = `Not enough ETH (you have ${formatToken(ethBalance)})`;
  else if (amount.ok && rate !== undefined)
    hint = `${formatToken(amount.units)} ETH → ${formatToken(previewTokens(amount.units, rate))} ${unit}`;

  return (
    <section className={`${styles.card} ${styles.columns}`} aria-label="shop">
      <div>
        <p className={styles.label}>your balance</p>
        <p className={styles.balance}>
          {showBalances && tokenBalance !== undefined ? `${formatToken(tokenBalance)} ${unit}` : "—"}
        </p>
        <p className={styles.rate}>
          1 ETH = {rate === undefined ? "…" : formatToken(rate, 0)} {unit}
          {showBalances && ethBalance !== undefined && ` · you have ${formatToken(ethBalance)} ETH`}
        </p>
      </div>

      <div>
        {read.isWrongNetwork && (
          <p role="alert" className={`${styles.notice} ${styles.warn}`}>
            Your wallet is on a network this app doesn't use. The shop runs on {read.defaultChainName}.
          </p>
        )}

        {paused && (
          <p className={`${styles.notice} ${styles.warn}`}>Sales are paused: LINT can't be bought right now.</p>
        )}

        {read.deployment === undefined && !read.isWrongNetwork ? (
          <p className={`${styles.notice} ${styles.warn}`}>The shop isn't deployed on {read.chainName} yet.</p>
        ) : (
          <form
            className={styles.form}
            onSubmit={(event) => {
              event.preventDefault();
              if (canBuy) void buy(amount.units);
            }}
          >
            <label className={styles.field}>
              <span className={styles.visuallyHidden}>ETH amount</span>
              <input
                value={input}
                onChange={(event) => {
                  setInput(event.target.value);
                  if (state.status === "success" || state.status === "error") reset();
                }}
                disabled={busy || paused}
                inputMode="decimal"
                autoComplete="off"
                placeholder="0.0"
                aria-describedby="amount-hint"
              />
              <span className={styles.unit} aria-hidden="true">
                ETH
              </span>
            </label>
            {!read.isConnected ? (
              <button type="button" className={styles.button} onClick={openConnectModal}>
                connect wallet
              </button>
            ) : read.isWrongNetwork ? (
              <button type="button" className={styles.button} onClick={read.switchToDefault}>
                switch to {read.defaultChainName}
              </button>
            ) : (
              <button type="submit" className={styles.button} disabled={!canBuy}>
                buy
              </button>
            )}
          </form>
        )}
        <p id="amount-hint" className={`${styles.hint} ${!amount.ok || tooMuch ? styles.invalid : ""}`}>
          {hint}
        </p>

        <div role="status" className={styles.status}>
          {state.status === "wallet" && <p className={styles.pending}>confirm in your wallet…</p>}
          {state.status === "mining" && (
            <p className={styles.pending}>
              transaction sent, waiting for the block
              {link && (
                <>
                  {" · "}
                  <a href={link} target="_blank" rel="noreferrer">
                    view on Etherscan ↗
                  </a>
                </>
              )}
            </p>
          )}
          {state.status === "success" && (
            <p className={`${styles.notice} ${styles.success}`}>
              ✓ You bought {formatToken(state.minted)} {unit} for {formatToken(state.paid)} ETH.{" "}
              {link ? (
                <a href={link} target="_blank" rel="noreferrer">
                  See the proof on Etherscan ↗
                </a>
              ) : (
                <span className={styles.hash}>tx {state.hash}</span>
              )}
            </p>
          )}
        </div>
        {state.status === "error" && (
          <p role="alert" className={`${styles.notice} ${styles.error}`}>
            {state.message}
          </p>
        )}
      </div>
    </section>
  );
}
