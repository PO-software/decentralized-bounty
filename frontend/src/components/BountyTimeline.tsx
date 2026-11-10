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
 * Reviewers join (creation → registration end), then open (→ deadline), with a "now"
 * marker and what the current phase still lasts. Closed and cancelled bounties show
 * only their dates; a preview (create page) hides the time left.
 */
export function BountyTimeline({
  createdAt,
  registrationEnd,
  deadline,
  now,
  phase,
  showCurrent = true,
}: {
  createdAt: bigint;
  registrationEnd: bigint;
  deadline: bigint;
  now: bigint;
  phase: BountyPhase;
  showCurrent?: boolean;
}) {
  let current: string | undefined;
  if (phase === "reviewers-join") current = `${timeLeft(registrationEnd - now)} left`;
  else if (phase === "open") current = `${timeLeft(deadline - now)} left`;
  else if (phase === "ended") current = `ended ${formatDateTime(deadline)}, waiting to be closed`;

  return (
    <div>
      <div className={styles.bar} aria-hidden="true">
        <div className={styles.joining} style={{ width: percent(createdAt, deadline, registrationEnd) }} />
        <div className={styles.open} />
        <div className={styles.now} style={{ left: percent(createdAt, deadline, now) }} />
      </div>
      <div className={styles.labels}>
        <span>reviewers join until {formatDateTime(registrationEnd)}</span>
        <span>deadline {formatDateTime(deadline)}</span>
      </div>
      {showCurrent && current && <p className={styles.current}>{current}</p>}
    </div>
  );
}
