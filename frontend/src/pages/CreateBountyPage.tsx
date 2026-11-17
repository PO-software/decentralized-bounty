import { useState } from "react";
import { Link, useNavigate } from "react-router";

import { BountyTimeline } from "../components/BountyTimeline";
import { TxStatus } from "../components/TxStatus";
import { useBounties } from "../hooks/useBounties";
import { useBountyRules } from "../hooks/useBountyRules";
import { useChainNow } from "../hooks/useChainNow";
import { useCreateBounty } from "../hooks/useCreateBounty";
import { useIssue } from "../hooks/useIssue";
import { useReadChain } from "../hooks/useReadChain";
import { useTokenBalance } from "../hooks/useTokenBalance";
import { minDeadline, parseDeadlineInput, toDateTimeLocal } from "../lib/deadline";
import { formatDateTime, formatToken, timeLeft } from "../lib/format";
import { parseAmountInput } from "../lib/amount";
import { activeBountyFor } from "../lib/bounties";
import { PHASE_LABELS } from "../lib/bountyPhase";
import { lockedAmount, reviewerCounts, validateFee } from "../lib/bountyRules";
import { validateLadder } from "../lib/ladder";
import styles from "./CreateBountyPage.module.css";

const WEEK = 7n * 86400n;
const TIER_LABELS = ["tier 1", "tier 2", "tier 3", "tier 4 · max"] as const;

/** "8 weeks", or "2 hours" for a demo deployment with short periods. */
const span = (seconds: bigint) =>
  seconds % WEEK === 0n ? `${seconds / WEEK} week${seconds === WEEK ? "" : "s"}` : timeLeft(seconds);

/** The picker works in whole minutes: round up so its earliest value is never below the minimum. */
const roundUpToMinute = (seconds: bigint) => ((seconds + 59n) / 60n) * 60n;

type Hint = { text: string; tone: "ok" | "error" | "warn" | "muted" };

/**
 * `/bounties/new` (wallet-only): a GitHub-checked issue, 4 reward tiers, the reviewers
 * (how many, and the fee each earns) and a deadline date. Creating it locks the max
 * reward plus the fees in the bounty manager: approve, then create.
 */
