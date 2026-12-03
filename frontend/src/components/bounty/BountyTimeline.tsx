import type { BountyPhase } from "../../lib/bountyPhase";
import { formatDateTime, timeLeft } from "../../lib/format";
import styles from "./BountyTimeline.module.css";

/** Share of the [from, to] span reached at `at`, as a CSS percentage clamped to 0–100. */
function percent(from: bigint, to: bigint, at: bigint): string {
  if (to <= from) return "100%";
  const share = Number(((at - from) * 10_000n) / (to - from)) / 100;
  return `${Math.min(100, Math.max(0, share))}%`;
}

/**
 * The bounty's phases as a bar with a "now" marker, and what the current phase still lasts.
 * While reviewers join (and on the create page's preview): reviewers join (creation →
 * registration end), then open (→ deadline), then review (→ review end). Once registration is
 * over, the joining phase is no longer shown. Filling the last seat opens a bounty on-chain
 * before its registration end, so a full bounty shows its open phase from creation. A bounty
 * whose seats were never all taken can't open any more: it only shows its registration.
 * Closed and cancelled bounties show their dates only; a preview hides the time left.
 */
export function BountyTimeline({
  createdAt,
  registrationEnd,
  deadline,
  reviewEnd,
  now,
  phase,
  showCurrent = true,
  seatsFilled = false,
}: {
  createdAt: bigint;
  registrationEnd: bigint;
  /** Submission deadline. */
  deadline: bigint;
  /** End of the review period. */
  reviewEnd: bigint;
  now: bigint;
  phase: BountyPhase;
  showCurrent?: boolean;
  /** Every reviewer seat is taken. */
  seatsFilled?: boolean;
}) {
  if (phase === "ended" && !seatsFilled) {
    return (
      <div>
        <div className={styles.bar} aria-hidden="true">
          <div className={`${styles.joining} ${styles.whole}`} />
        </div>
        <div className={styles.labels}>
          <span>reviewers could join until {formatDateTime(registrationEnd)}</span>
        </div>
        {showCurrent && (
          <p className={styles.current}>Not every reviewer seat was taken: the bounty never opened and waits to be cancelled.</p>
        )}
      </div>
    );
  }

  const registrationOver = phase === "open" || phase === "review" || phase === "ended";
  const start = registrationOver && !seatsFilled ? registrationEnd : createdAt;

  let current: string | undefined;
  if (phase === "reviewers-join") current = `${timeLeft(registrationEnd - now)} left to join as a reviewer`;
  else if (phase === "open") current = `${timeLeft(deadline - now)} left to submit`;
  else if (phase === "review") current = `submissions closed · ${timeLeft(reviewEnd - now)} left for reviewers to score`;
  else if (phase === "ended") current = `review ended ${formatDateTime(reviewEnd)}, waiting to be closed`;

  return (
    <div>
      <div className={styles.bar} aria-hidden="true">
        {!registrationOver && (
          <div className={styles.joining} style={{ width: percent(createdAt, reviewEnd, registrationEnd) }} />
        )}
        <div className={`${styles.open} ${registrationOver ? styles.first : ""}`} />
        <div className={styles.review} style={{ width: percent(start, reviewEnd, start + reviewEnd - deadline) }} />
        <div className={styles.now} style={{ left: percent(start, reviewEnd, now) }} />
      </div>
      <div className={styles.labels}>
        <span>
          {!registrationOver
            ? `reviewers join until ${formatDateTime(registrationEnd)}`
            : seatsFilled
              ? "open since every seat was filled"
              : `open since ${formatDateTime(registrationEnd)}`}
        </span>
        <span>deadline {formatDateTime(deadline)}</span>
        <span>review until {formatDateTime(reviewEnd)}</span>
      </div>
      {showCurrent && current && <p className={styles.current}>{current}</p>}
    </div>
  );
}
