import { useState } from "react";
import { Link } from "react-router";
import { type Address, type Hex, isAddressEqual } from "viem";

import { useBountyReviewers } from "../hooks/useBountyReviewers";
import { usePull } from "../hooks/usePull";
import type { ReadChain } from "../hooks/useReadChain";
import { useSubmissions } from "../hooks/useSubmissions";
import { useSubmitFix } from "../hooks/useSubmitFix";
import { useTokenBalance } from "../hooks/useTokenBalance";
import type { BountyView } from "../lib/bounties";
import type { BountyPhase } from "../lib/bountyPhase";
import { formatToken } from "../lib/format";
import type { PullCheck } from "../lib/github";
import { type IssueRef, parseIssueUrl } from "../lib/issueUrl";
import { checkPull, parseCommitSha } from "../lib/pullCheck";
import { parsePullUrl, pullLabel, type PullRef, sameRepo } from "../lib/pullUrl";
import type { SubmissionView } from "../lib/submissions";
import styles from "./Submissions.module.css";
import { TxStatus } from "./TxStatus";

// BountyState.Open: every reviewer seat is taken, so hunters can submit.
const OPEN = 1;

/**
 * A bounty's submissions (from its events, each checked against GitHub) and the submit form
 * for a hunter: while the bounty is open on-chain and before its deadline, for a wallet that
 * isn't its owner, one of its reviewers, or a hunter who already submitted.
 */
export function Submissions({ bounty, phase, read }: { bounty: BountyView; phase: BountyPhase; read: ReadChain }) {
  const { account } = read;
  const issue = parseIssueUrl(bounty.issueUrl);
  const { submissions, isError, refetch } = useSubmissions(read, bounty.id);
  const seated = useBountyReviewers(read, bounty.id);
  const fix = useSubmitFix(read);

  const is = (address: Address) => account !== undefined && isAddressEqual(address, account);
  const isOwner = is(bounty.owner);
  const isReviewer = (seated.reviewers ?? []).some(is);
  const hasSubmitted = (submissions ?? []).some((submission) => is(submission.hunter));
  const canOffer =
    bounty.state === OPEN &&
    phase === "open" &&
    issue !== undefined &&
    account !== undefined &&
    !isOwner &&
    seated.reviewers !== undefined &&
    !isReviewer &&
    submissions !== undefined &&
    !hasSubmitted;

  return (
    <>
      {bounty.state < OPEN ? (
        <p className={styles.muted}>Hunters can submit once every reviewer seat is taken.</p>
      ) : isError ? (
        <p role="alert" className={styles.error}>
          Couldn't load the submissions. Try again later.
        </p>
      ) : submissions === undefined ? (
        <p className={styles.muted}>loading the submissions…</p>
      ) : submissions.length === 0 ? (
        <p className={styles.muted}>No submission yet.</p>
      ) : (
        <ul className={styles.list} aria-label="submissions">
          {submissions.map((submission) => (
            <SubmissionRow key={submission.hunter} submission={submission} issue={issue} isYou={is(submission.hunter)} />
          ))}
        </ul>
      )}

      {canOffer && (
        <SubmitForm
          bounty={bounty}
          read={read}
          issue={issue}
          submitted={(submissions ?? []).map((submission) => submission.commitSha)}
          fix={fix}
          onSubmitted={refetch}
        />
      )}

      {/* Kept once submitted, so the proof stays on screen. */}
      {account !== undefined && !isOwner && !isReviewer && (
        <div>
          <TxStatus
            state={fix.approval}
            chainId={read.chainId}
            success={({ amount }) => `${formatToken(amount)} LINT approved for your stake.`}
          />
          <TxStatus state={fix.state} chainId={read.chainId} success={({ bountyId }) => `Fix submitted to bounty #${bountyId}.`} />
        </div>
      )}
    </>
  );
}

/** The pull request a stored URL points to, only when it is one on the bounty's repository (anything else stays text). */
function pullOnRepo(url: string, issue?: IssueRef): PullRef | undefined {
  const ref = parsePullUrl(url);
  return ref !== undefined && issue !== undefined && sameRepo(ref, issue) ? ref : undefined;
}

