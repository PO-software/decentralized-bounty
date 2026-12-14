import { Link, useParams } from "react-router";
import { hardhat } from "wagmi/chains";

import { BountyOutcome } from "../components/bounty/BountyOutcome";
import { BountyTimeline } from "../components/bounty/BountyTimeline";
import { IssueTitle } from "../components/bounty/IssueTitle";
import { PhaseBadge } from "../components/bounty/PhaseBadge";
import { ReviewerSeats } from "../components/bounty/ReviewerSeats";
import { Submissions } from "../components/bounty/Submissions";
import { TimeTravel } from "../components/bounty/TimeTravel";
import { Section } from "../components/ui/Section";
import { useBounties } from "../hooks/useBounties";
import { useChainNow } from "../hooks/useChainNow";
import { useReadChain } from "../hooks/useReadChain";
import { bountyPhase } from "../lib/bountyPhase";
import { formatDateTime, formatToken } from "../lib/format";
import { issueLabel, parseIssueUrl } from "../lib/issueUrl";
import styles from "./BountyPage.module.css";

const VALID_ID = /^[1-9]\d*$/;
const TIER_NAMES = ["tier 1", "tier 2", "tier 3", "tier 4 · max"];

/** `/bounties/:id`: everything the contract and GitHub say about one bounty. Public. */
export function BountyPage() {
  const { id = "" } = useParams();
  const read = useReadChain();
  const { bounties, isLoading, isFetching, isError, refetch } = useBounties(read);
  const now = useChainNow(read);

  const notFound = (
    <section className={styles.card}>
      <p>Bounty #{id} doesn't exist.</p>
      <Link to="/bounties">Back to the bounties</Link>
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
  if (isLoading || bounties === undefined) {
    return <p className={styles.muted}>loading the bounty…</p>;
  }

  const bounty = bounties.find((b) => b.id === BigInt(id));
  // Opened right after its creation, the cached list may not have it yet: wait for the refetch.
  if (!bounty) return isFetching ? <p className={styles.muted}>loading the bounty…</p> : notFound;

  const phase = bountyPhase(bounty, now);
  const ref = parseIssueUrl(bounty.issueUrl);

  return (
    <div className={styles.stack}>
      <section className={`${styles.card} ${styles.header}`} data-phase={phase}>
        <p className={styles.back}>
          <Link to="/bounties">← Bounties</Link>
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
      </section>

      {/* Keyed by bounty: moving to another bounty starts with fresh transaction states. */}
      <BountyOutcome key={`outcome-${bounty.id}`} bounty={bounty} phase={phase} read={read} now={now} onChanged={refetch} />

      <Section title="Rewards">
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
      </Section>

      <Section title="Reviewers">
        <div className={styles.tableWrap}>
          {/* Three of the rewards table's four column widths, so they line up under its tiers. */}
          <table className={`${styles.table} ${styles.threeColumns}`}>
            <thead>
              <tr>
                <th scope="col">joined</th>
                <th scope="col">fee per reviewer</th>
                <th scope="col">fees in total</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  {bounty.reviewersJoined} / {bounty.reviewerSeats}
                </td>
                <td className={styles.reward}>{formatToken(bounty.reviewerFee)} LINT</td>
                <td className={styles.reward}>{formatToken(bounty.reviewerFee * BigInt(bounty.reviewerSeats))} LINT</td>
              </tr>
            </tbody>
          </table>
        </div>
        {/* Keyed by bounty: moving to another bounty starts with fresh transaction states. */}
        <ReviewerSeats key={`seats-${bounty.id}`} bounty={bounty} phase={phase} read={read} onJoined={refetch} />
      </Section>

      <Section title="Timeline">
        <BountyTimeline
          createdAt={bounty.createdAt}
          registrationEnd={bounty.registrationEnd}
          deadline={bounty.deadline}
          reviewEnd={bounty.reviewEnd}
          now={now}
          phase={phase}
          seatsFilled={bounty.reviewersJoined >= bounty.reviewerSeats}
        />
      </Section>

      <Section title="Submissions">
        <Submissions key={`submissions-${bounty.id}`} bounty={bounty} phase={phase} read={read} onScored={refetch} />
      </Section>

      {/* Demo only, on the local chain, pinned to the window's bottom-right corner. Written inline so a
          production build, where DEV is false, drops it entirely. */}
      {import.meta.env.DEV && read.chainId === hardhat.id && (
        <TimeTravel deadline={bounty.deadline} reviewEnd={bounty.reviewEnd} phase={phase} />
      )}
    </div>
  );
}
