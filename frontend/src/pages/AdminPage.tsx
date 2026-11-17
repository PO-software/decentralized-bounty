import { useState } from "react";
import { getAddress, isAddress, isAddressEqual } from "viem";
import { useBalance } from "wagmi";

import { TxStatus } from "../components/TxStatus";
import { useAdmin } from "../hooks/useAdmin";
import { useAdminActions } from "../hooks/useAdminActions";
import { useReadChain } from "../hooks/useReadChain";
import { useReviewers } from "../hooks/useReviewers";
import type { TxState } from "../hooks/useTx";
import { formatToken, shortAddress } from "../lib/format";
import styles from "./AdminPage.module.css";

const busy = (state: TxState<unknown>) => state.status === "wallet" || state.status === "mining";

/**
 * /admin: the reviewer whitelist (bounty manager owner) and the shop's ETH (shop owner).
 * Reached through RequireWallet; the contracts enforce the rights, the page only hides
 * what the wallet can't do.
 */
export function AdminPage() {
  const read = useReadChain();
  const rights = useAdmin(read);
  const reviewers = useReviewers(read);
  const shopEth = useBalance({
    address: read.deployment?.shop,
    chainId: read.chainId,
    query: { enabled: read.deployment !== undefined },
  });
  const [input, setInput] = useState("");
  const actions = useAdminActions(read, {
    onReviewersChanged: () => {
      setInput("");
      reviewers.refetch();
    },
    onWithdrawn: () => void shopEth.refetch(),
  });

  if (read.deployment === undefined) {
    return (
      <section className={styles.card}>
        <p className={styles.muted}>The contracts aren't deployed on {read.chainName} yet.</p>
      </section>
    );
  }
  if (rights.isLoading) return <p className={styles.muted}>checking admin rights…</p>;
  if (!rights.isAdmin) {
    return (
      <section className={styles.card}>
        <h1 className={styles.title}>Admin</h1>
        <p className={styles.muted}>This page is for the admin wallet only.</p>
      </section>
    );
  }

  const canWrite = !read.isWrongNetwork;

  // Reviewers: the field accepts any case, the contract gets the checksum form.
  const list = reviewers.reviewers ?? [];
  const trimmed = input.trim();
  const candidate = isAddress(trimmed, { strict: false }) ? getAddress(trimmed) : undefined;
  const already = candidate !== undefined && list.some((reviewer) => isAddressEqual(reviewer, candidate));
  const reviewerBusy = busy(actions.reviewerTx);
  const canAdd = candidate !== undefined && !already && !reviewerBusy && canWrite;
  let hint = "";
  if (trimmed !== "" && candidate === undefined) hint = "Enter a wallet address: 0x followed by 40 hex characters.";
  else if (already) hint = "Already a reviewer.";

  const eth = shopEth.data?.value;
  const canWithdraw = eth !== undefined && eth > 0n && !busy(actions.withdrawTx) && canWrite;

  return (
    <div className={styles.stack}>
      <h1 className={styles.title}>Admin</h1>

      {read.isWrongNetwork && (
        <div className={`${styles.notice} ${styles.warn}`}>
          <p role="alert">
            Your wallet is on a network this app doesn't use. The contracts run on {read.defaultChainName}.
          </p>
          <button type="button" className={styles.button} onClick={read.switchToDefault}>
            switch to {read.defaultChainName}
          </button>
        </div>
      )}

      {rights.ownsBountyManager && (
        <section className={styles.card} aria-labelledby="reviewers-title">
          <h2 id="reviewers-title" className={styles.subtitle}>
            Reviewers
          </h2>
          <p className={styles.muted}>Wallets allowed to take a reviewer seat on a bounty.</p>

          {reviewers.isError ? (
            <p role="alert" className={`${styles.notice} ${styles.error}`}>
              Couldn't load the reviewers. Try again later.
            </p>
          ) : reviewers.isLoading || reviewers.reviewers === undefined ? (
            <p className={styles.muted}>loading reviewers…</p>
          ) : list.length === 0 ? (
            <p className={styles.muted}>no reviewers yet</p>
          ) : (
            <ul className={styles.list}>
              {list.map((reviewer) => (
                <li key={reviewer} className={styles.row}>
                  <span className={styles.address}>{reviewer}</span>
                  <button
                    type="button"
                    className={styles.secondary}
                    disabled={reviewerBusy || !canWrite}
                    onClick={() => void actions.removeReviewer(reviewer)}
                  >
                    remove
                  </button>
                </li>
              ))}
            </ul>
          )}

          <form
            className={styles.form}
            onSubmit={(event) => {
              event.preventDefault();
              if (canAdd && candidate) void actions.addReviewer(candidate);
            }}
          >
            <label className={styles.field}>
              <span className={styles.visuallyHidden}>reviewer address</span>
              <input
                value={input}
                onChange={(event) => {
                  setInput(event.target.value);
                  if (actions.reviewerTx.status === "success" || actions.reviewerTx.status === "error") {
                    actions.resetReviewerTx();
                  }
                }}
                disabled={reviewerBusy}
                autoComplete="off"
                spellCheck={false}
                placeholder="0x…"
                aria-describedby="reviewer-hint"
              />
            </label>
            <button type="submit" className={styles.button} disabled={!canAdd}>
              add reviewer
            </button>
          </form>
          <p id="reviewer-hint" className={`${styles.hint} ${hint ? styles.invalid : ""}`}>
            {hint}
          </p>
          <TxStatus
            state={actions.reviewerTx}
            chainId={read.chainId}
            success={({ reviewer, added }) =>
              `${shortAddress(reviewer)} ${added ? "is now a reviewer." : "is no longer a reviewer."}`
            }
          />
        </section>
      )}

      {rights.ownsShop && (
        <section className={styles.card} aria-labelledby="shop-title">
          <h2 id="shop-title" className={styles.subtitle}>
            Shop
          </h2>
          <p className={styles.label}>ETH held by the shop</p>
          <p className={styles.balance}>{eth === undefined ? "—" : `${formatToken(eth)} ETH`}</p>
          <button
            type="button"
            className={styles.button}
            disabled={!canWithdraw}
            onClick={() => {
              if (canWithdraw) void actions.withdraw(eth);
            }}
          >
            withdraw to the admin wallet
          </button>
          {eth === 0n && <p className={styles.hint}>Nothing to withdraw yet.</p>}
          <TxStatus
            state={actions.withdrawTx}
            chainId={read.chainId}
            success={({ amount }) => `Withdrew ${formatToken(amount)} ETH to the admin wallet.`}
          />
        </section>
      )}
    </div>
  );
}
