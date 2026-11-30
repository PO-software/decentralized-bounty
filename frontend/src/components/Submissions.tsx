import { type Address, isAddressEqual } from "viem";

import { useBountyReviewers } from "../hooks/useBountyReviewers";
import { usePull } from "../hooks/usePull";
import type { ReadChain } from "../hooks/useReadChain";
import { useSubmissions } from "../hooks/useSubmissions";
import { useSubmitFix } from "../hooks/useSubmitFix";
import type { BountyView } from "../lib/bounties";
import type { BountyPhase } from "../lib/bountyPhase";
import { formatToken } from "../lib/format";
import type { PullCheck } from "../lib/github";
import { type IssueRef, parseIssueUrl } from "../lib/issueUrl";
import { checkPull } from "../lib/pullCheck";
import { parsePullUrl, pullLabel, type PullRef, sameRepo } from "../lib/pullUrl";
import { copyOf, type SubmissionView } from "../lib/submissions";
import styles from "./Submissions.module.css";
import { LockStep, SendStep } from "./SubmitFix";
import { TxStatus } from "./TxStatus";

// BountyState.Open: every reviewer seat is taken, so hunters can submit.
const OPEN = 1;

/**
 * A bounty's submissions (from its events, each checked against GitHub) and the two steps for
 * a hunter, while the bounty is open on-chain and before its deadline: lock a commit (a wallet
 * that isn't the owner, a reviewer, or a hunter who already locked one), then send its pull request.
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
  // The contract takes one submission per wallet.
  const mine = submissions?.find((submission) => is(submission.hunter));
  const takesSubmissions = bounty.state === OPEN && phase === "open" && issue !== undefined && account !== undefined;
  const canLock =
    takesSubmissions && !isOwner && seated.reviewers !== undefined && !isReviewer && submissions !== undefined && mine === undefined;
  const unsent = mine !== undefined && mine.opened === undefined;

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
            <SubmissionRow
              key={submission.id.toString()}
              submission={submission}
              copy={copyOf(submissions, submission)}
              issue={issue}
              isYou={is(submission.hunter)}
            />
          ))}
        </ul>
      )}

      {canLock && <LockStep bounty={bounty} read={read} fix={fix} onLocked={refetch} />}
      {unsent && takesSubmissions && (
        <SendStep bounty={bounty} read={read} issue={issue} submissionId={mine.id} fix={fix} onSent={refetch} />
      )}
      {unsent && phase !== "open" && (
        <p className={styles.muted}>
          Your commit is locked as submission #{mine.id.toString()}, but its pull request wasn't sent before the deadline.
        </p>
      )}

      {/* Kept once done, so the proof stays on screen. */}
      {account !== undefined && !isOwner && !isReviewer && (
        <div>
          <TxStatus
            state={fix.approval}
            chainId={read.chainId}
            success={({ amount }) => `${formatToken(amount)} LINT approved for your stake.`}
          />
          <TxStatus
            state={fix.lockState}
            chainId={read.chainId}
            success={({ submissionId }) => `Commit locked as submission #${submissionId}.`}
          />
          <TxStatus
            state={fix.sendState}
            chainId={read.chainId}
            success={({ submissionId }) => `Pull request sent for submission #${submissionId}.`}
          />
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

/** What the list says about an opened submission once its pull request is checked like step 2 does. */
function verdictOf(hunter: Address, ref: PullRef | undefined, check: PullCheck | undefined, issue?: IssueRef): Verdict {
  if (ref === undefined || issue === undefined) {
    const repo = issue ? `${issue.owner}/${issue.repo}` : "the bounty's repository";
    return { label: "unverified", reason: `not a pull request on ${repo}` };
  }
  if (check === undefined) return { label: "checking…" };
  if (check.status === "unreachable") return { label: "not checked", reason: "GitHub unreachable" };
  if (check.status === "not-found") return { label: "unverified", reason: "pull request not found" };
  const checks = checkPull(ref, check, { issue, wallet: hunter });
  if (!checks.issue) return { label: "unverified", reason: `doesn't reference #${issue.number}` };
  if (!checks.wallet) return { label: "unverified", reason: "hunter's wallet not in the description" };
  return { label: "verified" };
}

function SubmissionRow({
  submission,
  copy,
  issue,
  isYou,
}: {
  submission: SubmissionView;
  /** The earliest submission of the same commit, when this one is a later copy. */
  copy?: bigint;
  issue?: IssueRef;
  isYou: boolean;
}) {
  const { opened } = submission;
  const ref = opened ? pullOnRepo(opened.prUrl, issue) : undefined;
  const pull = usePull(ref?.url);

  return (
    <li className={styles.row}>
      <span className={styles.address}>
        <span className={styles.id}>#{submission.id.toString()}</span> {submission.hunter}
        {isYou && <span className={styles.you}> (you)</span>}
      </span>
      {opened === undefined ? (
        <span className={styles.facts}>locked, pull request not sent yet</span>
      ) : (
        <OpenedFacts submission={{ hunter: submission.hunter, ...opened }} pullRef={ref} check={pull.check} copy={copy} issue={issue} />
      )}
    </li>
  );
}

function OpenedFacts({
  submission,
  pullRef: ref,
  check,
  copy,
  issue,
}: {
  submission: { hunter: Address; commitSha: `0x${string}`; prUrl: string };
  pullRef?: PullRef;
  check?: PullCheck;
  copy?: bigint;
  issue?: IssueRef;
}) {
  const sha = submission.commitSha.slice(2);
  const verdict = verdictOf(submission.hunter, ref, check, issue);

  return (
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
      {copy !== undefined ? (
        // The earliest pre-registration of a commit is the original: its commit was hidden until then.
        <span className={styles.unverified}>copy of #{copy.toString()}</span>
      ) : (
        <>
          <span className={verdict.label === "verified" ? styles.verified : styles.unverified}>{verdict.label}</span>
          {verdict.reason && ` · ${verdict.reason}`}
        </>
      )}
    </span>
  );
}
