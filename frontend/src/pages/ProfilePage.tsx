import { useEffect, useRef } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { type Address, getAddress, isAddress, isAddressEqual } from "viem";

import { useTokenBalance } from "../hooks/useTokenBalance";
import { usePurchases } from "../hooks/usePurchases";
import { useReadChain } from "../hooks/useReadChain";
import { useShopReads } from "../hooks/useShopReads";
import { txUrl } from "../lib/explorer";
import { formatDateTime, formatToken, shortAddress } from "../lib/format";
import styles from "./ProfilePage.module.css";

export function ProfilePage() {
  const { address: param = "" } = useParams();
  const read = useReadChain();
  const { rate, symbol } = useShopReads(read);
  const unit = symbol ?? "…";
  const buyer = isAddress(param, { strict: false }) ? getAddress(param) : undefined;
  const { purchases, isLoading, isError } = usePurchases(read, buyer, rate);
  const balance = useTokenBalance(read, buyer);
  useFollowAccountSwitch(read.account, buyer);

  if (!buyer) {
    return (
      <section className={styles.card}>
        <p role="alert" className={styles.alert}>
          That's not a valid address.
        </p>
      </section>
    );
  }

  const own = read.account !== undefined && isAddressEqual(read.account, buyer);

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
      <h1 className={styles.title}>{own ? "your purchases" : "purchases"}</h1>
      <p className={styles.who}>{buyer}</p>
      <p className={styles.balanceLine}>
        <span className={styles.muted}>balance</span>{" "}
        <span className={styles.balance}>{balance === undefined ? "—" : `${formatToken(balance)} ${unit}`}</span>
      </p>
      {body}
    </section>
  );
}

/**
 * The profile's address lives in the URL. When you are looking at your own
 * profile and switch account in the wallet, go to the new account's profile;
 * someone else's profile stays put.
 */
function useFollowAccountSwitch(account: Address | undefined, shown: Address | undefined) {
  const navigate = useNavigate();
  const previous = useRef(account);

  useEffect(() => {
    const before = previous.current;
    previous.current = account;
    if (!before || !account || !shown || isAddressEqual(before, account)) return;
    if (isAddressEqual(before, shown)) navigate(`/profile/${account}`, { replace: true });
  }, [account, shown, navigate]);
}