export function CreateBountyPage() {
  const read = useReadChain();
  const navigate = useNavigate();
  const { registrationDelay, openDelay, minReviewers, maxReviewers, minFee } = useBountyRules(read);
  const now = useChainNow(read);
  const balance = useTokenBalance(read, read.account);
  const existing = useBounties(read);
  const { approval, state, create, reset } = useCreateBounty(read);

  const [url, setUrl] = useState("");
  const [tiers, setTiers] = useState<[string, string, string, string]>(["", "", "", ""]);
  const [deadlineInput, setDeadlineInput] = useState("");
  const [chosenReviewers, setChosenReviewers] = useState<number>();
  const [feeInput, setFeeInput] = useState("");
  const edited = () => {
    const done = (status: string) => status === "success" || status === "error";
    if (done(state.status) || done(approval.status)) reset();
  };

  // Issue: shape first, then GitHub's answer.
  const typedUrl = url.trim();
  const issue = useIssue(typedUrl === "" ? undefined : typedUrl);
  let issueHint: Hint | undefined;
  if (typedUrl !== "" && !issue.ref) {
    issueHint = { text: "Enter a GitHub issue URL, like https://github.com/owner/repo/issues/12", tone: "error" };
  } else if (issue.ref && issue.isChecking) {
    issueHint = { text: "checking the issue on GitHub…", tone: "muted" };
  } else if (issue.check?.status === "open") {
    issueHint = { text: `✓ ${issue.check.title} · open issue`, tone: "ok" };
  } else if (issue.check?.status === "not-found") {
    issueHint = { text: "No issue at this address.", tone: "error" };
  } else if (issue.check?.status === "closed") {
    issueHint = { text: "This issue is closed.", tone: "error" };
  } else if (issue.check?.status === "unreachable") {
    issueHint = {
      text: "Couldn't check the issue on GitHub (limit of 60 checks per hour). You can still create the bounty.",
      tone: "warn",
    };
  }
  const issueOk = issue.ref !== undefined && (issue.check?.status === "open" || issue.check?.status === "unreachable");

  // One active bounty per issue: checked here only (the contract accepts duplicates). An
  // unreadable bounty list doesn't block creation; a loading one waits.
  const duplicate =
    issue.ref && existing.bounties ? activeBountyFor(issue.ref, existing.bounties, now) : undefined;
  const checkingDuplicates = issue.ref !== undefined && existing.bounties === undefined && !existing.isError;

  const ladder = validateLadder(tiers);

  // Reviewers: an odd count the contract allows (the smallest by default), and a fee each.
  const counts = minReviewers !== undefined && maxReviewers !== undefined ? reviewerCounts(minReviewers, maxReviewers) : [];
  const reviewers = chosenReviewers ?? counts[0];
  const reviewersOk = reviewers !== undefined && counts.includes(reviewers);
  const fee = minFee === undefined ? undefined : validateFee(feeInput, minFee);
  const parsedFee = parseAmountInput(feeInput);

  // What creating the bounty locks, and whether the wallet holds it (unknown balance: let the contract decide).
  const locked =
    ladder.ok && reviewersOk && fee?.ok ? lockedAmount(ladder.tiers[3], reviewers, fee.units) : undefined;
  const shortOfLint = locked !== undefined && balance !== undefined && balance < locked;

  // Deadline: at least both minimum periods (+ margin) from now.
  const minimum =
    registrationDelay !== undefined && openDelay !== undefined ? registrationDelay + openDelay : undefined;
  const earliest =
    registrationDelay !== undefined && openDelay !== undefined
      ? roundUpToMinute(minDeadline(now, registrationDelay, openDelay))
      : undefined;
  const deadline = parseDeadlineInput(deadlineInput);
  const tooEarly = deadline !== undefined && earliest !== undefined && deadline < earliest;
  const deadlineOk = deadline !== undefined && earliest !== undefined && !tooEarly;

  const pending = (status: string) => status === "wallet" || status === "mining";
  const busy = pending(state.status) || pending(approval.status);
  const canCreate =
    issueOk &&
    !duplicate &&
    !checkingDuplicates &&
    ladder.ok &&
    locked !== undefined &&
    !shortOfLint &&
    deadlineOk &&
    !busy &&
    !read.isWrongNetwork;

  if (read.deployment === undefined) {
    return (
      <section className={styles.card}>
        <p className={styles.muted}>The contracts aren't deployed on {read.chainName} yet.</p>
      </section>
    );
  }

  return (
    <section className={styles.card}>
      <h1 className={styles.title}>Create a bounty</h1>
      <form
        className={styles.layout}
        onSubmit={(event) => {
          event.preventDefault();
          if (!canCreate || !issue.ref || !ladder.ok || !fee?.ok || deadline === undefined || minimum === undefined) {
            return;
          }
          // "now" may have moved since the button was enabled: never send a delay the contract refuses.
          const delay = deadline - now;
          if (delay < minimum) return;
          void create({ issueUrl: issue.ref.url, tiers: ladder.tiers, delay, reviewers, fee: fee.units }, (id) =>
            navigate(`/bounties/${id}`),
          );
        }}
      >
        <div className={styles.fields}>
          <label className={styles.label} htmlFor="issue-url">
            GitHub issue URL
          </label>
          <input
            id="issue-url"
            className={styles.field}
            value={url}
            onChange={(event) => {
              setUrl(event.target.value);
              edited();
            }}
            disabled={busy}
            autoComplete="off"
            spellCheck={false}
            placeholder="https://github.com/owner/repo/issues/12"
            aria-describedby="issue-hint issue-duplicate"
          />
          <p id="issue-hint" className={`${styles.hint} ${issueHint ? styles[issueHint.tone] : ""}`}>
            {issueHint?.text}
          </p>
          {duplicate ? (
            <p id="issue-duplicate" className={`${styles.hint} ${styles.error}`}>
              This issue already has an active bounty:{" "}
              <Link to={`/bounties/${duplicate.bounty.id}`}>#{duplicate.bounty.id.toString()}</Link> (
              {PHASE_LABELS[duplicate.phase]}). A new one can be created once it is closed or cancelled.
            </p>
          ) : checkingDuplicates ? (
            <p id="issue-duplicate" className={`${styles.hint} ${styles.muted}`}>
              checking for an existing bounty on this issue…
            </p>
          ) : (
            issue.ref &&
            existing.isError && (
              <p id="issue-duplicate" className={`${styles.hint} ${styles.warn}`}>
                Couldn't check whether this issue already has a bounty.
              </p>
            )
          )}

          <p className={styles.label}>
            rewards (LINT) · each tier above the previous
            {balance !== undefined && (
              <>
                {" · "}
                <span className={styles.balance}>you have {formatToken(balance)} LINT</span>
              </>
            )}
          </p>
          <div className={styles.tiers}>
            {TIER_LABELS.map((name, i) => {
              const error = ladder.ok ? undefined : ladder.errors[i];
              // Echo the amount the contract will get: "1,000" is read as 1 (comma = decimal separator).
              const parsed = parseAmountInput(tiers[i]);
              return (
                <div key={name} className={styles.tier}>
                  <label className={styles.tierName} htmlFor={`tier-${i + 1}`}>
                    {name}
                  </label>
                  <input
                    id={`tier-${i + 1}`}
                    className={styles.field}
                    value={tiers[i]}
                    onChange={(event) => {
                      const next: [string, string, string, string] = [...tiers];
                      next[i] = event.target.value;
                      setTiers(next);
                      edited();
                    }}
                    disabled={busy}
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder="0"
                    aria-invalid={error !== undefined}
                    aria-describedby={`tier-${i + 1}-hint`}
                  />
                  <span id={`tier-${i + 1}-hint`} className={`${styles.hint} ${error ? styles.error : ""}`}>
                    {error ?? (parsed.ok ? `= ${formatToken(parsed.units)} LINT` : "")}
                  </span>
                </div>
              );
            })}
          </div>

          <div className={styles.reviewers}>
            <div className={styles.tier}>
              <label className={styles.tierName} htmlFor="reviewers">
                reviewers · odd, so the median is a real score
              </label>
              <select
                id="reviewers"
                className={styles.field}
                value={reviewers ?? ""}
                onChange={(event) => {
                  setChosenReviewers(Number(event.target.value));
                  edited();
                }}
                disabled={busy || counts.length === 0}
              >
                {counts.map((count) => (
                  <option key={count} value={count}>
                    {count}
                  </option>
                ))}
              </select>
            </div>
            <div className={styles.tier}>
              <label className={styles.tierName} htmlFor="fee">
                fee per reviewer (LINT)
              </label>
              <input
                id="fee"
                className={styles.field}
                value={feeInput}
                onChange={(event) => {
                  setFeeInput(event.target.value);
                  edited();
                }}
                disabled={busy}
                inputMode="decimal"
                autoComplete="off"
                placeholder={minFee === undefined ? "" : formatToken(minFee)}
                aria-invalid={fee?.ok === false && fee.error !== undefined}
                aria-describedby="fee-hint"
              />
              <span id="fee-hint" className={`${styles.hint} ${fee?.ok === false && fee.error ? styles.error : ""}`}>
                {fee?.ok === false && fee.error
                  ? fee.error
                  : parsedFee.ok
                    ? `= ${formatToken(parsedFee.units)} LINT`
                    : minFee !== undefined && `at least ${formatToken(minFee)} LINT, paid whatever the outcome`}
              </span>
            </div>
          </div>

          <label className={styles.label} htmlFor="deadline">
            deadline
          </label>
          <input
            id="deadline"
            type="datetime-local"
            className={`${styles.field} ${styles.date}`}
            value={deadlineInput}
            min={earliest === undefined ? undefined : toDateTimeLocal(earliest)}
            onChange={(event) => {
              setDeadlineInput(event.target.value);
              edited();
            }}
            disabled={busy}
            aria-describedby="deadline-hint"
          />
          <p id="deadline-hint" className={`${styles.hint} ${tooEarly ? styles.error : ""}`}>
            {tooEarly &&
              earliest !== undefined &&
              minimum !== undefined &&
              `The deadline must be after ${formatDateTime(earliest)} (at least ${span(minimum)} from now).`}
          </p>
        </div>

        {/* What the bounty locks and when it runs, next to the button that creates it. */}
        <div className={styles.summary}>
          {locked === undefined && (
            <p className={styles.muted}>
              Fill in the issue, the rewards, the reviewer fee and a deadline to see what the bounty locks.
            </p>
          )}
          {locked !== undefined && ladder.ok && fee?.ok && (
            <div aria-live="polite">
              <p className={styles.lockLabel}>to lock</p>
              <p className={styles.lockAmount}>{formatToken(locked)} LINT</p>
              <p className={styles.lockDetail}>
                {formatToken(ladder.tiers[3])} max reward + {reviewers} × {formatToken(fee.units)} reviewer fee
              </p>
              {shortOfLint && balance !== undefined && (
                <p className={`${styles.hint} ${styles.error}`}>
                  You have only {formatToken(balance)} LINT. <Link to="/shop">Buy LINT in the shop</Link>
                </p>
              )}
            </div>
          )}

          {deadlineOk && deadline !== undefined && registrationDelay !== undefined && (
            <BountyTimeline
              createdAt={now}
              registrationEnd={now + registrationDelay}
              deadline={deadline}
              now={now}
              phase="reviewers-join"
              showCurrent={false}
            />
          )}

          {read.isWrongNetwork ? (
            <button type="button" className={styles.button} onClick={read.switchToDefault}>
              switch to {read.defaultChainName}
            </button>
          ) : (
            <button type="submit" className={styles.button} disabled={!canCreate}>
              create bounty
            </button>
          )}
          {locked !== undefined && (
            <p className={styles.hint}>
              Your wallet asks you to approve the {formatToken(locked)} LINT first (unless you already did), then to create
              the bounty.
            </p>
          )}
          <div>
            <TxStatus
              state={approval}
              chainId={read.chainId}
              success={({ amount }) => `${formatToken(amount)} LINT approved for the bounty.`}
            />
            <TxStatus state={state} chainId={read.chainId} success={({ id }) => `Bounty #${id} created.`} />
          </div>
        </div>
      </form>
    </section>
  );
}
