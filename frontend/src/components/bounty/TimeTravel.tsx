import { useTimeTravel } from "../../hooks/useTimeTravel";
import type { BountyPhase } from "../../lib/bountyPhase";
import { formatDateTime } from "../../lib/format";
import styles from "./TimeTravel.module.css";

/** How far past a date the clock lands: the app and the contract both need `now` strictly after it. */
export const PAST_BY = 60n;

/**
 * Demo only, on the local chain: small, faint buttons in the bottom-right corner of the window that
 * move the chain's clock 1 minute past the bounty's next dates. While open: past the deadline
 * (submissions end, then reviewers score) or straight past the review end (once the scores are in,
 * since reviewers can't score after it). In review: past the review end. Nothing for the other
 * phases: before the seats fill, skipping would only let the bounty be cancelled.
 */
export function TimeTravel({ deadline, reviewEnd, phase }: { deadline: bigint; reviewEnd: bigint; phase: BountyPhase }) {
  const { state, jumpTo } = useTimeTravel();

  const jumps: { label: string; to: bigint }[] = [];
  if (phase === "open") jumps.push({ label: "past the deadline", to: deadline });
  if (phase === "open" || phase === "review") jumps.push({ label: "past the review end", to: reviewEnd });
  if (jumps.length === 0) return null;

  return (
    <div
      className={state.status === "error" ? `${styles.box} ${styles.alert}` : styles.box}
      role="group"
      aria-label="demo clock"
    >
      <div className={styles.row}>
        <p className={styles.tag} title="Local chain only: moves the chain's clock">
          demo clock
        </p>
        {jumps.map(({ label, to }) => (
          <button
            key={label}
            type="button"
            className={styles.button}
            disabled={state.status === "pending"}
            title={`to ${formatDateTime(to + PAST_BY)}`}
            onClick={() => void jumpTo(to + PAST_BY)}
          >
            <span aria-hidden="true">⏩ </span>
            {label}
          </button>
        ))}
      </div>
      {state.status === "error" && (
        <p role="alert" className={styles.error}>
          {state.message}
        </p>
      )}
    </div>
  );
}
