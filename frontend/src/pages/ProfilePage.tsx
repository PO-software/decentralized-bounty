import { Link } from "react-router";

import { ClaimButton } from "../components/bounty/ClaimButton";
import { IssueTitle } from "../components/bounty/IssueTitle";
import { Section } from "../components/ui/Section";
import { useBounties } from "../hooks/useBounties";
import { useMyShares } from "../hooks/useMyShares";
import { useHistory } from "../hooks/useHistory";
import { useTokenBalance } from "../hooks/useTokenBalance";
import { useReadChain } from "../hooks/useReadChain";
import { useShopReads } from "../hooks/useShopReads";
import { txUrl } from "../lib/explorer";
import { formatDateTime, formatToken, shortAddress } from "../lib/format";
import type { HistoryRow } from "../lib/history";
import styles from "./ProfilePage.module.css";

/**
 * /profile: the connected wallet's balance, the shares it can claim and its LINT history. The address is never
 * in the URL, so the page always follows the wallet (switch, reconnect).
 * Only reachable with a connected wallet (RequireWallet).
 */
export function ProfilePage() {
  const read = useReadChain();
  const owner = read.account;
  const { rate, symbol } = useShopReads(read);
  const unit = symbol ?? "…";
  const balance = useTokenBalance(read, owner);
  const { bounties, isError: bountiesFailed } = useBounties(read);
  const shares = useMyShares(read, bounties);
  const history = useHistory(read, bounties, rate);

  if (!owner) return null;

  let body;
  if (read.deployment === undefined) {
    body = <p className={styles.muted}>The shop isn't deployed on {read.chainName} yet.</p>;
  } else if (history.isError || bountiesFailed) {
    body = (
      <p role="alert" className={styles.alert}>
        Couldn't load the history. Try again later.
      </p>
    );
  } else if (history.rows === undefined) {
    body = <p className={styles.muted}>loading the history…</p>;
  } else if (history.rows.length === 0) {
    body = (
      <p className={styles.muted}>
        <span>no transactions yet</span> · <Link to="/shop">buy LINT in the shop</Link>
      </p>
    );
  } else {
    body = (
      <div className={styles.tableWrap}>
        <table className={styles.table} aria-label="History">
          <thead>
            <tr>
              <th scope="col">date</th>
              <th scope="col">what</th>
              <th scope="col">LINT</th>
              <th scope="col">proof</th>
            </tr>
          </thead>
          <tbody>
            {history.rows.map((row) => {
              const url = txUrl(read.chainId, row.txHash);
              return (
                <tr key={`${row.txHash}:${row.logIndex}:${row.kind}`}>
                  <td>{formatDateTime(row.timestamp)}</td>
                  <td className={styles.what}>
                    <HistoryWhat row={row} />
                  </td>
                  <td className={row.delta >= 0n ? styles.gain : styles.spent}>
                    {row.delta >= 0n ? "+" : "\u2212"}
                    {formatToken(row.delta >= 0n ? row.delta : -row.delta)} {unit}
                  </td>
                  <td>
                    {url ? (
                      <a href={url} target="_blank" rel="noreferrer">
                        Etherscan ↗
                      </a>
                    ) : (
                      <span className={styles.muted}>{shortAddress(row.txHash)}</span>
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

  let toClaim;
  if (read.deployment === undefined) {
    toClaim = undefined;
  } else if (shares.isError || bountiesFailed) {
    toClaim = (
      <p role="alert" className={styles.alert}>
        Couldn't load what you can claim. Try again later.
      </p>
    );
  } else if (shares.rows === undefined) {
    toClaim = <p className={styles.muted}>loading your shares…</p>;
  } else if (shares.rows.length === 0) {
    toClaim = <p className={styles.muted}>nothing to claim</p>;
  } else {
    toClaim = (
      <div className={styles.tableWrap}>
        <table className={styles.table} aria-label="To claim">
          <thead>
            <tr>
              <th scope="col">bounty</th>
              <th scope="col">role</th>
              <th scope="col">amount</th>
              <th scope="col">
                <span className={styles.hidden}>claim</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {shares.rows.map(({ bounty, share, amount }) => (
              <tr key={bounty.id.toString()}>
                <td className={styles.bounty}>
                  <Link to={`/bounties/${bounty.id}`}>
                    #{bounty.id.toString()} <IssueTitle url={bounty.issueUrl} />
                  </Link>
                </td>
                <td>{share.role}</td>
                <td className={styles.gain}>
                  {formatToken(amount)} {unit}
                </td>
                <td>
                  <ClaimButton read={read} bountyId={bounty.id} share={share} label="Claim" />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <div className={styles.stack}>
      <section className={styles.card}>
        <h1 className={styles.title}>Your profile</h1>
        <p className={styles.who}>{owner}</p>
        <p className={styles.balanceLine}>
          <span className={styles.muted}>balance</span>{" "}
          <span className={styles.balance}>{balance === undefined ? "—" : `${formatToken(balance)} ${unit}`}</span>
        </p>
      </section>
      {toClaim && <Section title="To claim">{toClaim}</Section>}
      <Section title="History">{body}</Section>
    </div>
  );
}

const bountyLink = (id: bigint) => <Link to={`/bounties/${id}`}>bounty #{id.toString()}</Link>;

/** The "what" of a history row, in the spec's words, its bounty number linking to the bounty. */
function HistoryWhat({ row }: { row: HistoryRow }) {
  switch (row.kind) {
    case "bought":
      return <>bought · paid {formatToken(row.eth)} ETH</>;
    case "created":
      return (
        <>
          created {bountyLink(row.bountyId)} · reward + fees locked
          {row.creationFee > 0n && " · creation fee burned"}
        </>
      );
    case "stake":
      return (
        <>
          stake · {bountyLink(row.bountyId)}, submission #{row.submissionId.toString()}
          {row.burned && " · burned"}
        </>
      );
    case "claimed":
      return (
        <>
          claimed · {bountyLink(row.bountyId)}, {row.what}
        </>
      );
  }
}
