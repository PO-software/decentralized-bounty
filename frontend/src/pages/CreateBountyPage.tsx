import { useState } from "react";
import { useNavigate } from "react-router";

import { BountyTimeline } from "../components/BountyTimeline";
import { TxStatus } from "../components/TxStatus";
import { useBountyDelays } from "../hooks/useBountyDelays";
import { useChainNow } from "../hooks/useChainNow";
import { useCreateBounty } from "../hooks/useCreateBounty";
import { useIssue } from "../hooks/useIssue";
import { useReadChain } from "../hooks/useReadChain";
import { useTokenBalance } from "../hooks/useTokenBalance";
import { minDeadline, parseDeadlineInput, toDateTimeLocal } from "../lib/deadline";
import { formatDateTime, formatToken, timeLeft } from "../lib/format";
import { parseAmountInput } from "../lib/amount";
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

/** `/bounties/new` (wallet-only): a GitHub-checked issue, 4 reward tiers and a deadline date. */
export function CreateBountyPage() {
  const read = useReadChain();
  const navigate = useNavigate();
  const { registrationDelay, openDelay } = useBountyDelays(read);
  const now = useChainNow(read);
  const balance = useTokenBalance(read, read.account);
  const { state, create, reset } = useCreateBounty(read);

  const [url, setUrl] = useState("");
  const [tiers, setTiers] = useState<[string, string, string, string]>(["", "", "", ""]);
  const [deadlineInput, setDeadlineInput] = useState("");
  const edited = () => {
    if (state.status === "success" || state.status === "error") reset();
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

  const ladder = validateLadder(tiers);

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

  const busy = state.status === "wallet" || state.status === "mining";
  const canCreate = issueOk && ladder.ok && deadlineOk && !busy && !read.isWrongNetwork;

  if (read.deployment === undefined) {
    return (
      <section className={styles.card}>
        <p className={styles.muted}>The contracts aren't deployed on {read.chainName} yet.</p>
      </section>
    );
  }

  return (
    <section className={styles.card}>
      <h1 className={styles.title}>create a bounty</h1>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!canCreate || !issue.ref || !ladder.ok || deadline === undefined || minimum === undefined) return;
          // "now" may have moved since the button was enabled: never send a delay the contract refuses.
          const delay = deadline - now;
          if (delay < minimum) return;
          void create({ issueUrl: issue.ref.url, tiers: ladder.tiers, delay }, (id) => navigate(`/bounties/${id}`));
        }}
      >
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
          aria-describedby="issue-hint"
        />
        <p id="issue-hint" className={`${styles.hint} ${issueHint ? styles[issueHint.tone] : ""}`}>
          {issueHint?.text}
        </p>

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
      </form>

      <TxStatus state={state} chainId={read.chainId} success={({ id }) => `Bounty #${id} created.`} />
    </section>
  );
}