type Verdict = { label: "verified" | "unverified" | "not checked" | "checking…"; reason?: string };

/** What the list says about a submission once its pull request is checked like the submit form does. */
function verdictOf(submission: SubmissionView, ref: PullRef | undefined, check: PullCheck | undefined, issue?: IssueRef): Verdict {
  if (ref === undefined || issue === undefined) {
    const repo = issue ? `${issue.owner}/${issue.repo}` : "the bounty's repository";
    return { label: "unverified", reason: `not a pull request on ${repo}` };
  }
  if (check === undefined) return { label: "checking…" };
  if (check.status === "unreachable") return { label: "not checked", reason: "GitHub unreachable" };
  if (check.status === "not-found") return { label: "unverified", reason: "pull request not found" };
  const checks = checkPull(ref, check, { issue, wallet: submission.hunter });
  if (!checks.issue) return { label: "unverified", reason: `doesn't reference #${issue.number}` };
  if (!checks.wallet) return { label: "unverified", reason: "hunter's wallet not in the description" };
  return { label: "verified" };
}

function SubmissionRow({ submission, issue, isYou }: { submission: SubmissionView; issue?: IssueRef; isYou: boolean }) {
  const ref = pullOnRepo(submission.prUrl, issue);
  const pull = usePull(ref?.url);
  const verdict = verdictOf(submission, ref, pull.check, issue);
  const sha = submission.commitSha.slice(2);

  return (
    <li className={styles.row}>
      <span className={styles.address}>
        {submission.hunter}
        {isYou && <span className={styles.you}> (you)</span>}
      </span>
      <span className={styles.facts}>
        {/* Anyone can store any string through the contract: link only to a pull request on the bounty's repository. */}
        {ref ? (
          <a href={ref.url} target="_blank" rel="noreferrer">
            {pullLabel(ref)} ↗
          </a>
        ) : (
          <span className={styles.address}>{submission.prUrl}</span>
        )}
        {" · commit "}
        {issue ? (
          <a href={`https://github.com/${issue.owner}/${issue.repo}/commit/${sha}`} target="_blank" rel="noreferrer">
            {sha.slice(0, 7)}
          </a>
        ) : (
          sha.slice(0, 7)
        )}
        {" · "}
        <span className={verdict.label === "verified" ? styles.verified : styles.unverified}>{verdict.label}</span>
        {verdict.reason && ` · ${verdict.reason}`}
      </span>
    </li>
  );
}

