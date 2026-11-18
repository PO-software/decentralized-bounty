import type { BountyPhase } from "../lib/bountyPhase";
import { formatDateTime, timeLeft } from "../lib/format";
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
 * registration end), then open (→ deadline). Once registration is over (open, ended), only
 * the open phase is shown. Filling the last seat opens a bounty on-chain before its
 * registration end, so a full bounty shows its open phase from creation. Closed and
 * cancelled bounties show their dates only; a preview hides the time left.
 */
export function BountyTimeline({
  createdAt,
  registrationEnd,
  deadline,
  now,
  phase,
  showCurrent = true,
  seatsFilled = false,
}: {
  createdAt: bigint;
  registrationEnd: bigint;
  deadline: bigint;
  now: bigint;
  phase: BountyPhase;
  showCurrent?: boolean;
  /** Every reviewer seat is taken. */
  seatsFilled?: boolean;
}) {
  const registrationOver = phase === "open" || phase === "ended";
  const start = registrationOver && !seatsFilled ? registrationEnd : createdAt;

  let current: string | undefined;
  if (phase === "reviewers-join") current = `${timeLeft(registrationEnd - now)} left to join as a reviewer`;
  else if (phase === "open") current = `${timeLeft(deadline - now)} left to submit`;
  else if (phase === "ended") current = `ended ${formatDateTime(deadline)}, waiting to be closed`;

  return (
    <div>
      <div className={styles.bar} aria-hidden="true">
        {!registrationOver && (
          <div className={styles.joining} style={{ width: percent(createdAt, deadline, registrationEnd) }} />
        )}
        <div className={`${styles.open} ${registrationOver ? styles.only : ""}`} />
        <div className={styles.now} style={{ left: percent(start, deadline, now) }} />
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
      </div>
      {showCurrent && current && <p className={styles.current}>{current}</p>}
    </div>
  );
}
