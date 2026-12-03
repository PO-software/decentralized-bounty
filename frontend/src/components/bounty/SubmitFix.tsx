import { useState } from "react";
import { Link } from "react-router";
import type { Hex } from "viem";

import { useCommitCheck } from "../../hooks/useCommitCheck";
import { usePull } from "../../hooks/usePull";
import type { ReadChain } from "../../hooks/useReadChain";
import type { useSubmitFix } from "../../hooks/useSubmitFix";
import { useTokenBalance } from "../../hooks/useTokenBalance";
import type { BountyView } from "../../lib/bounties";
import { formatDateTime, formatToken } from "../../lib/format";
import type { IssueRef } from "../../lib/issueUrl";
import { lockedCommit } from "../../lib/lockedCommit";
import { checkPull, parseCommitSha } from "../../lib/pullCheck";
import { parsePullUrl, sameRepo } from "../../lib/pullUrl";
import { Info } from "../ui/Info";
import { Warning } from "../ui/Warning";
import styles from "./Submissions.module.css";

type Fix = ReturnType<typeof useSubmitFix>;

const short = (sha: Hex) => sha.slice(2, 9);
const isBusy = (...states: { status: string }[]) => states.some(({ status }) => status === "wallet" || status === "mining");
const isDone = (...states: { status: string }[]) => states.some(({ status }) => status === "success" || status === "error");

/** Step 1: lock a hash of the commit and the wallet, with the hunter stake, before any code is public. */
export function LockStep({
  bounty,
  read,
  fix,
  onLocked,
}: {
  bounty: BountyView;
  read: ReadChain;
  fix: Fix;
  onLocked: () => void;
}) {
  const account = read.account!;
  const [input, setInput] = useState("");
  const balance = useTokenBalance(read, account);

  const sha = parseCommitSha(input);
  const stake = bounty.hunterStake;
  const shortOfLint = balance !== undefined && balance < stake;
  const busy = isBusy(fix.approval, fix.lockState);
  const canLock = sha !== undefined && !shortOfLint && !busy && !read.isWrongNetwork;

  return (
    <form
      className={styles.form}
      onSubmit={(event) => {
        event.preventDefault();
        if (canLock) void fix.lock(bounty, sha!, onLocked);
      }}
    >
      <p className={styles.formTitle}>
        Submit your fix <span className={styles.step}>step 1 of 2</span>
        <Info label="How to lock your commit">
          Commit your fix but don't push it yet. Paste the commit's hash (<code>git rev-parse HEAD</code>). Only a
          fingerprint of it and your wallet goes on-chain: nobody can take your fix once it's locked.
        </Info>
      </p>
      <Warning>
        This commit is final: your pull request's latest commit must be this one. If it's already public, make a new
        commit first.
      </Warning>

      <label className={styles.label} htmlFor="commit-hash">
        commit hash
      </label>
      <input
        id="commit-hash"
        className={styles.field}
        value={input}
        onChange={(event) => {
          setInput(event.target.value);
          if (isDone(fix.approval, fix.lockState)) fix.reset();
        }}
        disabled={busy}
        autoComplete="off"
        spellCheck={false}
      />
      <div className={styles.checks} aria-live="polite">
        {input.trim() !== "" && sha === undefined && (
          <p className={styles.bad}>Paste the full commit hash: 40 characters, 0-9 and a-f.</p>
        )}
      </div>

      <p className={styles.hint}>
        Lock {formatToken(stake)} LINT as your stake{balance !== undefined && ` · you have ${formatToken(balance)} LINT`}
        <Info label="About the stake">
          You get it back when the bounty closes, once your pull request is sent, unless reviewers score your fix 0.
        </Info>
      </p>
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
        <button type="submit" className={styles.button} disabled={!canLock}>
          lock my commit
        </button>
      )}
      <Info label="About the wallet prompts">
        Your wallet asks you to approve the {formatToken(stake)} LINT first (unless you already did), then to lock your
        commit.
      </Info>
    </form>
  );
}

/**
 * Step 2: the pull request of the locked commit, checked on GitHub, then against the contract
 * (a simulated `submit`) before the wallet opens. One transaction, no stake.
 */
