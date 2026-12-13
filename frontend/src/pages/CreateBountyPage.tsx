import { useState } from "react";
import { Link, useNavigate } from "react-router";

import { BountySchedule } from "../components/bounty/BountySchedule";
import { Info } from "../components/ui/Info";
import { Section } from "../components/ui/Section";
import { Warning } from "../components/ui/Warning";
import { TxStatus } from "../components/ui/TxStatus";
import { useBounties } from "../hooks/useBounties";
import { useBountyRules } from "../hooks/useBountyRules";
import { useChainNow } from "../hooks/useChainNow";
import { useCreateBounty } from "../hooks/useCreateBounty";
import { useIssue } from "../hooks/useIssue";
import { usePrivileged } from "../hooks/usePrivileged";
import { useReadChain } from "../hooks/useReadChain";
import { useTokenBalance } from "../hooks/useTokenBalance";
import { formatToken } from "../lib/format";
import { parseAmountInput } from "../lib/amount";
import { activeBountyFor } from "../lib/bounties";
import { PHASE_LABELS } from "../lib/bountyPhase";
import { lockedAmount, reviewerCounts, validateFee } from "../lib/bountyRules";
import { validateLadder } from "../lib/ladder";
import styles from "./CreateBountyPage.module.css";

const TIER_LABELS = ["tier 1", "tier 2", "tier 3", "tier 4 · max"] as const;

type Hint = { text: string; tone: "ok" | "error" | "warn" | "muted" };

/**
 * `/bounties/new` (wallet-only): a GitHub-checked issue, 4 reward tiers, the reviewers
 * (how many, and the fee each earns) and the schedule (how long submissions and the review
 * last, the admin's minimums by default). Creating it locks the max reward plus the fees in
 * the bounty manager and burns the admin's creation fee: approve, then create. The admin and the
 * reviewer pool's wallets get the reason they can't, instead of the form (the contract refuses
 * them: PrivilegedUserNotAllowed).
 */
