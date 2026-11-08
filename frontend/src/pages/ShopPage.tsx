import { useConnectModal } from "@rainbow-me/rainbowkit";
import { useState } from "react";

import { useReadChain } from "../hooks/useReadChain";
import { useShopReads } from "../hooks/useShopReads";
import { parseEthInput, previewChbt, type AmountResult } from "../lib/amount";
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
  const { rate, chbtBalance, ethBalance } = useShopReads(read);
  const { openConnectModal } = useConnectModal();
  const [input, setInput] = useState("");

  const showBalances = read.isConnected && !read.isWrongNetwork;
  const amount = parseEthInput(input);
  const tooMuch = amount.ok && showBalances && ethBalance !== undefined && amount.wei > ethBalance;

  let hint = "";
  if (!amount.ok && amount.reason !== "empty") hint = invalidMessages[amount.reason];
  else if (tooMuch) hint = `Not enough ETH (you have ${formatToken(ethBalance)})`;
  else if (amount.ok && rate !== undefined)
    hint = `${formatToken(amount.wei)} ETH → ${formatToken(previewChbt(amount.wei, rate))} CHBT`;

  return (
    <section className={styles.card} aria-label="shop">
      <p className={styles.label}>your balance</p>
      <p className={styles.balance}>
        {showBalances && chbtBalance !== undefined ? `${formatToken(chbtBalance)} CHBT` : "—"}
      </p>
      <p className={styles.rate}>
        1 ETH = {rate === undefined ? "…" : formatToken(rate, 0)} CHBT
        {showBalances && ethBalance !== undefined && ` · you have ${formatToken(ethBalance)} ETH`}
      </p>

      {read.isWrongNetwork && (
        <p role="alert" className={`${styles.notice} ${styles.warn}`}>
          Your wallet is on a network this app doesn't use. The shop runs on {read.defaultChainName}.
        </p>
      )}

      {read.deployment === undefined && !read.isWrongNetwork ? (
        <p className={`${styles.notice} ${styles.warn}`}>The shop isn't deployed on {read.chainName} yet.</p>
      ) : (
        <form className={styles.form} onSubmit={(event) => event.preventDefault()}>
          <label className={styles.field}>
            <span className={styles.visuallyHidden}>ETH amount</span>
            <input
              value={input}
              onChange={(event) => setInput(event.target.value)}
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
            <button type="submit" className={styles.button} disabled={!amount.ok || tooMuch}>
              buy
            </button>
          )}
        </form>
      )}
      <p id="amount-hint" className={`${styles.hint} ${!amount.ok || tooMuch ? styles.invalid : ""}`}>
        {hint}
      </p>
    </section>
  );
}
