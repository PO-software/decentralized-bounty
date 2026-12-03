import type { TxState } from "../../hooks/useTx";
import { txUrl } from "../../lib/explorer";
import styles from "./TxStatus.module.css";

/**
 * A transaction's progress under the button that sent it. The status region is
 * always rendered so screen readers announce each update; errors are alerts.
 */
export function TxStatus<T>({
  state,
  chainId,
  success,
}: {
  state: TxState<T>;
  chainId: number;
  /** The success sentence, from what the transaction did. */
  success: (result: T) => string;
}) {
  const link = "hash" in state && state.hash ? txUrl(chainId, state.hash) : undefined;

  return (
    <>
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
            ✓ {success(state.result)}{" "}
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
    </>
  );
}