export function CreateBountyPage() {
  const read = useReadChain();
  const navigate = useNavigate();
  const {
    registrationDelay,
    openDelay: minSubmission,
    reviewDelay: minReview,
    minReviewers,
    maxReviewers,
    minFee,
    creationFee,
  } = useBountyRules(read);
  const now = useChainNow(read);
  const balance = useTokenBalance(read, read.account);
  const existing = useBounties(read);
  const { approval, state, create, reset } = useCreateBounty(read);
  const privileged = usePrivileged(read);

  const [url, setUrl] = useState("");
  const [tiers, setTiers] = useState<[string, string, string, string]>(["", "", "", ""]);
  // The two lengths createBounty takes, in seconds: the admin's minimums until the owner picks others.
  const [chosenSubmission, setChosenSubmission] = useState<bigint>();
  const [chosenReview, setChosenReview] = useState<bigint>();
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

  // What creating the bounty takes: what it locks plus the creation fee, burned at once; and whether the
  // wallet holds it (unknown balance: let the contract decide).
  const locked =
    ladder.ok && reviewersOk && fee?.ok ? lockedAmount(ladder.tiers[3], reviewers, fee.units) : undefined;
  const total = locked !== undefined && creationFee !== undefined ? locked + creationFee : undefined;
  const shortOfLint = total !== undefined && balance !== undefined && balance < total;

  // Schedule: lengths, so the contract's checks (at least each minimum) don't depend on when the
  // transaction is mined.
  const submissionLength = chosenSubmission ?? minSubmission;
  const reviewLength = chosenReview ?? minReview;
  const scheduleOk =
    registrationDelay !== undefined &&
    minSubmission !== undefined &&
    minReview !== undefined &&
    submissionLength !== undefined &&
    reviewLength !== undefined &&
    submissionLength >= minSubmission &&
    reviewLength >= minReview;

  const pending = (status: string) => status === "wallet" || status === "mining";
  const busy = pending(state.status) || pending(approval.status);
  const canCreate =
    issueOk &&
    !duplicate &&
    !checkingDuplicates &&
    ladder.ok &&
    total !== undefined &&
    !shortOfLint &&
    scheduleOk &&
    !busy &&
    !read.isWrongNetwork;

  if (read.deployment === undefined) {
    return (
      <section className={styles.card}>
        <p className={styles.muted}>The contracts aren't deployed on {read.chainName} yet.</p>
      </section>
    );
  }
  if (privileged.role !== undefined) {
    return (
      <div className={styles.stack}>
        <h1 className={styles.title}>Create a bounty</h1>
        <section className={styles.card}>
          <p className={styles.muted}>
            {privileged.role === "admin"
              ? "The admin wallet can't create bounties."
              : "Wallets in the reviewer pool can't create bounties."}
          </p>
        </section>
      </div>
    );
  }

  return (
    <div className={styles.stack}>
      <h1 className={styles.title}>Create a bounty</h1>
      <form
        className={styles.stack}
        onSubmit={(event) => {
          event.preventDefault();
          if (
            !canCreate ||
            !issue.ref ||
            !ladder.ok ||
            !fee?.ok ||
            creationFee === undefined ||
            submissionLength === undefined ||
            reviewLength === undefined
          ) {
            return;
          }
          void create(
            {
              issueUrl: issue.ref.url,
              tiers: ladder.tiers,
              openDelay: submissionLength,
              reviewDelay: reviewLength,
              reviewers,
              fee: fee.units,
              creationFee,
            },
            (id) => navigate(`/bounties/${id}`),
          );
        }}
      >
        <Section title="Issue">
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
              <Warning id="issue-duplicate">Couldn't check whether this issue already has a bounty.</Warning>
            )
          )}
        </Section>

        <Section title="Rewards">
          <p className={styles.label}>
            in LINT · each tier above the previous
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
        </Section>

        <Section title="Reviewers">
          <div className={styles.reviewers}>
            <div className={styles.tier}>
              <label className={styles.tierName} htmlFor="reviewers">
                reviewers · an odd number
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
        </Section>

        <Section title="Schedule">
          {registrationDelay !== undefined &&
          minSubmission !== undefined &&
          minReview !== undefined &&
          submissionLength !== undefined &&
          reviewLength !== undefined ? (
            <BountySchedule
              now={now}
              registrationLength={registrationDelay}
              minSubmission={minSubmission}
              minReview={minReview}
              submissionLength={submissionLength}
              reviewLength={reviewLength}
              onSubmissionLength={(length) => {
                setChosenSubmission(length);
                edited();
              }}
              onReviewLength={(length) => {
                setChosenReview(length);
                edited();
              }}
              disabled={busy}
            />
          ) : (
            <p className={styles.muted}>loading the bounty rules…</p>
          )}
        </Section>

        {/* Under the form: what creating the bounty takes, next to the button that creates it. */}
        <div className={styles.summary}>
          {total === undefined && (
            <p className={styles.muted}>
              Fill in the issue, the rewards and the reviewer fee to see what the bounty costs.
            </p>
          )}
          {total !== undefined && creationFee !== undefined && ladder.ok && fee?.ok && (
            <div aria-live="polite">
              <p className={styles.lockLabel}>to pay</p>
              <p className={styles.lockAmount}>{formatToken(total)} LINT</p>
              {/* On the last line: the bubble opens below, not over the amount. A fee never refunded is a
                  warning, so it stays in sight. */}
              <p className={styles.lockDetail}>
                {formatToken(ladder.tiers[3])} max reward + {reviewers} × {formatToken(fee.units)} reviewer fee
                {creationFee > 0n && ` + ${formatToken(creationFee)} creation fee (burned, never refunded)`}
                <Info label="About the wallet prompts">
                  Your wallet asks you to approve the {formatToken(total)} LINT first (unless you already did), then to
                  create the bounty. The max reward and the reviewer fees stay in the bounty until it ends, and what
                  isn't paid out comes back to you. The creation fee is burned at once, even if the bounty is
                  cancelled.
                </Info>
              </p>
              {shortOfLint && balance !== undefined && (
                <p className={`${styles.hint} ${styles.error}`}>
                  You have only {formatToken(balance)} LINT. <Link to="/shop">Buy LINT in the shop</Link>
                </p>
              )}
            </div>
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
          <div className={styles.full}>
            <TxStatus
              state={approval}
              chainId={read.chainId}
              success={({ amount }) => `${formatToken(amount)} LINT approved for the bounty.`}
            />
            <TxStatus state={state} chainId={read.chainId} success={({ id }) => `Bounty #${id} created.`} />
          </div>
        </div>
      </form>
    </div>
  );
}