export function SendStep({
  bounty,
  read,
  issue,
  submissionId,
  fix,
  onSent,
}: {
  bounty: BountyView;
  read: ReadChain;
  issue: IssueRef;
  submissionId: bigint;
  fix: Fix;
  onSent: () => void;
}) {
  const account = read.account!;
  const remembered = read.deployment
    ? lockedCommit({ chainId: read.chainId, bountyManager: read.deployment.bountyManager, bountyId: bounty.id, account })
    : undefined;
  const [input, setInput] = useState("");
  const [manualSha, setManualSha] = useState("");

  const typed = input.trim();
  const ref = typed === "" ? undefined : parsePullUrl(typed);
  const onRepo = ref !== undefined && sameRepo(ref, issue);
  // Only a pull request on the bounty's repository is worth one of the 60 GitHub checks per hour.
  const pull = usePull(onRepo ? ref.url : undefined);
  const check = pull.check;
  const repoName = `${issue.owner}/${issue.repo}`;

  let sha: Hex | undefined;
  let checks: { issue: boolean; wallet: boolean } | undefined;
  const fromGitHub = onRepo && check?.status === "found";
  if (onRepo && check?.status === "found") {
    checks = checkPull(ref, check, { issue, wallet: account });
    if (checks.issue && checks.wallet) sha = parseCommitSha(check.headSha);
  } else if (onRepo && check?.status === "unreachable") {
    sha = remembered ?? parseCommitSha(manualSha);
  }
  const commit = useCommitCheck(
    read,
    sha !== undefined && ref !== undefined ? { bountyId: bounty.id, submissionId, commitSha: sha, prUrl: ref.url } : undefined,
  );

  const busy = isBusy(fix.sendState);
  const canSend = ref !== undefined && sha !== undefined && commit?.status === "ok" && !busy && !read.isWrongNetwork;
  const edited = () => {
    if (isDone(fix.sendState)) fix.reset();
  };

  return (
    <form
      className={styles.form}
      onSubmit={(event) => {
        event.preventDefault();
        if (canSend) void fix.send(bounty, submissionId, { prUrl: ref.url, commitSha: sha! }, onSent);
      }}
    >
      <p className={styles.formTitle}>
        Send your pull request <span className={styles.step}>step 2 of 2</span>
      </p>
      <p className={styles.hint}>
        {remembered
          ? `Commit ${short(remembered)} locked as submission #${submissionId}.`
          : `Your commit is locked as submission #${submissionId}.`}
      </p>
      <p className={styles.hint}>
        Push it and open a pull request on {repoName} that references #{issue.number}, with your wallet address ({account})
        in its description, before {formatDateTime(bounty.deadline)}.
      </p>
      <Warning>Send it here before pushing anything else to it.</Warning>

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
              its latest commit: {check.headSha.slice(0, 7)}{" "}
              <button type="button" className={styles.link} onClick={pull.recheck} disabled={pull.isChecking}>
                check again
              </button>
            </p>
          </>
        )}
        {onRepo && check?.status === "unreachable" && (
          <>
            {remembered ? (
              <Warning>
                Couldn't check the pull request on GitHub (limit of 60 checks per hour). Your locked commit (
                {short(remembered)}) is sent as it is: your submission will show as not checked.
              </Warning>
            ) : (
              <>
                <Warning>
                  Couldn't check the pull request on GitHub (limit of 60 checks per hour). Enter the commit you locked
                  (the 40 characters of its hash): your submission will show as not checked.
                </Warning>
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
          </>
        )}
        {sha !== undefined && commit?.status === "checking" && (
          <p className={styles.muted}>checking the commit with the contract…</p>
        )}
        {sha !== undefined && commit?.status === "ok" && (
          <p className={styles.good}>{fromGitHub ? "✓ its latest commit is the one you locked" : "✓ this is the commit you locked"}</p>
        )}
        {sha !== undefined && commit?.status === "mismatch" && (
          <p className={styles.bad}>
            {fromGitHub
              ? `✗ Its latest commit (${short(sha)}) isn't ${remembered ? `the one you locked (${short(remembered)})` : "the commit you locked"}.`
              : "✗ This isn't the commit you locked."}
          </p>
        )}
        {sha !== undefined && commit?.status === "refused" && <p className={styles.bad}>✗ {commit.message}</p>}
        {sha !== undefined && commit?.status === "unreachable" && (
          <Warning>
            Couldn't ask the contract about this commit: the network didn't answer.{" "}
            <button type="button" className={styles.link} onClick={commit.retry}>
              try again
            </button>
          </Warning>
        )}
      </div>

      {read.isWrongNetwork ? (
        <button type="button" className={styles.button} onClick={read.switchToDefault}>
          switch to {read.defaultChainName}
        </button>
      ) : (
        <button type="submit" className={styles.button} disabled={!canSend}>
          send pull request
        </button>
      )}
      <Info label="About sending">One transaction, no stake: you locked it in step 1.</Info>
    </form>
  );
}
