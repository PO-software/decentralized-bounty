import { Link, useParams } from "react-router";

import { BountyTimeline } from "../components/BountyTimeline";
import { IssueTitle } from "../components/IssueTitle";
import { PhaseBadge } from "../components/PhaseBadge";
import { useBounties } from "../hooks/useBounties";
import { useBountyDelays } from "../hooks/useBountyDelays";
import { useChainNow } from "../hooks/useChainNow";
import { useReadChain } from "../hooks/useReadChain";
import { bountyPhase, registrationEnd } from "../lib/bountyPhase";
import { formatDateTime, formatToken } from "../lib/format";
import { issueLabel, parseIssueUrl } from "../lib/issueUrl";
import styles from "./BountyPage.module.css";

const VALID_ID = /^[1-9]\d*$/;
const TIER_NAMES = ["tier 1", "tier 2", "tier 3", "tier 4 · max"];

/** `/bounties/:id`: everything the contract and GitHub say about one bounty. Public. */
export function BountyPage() {
  const { id = "" } = useParams();
  const read = useReadChain();
  const { bounties, isLoading, isFetching, isError } = useBounties(read);
  const { registrationDelay } = useBountyDelays(read);
  const now = useChainNow(read);

  const notFound = (
    <section className={styles.card}>
      <p>Bounty #{id} doesn't exist.</p>
      <Link to="/">back to the bounties</Link>
    </section>
  );

  if (read.deployment === undefined) {
    return (
      <section className={styles.card}>
        <p className={styles.muted}>The contracts aren't deployed on {read.chainName} yet.</p>
      </section>
    );
  }
  if (!VALID_ID.test(id)) return notFound;
  if (isError) {
    return (
      <section className={styles.card}>
        <p role="alert" className={styles.alert}>
          Couldn't load the bounty. Try again later.
        </p>
      </section>
    );
  }
  if (isLoading || bounties === undefined || registrationDelay === undefined) {
    return <p className={styles.muted}>loading the bounty…</p>;
  }

  const bounty = bounties.find((b) => b.id === BigInt(id));
  // Opened right after its creation, the cached list may not have it yet: wait for the refetch.
  if (!bounty) return isFetching ? <p className={styles.muted}>loading the bounty…</p> : notFound;

  const phase = bountyPhase(bounty, registrationDelay, now);
  const ref = parseIssueUrl(bounty.issueUrl);

  return (
    <section className={styles.card}>
      <p className={styles.back}>
        <Link to="/">← bounties</Link>
      </p>
      <h1 className={styles.title}>
        <span className={styles.muted}>#{bounty.id.toString()}</span> <IssueTitle url={bounty.issueUrl} />{" "}
        <PhaseBadge phase={phase} />
      </h1>
      <p className={styles.meta}>
        {/* Anyone can store any string through the contract: link only to a real GitHub issue. */}
        {ref ? (
          <a href={ref.url} target="_blank" rel="noreferrer">
            {issueLabel(ref)} ↗
          </a>
        ) : (
          <span className={styles.address}>{bounty.issueUrl}</span>
        )}
        {" · by "}
        <span className={styles.address}>{bounty.owner}</span>
        {" · "}
        <span>created {formatDateTime(bounty.createdAt)}</span>
      </p>

      <h2 className={styles.section}>rewards</h2>
      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <thead>
            <tr>
              {TIER_NAMES.map((name) => (
                <th key={name} scope="col">
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              {bounty.rewardLadder.map((reward, i) => (
                <td key={TIER_NAMES[i]} className={styles.reward}>
                  {formatToken(reward)} LINT
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>

      <h2 className={styles.section}>timeline</h2>
      <BountyTimeline
        createdAt={bounty.createdAt}
        registrationEnd={registrationEnd(bounty.createdAt, registrationDelay)}
        deadline={bounty.deadline}
        now={now}
        phase={phase}
      />
    </section>
  );
}
