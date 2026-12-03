import { Link, useSearchParams } from "react-router";

import { IssueTitle } from "../components/bounty/IssueTitle";
import { PhaseBadge } from "../components/bounty/PhaseBadge";
import { useBounties } from "../hooks/useBounties";
import { useChainNow } from "../hooks/useChainNow";
import { usePrivileged } from "../hooks/usePrivileged";
import { useReadChain } from "../hooks/useReadChain";
import type { BountyView } from "../lib/bounties";
import { type BountyPhase, bountyPhase, isBountyPhase, PHASE_LABELS, PHASES } from "../lib/bountyPhase";
import { formatDay, formatToken, timeLeft } from "../lib/format";
import { issueLabel, parseIssueUrl } from "../lib/issueUrl";
import styles from "./BountyListPage.module.css";

type Row = { bounty: BountyView; phase: BountyPhase };

/** What the current phase still lasts, or when it stopped. */
function timing({ bounty, phase }: Row, now: bigint): string | undefined {
  if (phase === "reviewers-join") return `reviewers join until ${formatDay(bounty.registrationEnd)}`;
  if (phase === "open") return `${timeLeft(bounty.deadline - now)} left`;
  if (phase === "review") return `in review until ${formatDay(bounty.reviewEnd)}`;
  if (phase === "ended" && bounty.reviewersJoined < bounty.reviewerSeats) {
    return `not enough reviewers by ${formatDay(bounty.registrationEnd)}`;
  }
  // Every seat taken but nothing locked: the bounty ended at its deadline, and closing cancels it.
  if (phase === "ended" && bounty.submissionCount === 0n) return `no submission by ${formatDay(bounty.deadline)}`;
  if (phase === "ended") return `ended ${formatDay(bounty.reviewEnd)}`;
  return undefined;
}

/** `/bounties`: every bounty, newest first, with a state filter kept in the URL (`?state=open`). Public. */
export function BountyListPage() {
  const read = useReadChain();
  const { bounties, isLoading, isError } = useBounties(read);
  const now = useChainNow(read);
  // The contract refuses the admin and the pool's reviewers a bounty: no link for them.
  const canCreate = usePrivileged(read).role === undefined;
  const [params, setParams] = useSearchParams();
  const requested = params.get("state");
  const filter: BountyPhase | "all" = isBountyPhase(requested) ? requested : "all";
  const choose = (value: BountyPhase | "all") => setParams(value === "all" ? {} : { state: value });

  const rows: Row[] | undefined = bounties?.map((bounty) => ({ bounty, phase: bountyPhase(bounty, now) }));
  const shown = rows?.filter((row) => filter === "all" || row.phase === filter);

  let body;
  if (read.deployment === undefined) {
    body = <p className={styles.muted}>The contracts aren't deployed on {read.chainName} yet.</p>;
  } else if (isError) {
    body = (
      <p role="alert" className={styles.alert}>
        Couldn't load the bounties. Try again later.
      </p>
    );
  } else if (isLoading || rows === undefined || shown === undefined) {
    body = <p className={styles.muted}>loading bounties…</p>;
  } else if (rows.length === 0) {
    body = (
      <p className={styles.muted}>
        <span>no bounties yet</span>
        {canCreate && (
          <>
            {" · "}
            <Link to="/bounties/new">create the first one</Link>
          </>
        )}
      </p>
    );
  } else {
    body = (
      <>
        <fieldset className={styles.filter}>
          <legend className={styles.visuallyHidden}>state</legend>
          {(["all", ...PHASES] as const).map((value) => {
            const count = value === "all" ? rows.length : rows.filter((row) => row.phase === value).length;
            return (
              <label key={value} className={`${styles.chip} ${filter === value ? styles.chosen : ""}`}>
                <input
                  type="radio"
                  name="state"
                  value={value}
                  checked={filter === value}
                  onChange={() => choose(value)}
                  className={styles.visuallyHidden}
                />
                {value === "all" ? "all" : PHASE_LABELS[value]} ({count})
              </label>
            );
          })}
        </fieldset>

        {shown.length === 0 ? (
          <p className={styles.muted}>
            <span>no {filter === "all" ? "" : PHASE_LABELS[filter]} bounties</span> ·{" "}
            <button type="button" className={styles.linkButton} onClick={() => choose("all")}>
              show all
            </button>
          </p>
        ) : (
          <ul className={styles.list}>
            {shown.map((row) => {
              const { bounty } = row;
              const ref = parseIssueUrl(bounty.issueUrl);
              const when = timing(row, now);
              return (
                <li key={bounty.id.toString()}>
                  <Link to={`/bounties/${bounty.id}`} className={styles.row} data-phase={row.phase}>
                    <span className={styles.id}>#{bounty.id.toString()}</span>
                    <span className={styles.main}>
                      <span className={styles.title}>
                        <IssueTitle url={bounty.issueUrl} />
                      </span>
                      <span className={styles.facts}>
                        {ref ? issueLabel(ref) : bounty.issueUrl}
                        {` · ${bounty.reviewersJoined}/${bounty.reviewerSeats} reviewers · fee `}
                        <span className={styles.reward}>{formatToken(bounty.reviewerFee)} LINT</span>
                        {" each"}
                        {when && ` · ${when}`}
                      </span>
                    </span>
                    {/* The status on top of the right column, where the eye lands first after the title. */}
                    <span className={styles.prize}>
                      <span className={styles.status}>
                        <PhaseBadge phase={row.phase} />
                      </span>
                      <span className={styles.prizeLabel}>up to </span>
                      <span className={styles.prizeAmount}>{formatToken(bounty.rewardLadder[3])} LINT</span>
                    </span>
                    <span className={styles.chevron} aria-hidden="true">
                      →
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </>
    );
  }

  return (
    <section className={styles.card}>
      <div className={styles.header}>
        <h1 className={styles.heading}>
          Bounties{rows && " "}
          {rows && <span className={styles.muted}>· {rows.length}</span>}
        </h1>
        {canCreate && (
          <Link to="/bounties/new" className={styles.create}>
            create a bounty
          </Link>
        )}
      </div>
      {body}
    </section>
  );
}
