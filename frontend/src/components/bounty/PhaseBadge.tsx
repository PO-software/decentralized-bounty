import { type BountyPhase, PHASE_LABELS } from "../../lib/bountyPhase";
import styles from "./PhaseBadge.module.css";

/** A bounty's status, in the colors of its phase (styles/phases.css). */
export function PhaseBadge({ phase }: { phase: BountyPhase }) {
  return (
    <span className={styles.badge} data-phase={phase}>
      {PHASE_LABELS[phase]}
    </span>
  );
}