function SubmitForm({
  bounty,
  read,
  issue,
  submitted,
  fix,
  onSubmitted,
}: {
  bounty: BountyView;
  read: ReadChain;
  issue: IssueRef;
  /** Commits already submitted to this bounty: the contract refuses them. */
  submitted: Hex[];
  fix: ReturnType<typeof useSubmitFix>;
  onSubmitted: () => void;
}) {
  const account = read.account!;
  const [input, setInput] = useState("");
  const [manualSha, setManualSha] = useState("");
  const balance = useTokenBalance(read, account);

  const typed = input.trim();
  const ref = typed === "" ? undefined : parsePullUrl(typed);
  const onRepo = ref !== undefined && sameRepo(ref, issue);
  // Only a pull request on the bounty's repository is worth one of the 60 GitHub checks per hour.
  const pull = usePull(onRepo ? ref.url : undefined);
  const check = pull.check;
  const repoName = `${issue.owner}/${issue.repo}`;

  let sha: Hex | undefined;
  let checks: { issue: boolean; wallet: boolean } | undefined;
  if (onRepo && check?.status === "found") {
    checks = checkPull(ref, check, { issue, wallet: account });
    if (checks.issue && checks.wallet) sha = parseCommitSha(check.headSha);
  } else if (onRepo && check?.status === "unreachable") {
    sha = parseCommitSha(manualSha);
  }
  const duplicate = sha !== undefined && submitted.includes(sha);

  const stake = bounty.hunterStake;
  const shortOfLint = balance !== undefined && balance < stake;
  const busy = [fix.approval.status, fix.state.status].some((status) => status === "wallet" || status === "mining");
  const canSubmit = ref !== undefined && sha !== undefined && !duplicate && !shortOfLint && !busy && !read.isWrongNetwork;
  const edited = () => {
    if ([fix.approval.status, fix.state.status].some((status) => status === "success" || status === "error")) fix.reset();
  };

  return (
    <form
      className={styles.form}
      onSubmit={(event) => {
        event.preventDefault();
        if (canSubmit) void fix.submit(bounty, { prUrl: ref.url, commitSha: sha! }, onSubmitted);
      }}
    >
      <p className={styles.formTitle}>Submit your fix</p>
      <p className={styles.hint}>
        Open a pull request on {repoName} that references #{issue.number}, with your wallet address ({account}) in its
        description. Open it as a draft, submit it here, then mark it ready for review: until it's on-chain, someone could
        copy it.
      </p>

      <label className={styles.label} htmlFor="pull-url">
        pull request URL
      </label>
      <input
        id="pull-url"
        className={styles.field}
        value={input}
        onChange={(event) => {
          setInput(event.target.value);
          edited();
        }}
        disabled={busy}
        autoComplete="off"
        spellCheck={false}
        placeholder={`https://github.com/${repoName}/pull/…`}
      />

      <div className={styles.checks} aria-live="polite">
        {typed !== "" && ref === undefined && (
          <p className={styles.bad}>Enter a GitHub pull request address, like https://github.com/{repoName}/pull/12.</p>
        )}
        {ref !== undefined && !onRepo && (
          <p className={styles.bad}>
            ✗ This pull request is on {ref.owner}/{ref.repo}, not on {repoName}.
          </p>
        )}
        {onRepo && check === undefined && <p className={styles.muted}>checking the pull request on GitHub…</p>}
        {onRepo && check?.status === "not-found" && <p className={styles.bad}>✗ No pull request at this address.</p>}
        {onRepo && check?.status === "found" && checks && (
          <>
            <p className={styles.good}>✓ pull request found · {check.title}</p>
            {checks.issue ? (
              <p className={styles.good}>✓ references #{issue.number}</p>
            ) : (
              <p className={styles.bad}>✗ Its title or description must reference #{issue.number}.</p>
            )}
            {checks.wallet ? (
              <p className={styles.good}>✓ your wallet is in its description</p>
            ) : (
              <p className={styles.bad}>✗ Its description must hold your wallet address, {account}.</p>
            )}
            <p className={styles.muted}>
              commit to judge: {check.headSha.slice(0, 7)} (its latest commit){" "}
              <button type="button" className={styles.link} onClick={pull.recheck} disabled={pull.isChecking}>
                check again
              </button>
            </p>
          </>
        )}
        {onRepo && check?.status === "unreachable" && (
          <>
            <p className={styles.warn}>
              Couldn't check the pull request on GitHub (limit of 60 checks per hour). Enter the commit to judge yourself
              (the 40 characters of its hash): your submission will show as not checked.
            </p>
            <label className={styles.label} htmlFor="commit-sha">
              commit to judge
            </label>
            <input
              id="commit-sha"
              className={styles.field}
              value={manualSha}
              onChange={(event) => {
                setManualSha(event.target.value);
                edited();
              }}
              disabled={busy}
              autoComplete="off"
              spellCheck={false}
            />
          </>
        )}
        {duplicate && <p className={styles.bad}>✗ This commit was already submitted.</p>}
      </div>

      <p className={styles.hint}>
        Lock {formatToken(stake)} LINT as your stake. You get it back when the bounty closes, unless reviewers score your
        fix 0.
      </p>
      {balance !== undefined && <p className={styles.hint}>you have {formatToken(balance)} LINT</p>}
      {shortOfLint && (
        <p className={`${styles.hint} ${styles.bad}`}>
          You have only {formatToken(balance)} LINT. <Link to="/shop">Buy LINT in the shop</Link>
        </p>
      )}

      {read.isWrongNetwork ? (
        <button type="button" className={styles.button} onClick={read.switchToDefault}>
          switch to {read.defaultChainName}
        </button>
      ) : (
        <button type="submit" className={styles.button} disabled={!canSubmit}>
          submit fix
        </button>
      )}
      <p className={styles.hint}>
        Your wallet asks you to approve the {formatToken(stake)} LINT first (unless you already did), then to submit.
      </p>
    </form>
  );
}
