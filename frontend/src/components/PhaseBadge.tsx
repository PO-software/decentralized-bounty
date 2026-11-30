import { type BountyPhase, PHASE_LABELS } from "../lib/bountyPhase";
import styles from "./PhaseBadge.module.css";

const tone: Record<BountyPhase, string> = {
  "reviewers-join": styles.joining,
  open: styles.open,
  review: styles.review,
  ended: styles.ended,
  closed: styles.closed,
  cancelled: styles.cancelled,
};

export function PhaseBadge({ phase }: { phase: BountyPhase }) {
  return <span className={`${styles.badge} ${tone[phase]}`}>{PHASE_LABELS[phase]}</span>;
}
