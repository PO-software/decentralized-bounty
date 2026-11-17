import { Link } from "react-router";

import { useTokenBalance } from "../hooks/useTokenBalance";
import { usePurchases } from "../hooks/usePurchases";
import { useReadChain } from "../hooks/useReadChain";
import { useShopReads } from "../hooks/useShopReads";
import { txUrl } from "../lib/explorer";
import { formatDateTime, formatToken, shortAddress } from "../lib/format";
import styles from "./ProfilePage.module.css";

/**
 * /profile: the connected wallet's balance and purchases. The address is never
 * in the URL, so the page always follows the wallet (switch, reconnect).
 * Only reachable with a connected wallet (RequireWallet).
 */
export function ProfilePage() {
  const read = useReadChain();
  const owner = read.account;
  const { rate, symbol } = useShopReads(read);
  const unit = symbol ?? "…";
  const { purchases, isLoading, isError } = usePurchases(read, owner, rate);
  const balance = useTokenBalance(read, owner);

  if (!owner) return null;

  let body;
  if (read.deployment === undefined) {
    body = <p className={styles.muted}>The shop isn't deployed on {read.chainName} yet.</p>;
  } else if (isError) {
    body = (
      <p role="alert" className={styles.alert}>
        Couldn't load the purchases. Try again later.
      </p>
    );
  } else if (isLoading || purchases === undefined) {
    body = <p className={styles.muted}>loading purchases…</p>;
  } else if (purchases.length === 0) {
    body = (
      <p className={styles.muted}>
        <span>no purchases yet</span> · <Link to="/shop">buy {symbol ?? "tokens"} in the shop</Link>
      </p>
    );
  } else {
    body = (
      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">date</th>
              <th scope="col">paid</th>
              <th scope="col">received</th>
              <th scope="col">proof</th>
            </tr>
          </thead>
          <tbody>
            {purchases.map((purchase) => {
              const url = txUrl(read.chainId, purchase.txHash);
              return (
                <tr key={purchase.txHash}>
                  <td>{formatDateTime(purchase.timestamp)}</td>
                  <td>{formatToken(purchase.eth)} ETH</td>
                  <td className={styles.gain}>
                    +{formatToken(purchase.tokens)} {unit}
                  </td>
                  <td>
                    {url ? (
                      <a href={url} target="_blank" rel="noreferrer">
                        Etherscan ↗
                      </a>
                    ) : (
                      <span className={styles.muted}>{shortAddress(purchase.txHash)}</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <section className={styles.card}>
      <h1 className={styles.title}>Your purchases</h1>
      <p className={styles.who}>{owner}</p>
      <p className={styles.balanceLine}>
        <span className={styles.muted}>balance</span>{" "}
        <span className={styles.balance}>{balance === undefined ? "—" : `${formatToken(balance)} ${unit}`}</span>
      </p>
      {body}
    </section>
  );
}
