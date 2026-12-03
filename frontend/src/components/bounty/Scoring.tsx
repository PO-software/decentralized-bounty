import { useId, useState } from "react";
import type { Hex } from "viem";

import type { ReadChain } from "../../hooks/useReadChain";
import { formatToken } from "../../lib/format";
import type { Ladder } from "../../lib/ladder";
import { mostScoredZero, tierOf } from "../../lib/scoring";
import type { Score } from "../../lib/submissions";
import { Info } from "../ui/Info";
import { Warning } from "../ui/Warning";
import styles from "./Scoring.module.css";

/**
 * How far a sent pull request's scoring got, live and for everyone, in two labelled blocks: the
 * reviewer scores (a box per seat, in the order they came, empty until that seat scores) and the
 * tier they reach by the contract's rule.
 */
export function ScoreBoard({
  scores,
  seats,
  yours,
}: {
  scores: readonly Score[];
  seats: number;
  /** The connected reviewer's own score of it. */
  yours?: number;
}) {
  const values = scores.map(({ score }) => score);
  const tier = tierOf(values, seats);
  const burned = mostScoredZero(values, seats);
  let reached = "none yet";
  if (burned) reached = "stake burned";
  else if (tier > 0) reached = String(tier);

  return (
    <dl className={styles.board}>
      <div className={styles.stat}>
        <dt className={styles.term}>Reviewer scores</dt>
        <dd className={styles.value}>
          <ol className={styles.boxes} aria-label={`scores: ${values.length} of ${seats} seats`}>
            {values.map((value, i) => (
              <li key={i} className={`${styles.box} ${value === 0 ? styles.zero : ""}`}>
                {value}
              </li>
            ))}
            {Array.from({ length: Math.max(seats - values.length, 0) }, (_, i) => (
              <li key={`seat-${i}`} className={`${styles.box} ${styles.empty}`} aria-label="not scored yet" />
            ))}
          </ol>
          <span className={styles.count}>
            {values.length} of {seats} scored{yours !== undefined && ` · you gave ${yours}`}
          </span>
        </dd>
      </div>
      <div className={styles.stat}>
        <dt className={styles.term}>
          Tier
          <Info label="How tiers work">
            A submission reaches tier N when more than half of the reviewer seats score it N or more. The highest tier
            wins; a 0 from more than half of the seats burns the hunter's stake.
          </Info>
        </dt>
        <dd className={`${styles.value} ${burned ? styles.burned : tier > 0 ? styles.tier : styles.none}`}>{reached}</dd>
      </div>
    </dl>
  );
}

/**
 * A seated reviewer's score for one sent pull request: pick 0 to 4 in a select, then send it with
 * a button that names the score ("Score: 3"). The contract keeps the first score for good: the
 * guidelines' bubble says so.
 */
export function ScorePicker({
  submissionId,
  commitSha,
  ladder,
  copy,
  busy,
  read,
  onSend,
}: {
  submissionId: bigint;
  /** The commit the hunter locked, the one to judge. */
  commitSha: Hex;
  ladder: Ladder;
  /** The earliest submission of the same commit, when this one is a later copy. */
  copy?: bigint;
  /** A score is on its way: one transaction at a time. */
  busy: boolean;
  read: ReadChain;
  onSend: (score: number) => void;
}) {
  const [picked, setPicked] = useState<number>();
  const legend = useId();
  const id = submissionId.toString();
  const choices = [
    "0 · stake burned if most agree",
    ...ladder.map((reward, i) => `${i + 1} · ${formatToken(reward)} LINT${i === ladder.length - 1 ? " · max" : ""}`),
  ];

  return (
    <fieldset className={styles.picker} aria-labelledby={legend}>
      <legend className={styles.legend}>
        <span id={legend}>Your score for #{id}</span>
        {/* The reviewer guidelines (ARCHITECTURE §4.6). */}
        <Info label={`How to score #${id}`}>
          Judge commit {commitSha.slice(2, 9)}, the one locked. Score 0 a copy of an earlier submission, or a pull request
          whose description lacks the hunter's wallet. A score is final: it can't be changed.
        </Info>
      </legend>
      {/* A warning, so on screen: copying is what scores 0 most often. */}
      {copy !== undefined && <Warning>Copy of #{copy.toString()}: reviewers score copies 0.</Warning>}
      <div className={styles.row}>
        <select
          className={styles.select}
          aria-labelledby={legend}
          value={picked ?? ""}
          onChange={(event) => setPicked(Number(event.target.value))}
        >
          <option value="" disabled>
            pick a score
          </option>
          {choices.map((label, score) => (
            <option key={label} value={score}>
              {label}
            </option>
          ))}
        </select>
        {read.isWrongNetwork ? (
          <button type="button" className={styles.button} onClick={read.switchToDefault}>
            switch to {read.defaultChainName}
          </button>
        ) : (
          <button
            type="button"
            className={styles.button}
            disabled={picked === undefined || busy}
            onClick={() => picked !== undefined && onSend(picked)}
          >
            {picked === undefined ? "Score" : `Score: ${picked}`}
          </button>
        )}
      </div>
    </fieldset>
  );
}
