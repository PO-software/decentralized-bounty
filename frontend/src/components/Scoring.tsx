import { useState } from "react";
import type { Hex } from "viem";

import type { ReadChain } from "../hooks/useReadChain";
import { formatToken } from "../lib/format";
import type { Ladder } from "../lib/ladder";
import { mostScoredZero, tierOf } from "../lib/scoring";
import type { Score } from "../lib/submissions";
import styles from "./Scoring.module.css";

/**
 * How far a sent pull request's scoring got, live and for everyone: `scored 2/3 · 4, 3 · tier 3 · leading`.
 * The scores come in the order they were cast; the tier follows the contract's rule.
 */
export function ScoreLine({
  scores,
  seats,
  lead,
  yours,
}: {
  scores: readonly Score[];
  seats: number;
  /** The contract's current leader ("leading"), or its winner once the bounty is closed. */
  lead?: "leading" | "winner";
  /** The connected reviewer's own score of it. */
  yours?: number;
}) {
  const values = scores.map(({ score }) => score);
  const tier = tierOf(values, seats);
  const parts = [`scored ${values.length}/${seats}`];
  if (values.length > 0) parts.push(values.join(", "));
  if (mostScoredZero(values, seats)) parts.push("scored 0 by most seats, stake burned");
  else if (tier > 0) parts.push(`tier ${tier}`);
  else if (values.length > 0) parts.push("no tier yet");
  if (lead) parts.push(lead);
  if (yours !== undefined) parts.push(`you gave ${yours}`);

  return <span className={styles.line}>{parts.join(" · ")}</span>;
}

/**
 * A seated reviewer's score for one sent pull request: pick 0 to 4, then send it with a button
 * that names the score, since the contract keeps the first one for good.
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
  const id = submissionId.toString();
  const choices = [
    "0 · stake burned if most agree",
    ...ladder.map((reward, i) => `${i + 1} · ${formatToken(reward)} LINT${i === ladder.length - 1 ? " · max" : ""}`),
  ];

  return (
    <fieldset className={styles.picker}>
      <legend className={styles.legend}>Your score for #{id}</legend>
      {/* The reviewer guidelines (ARCHITECTURE §4.6). */}
      <p className={styles.guide}>
        Judge commit {commitSha.slice(2, 9)}, the one locked. Score 0 a copy of an earlier submission, or a pull request
        whose description lacks the hunter's wallet.
      </p>
      {copy !== undefined && <p className={styles.copy}>Copy of #{copy.toString()}: reviewers score copies 0.</p>}
      <div className={styles.choices}>
        {choices.map((label, score) => (
          <label key={label} className={styles.choice}>
            <input
              type="radio"
              name={`score-${id}`}
              value={score}
              checked={picked === score}
              onChange={() => setPicked(score)}
            />{" "}
            {label}
          </label>
        ))}
      </div>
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
          {picked === undefined ? `Score #${id}` : `Score #${id}: ${picked} — final`}
        </button>
      )}
    </fieldset>
  );
}
