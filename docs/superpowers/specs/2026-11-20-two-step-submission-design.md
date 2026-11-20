# Two-step submission on the bounty page: design

Approved by the author on 2026-11-20 ("go").

## Why

The contract now protects a hunter's fix from front-running with commit pre-registration:

1. `preRegisterSubmission(bountyId, keccak256(abi.encodePacked(commitSha, wallet)))` locks the
   hunter stake and returns a submission id (`SubmissionPreRegistered(hunter, bountyId, submissionId)`).
2. `submit(bountyId, submissionId, commitSha, prUrl)` reveals the commit and the pull request
   (`SubmissionOpened(hunter, bountyId, submissionId, commitSha, prUrl)`), once, before the
   submission deadline. Only the owner of the submission can send it, and only with the commit
   whose hash was locked.

There is no SHA lock: the same commit can be submitted again by a later hunter, under a later id.
The earliest pre-registration is the original. The app still has the one-step form, so it has
to follow.

## Goals

- A hunter locks their commit before pushing any code, then sends the pull request.
- Step 2 survives a reload, another device or another day: it is rebuilt from the events.
- A wrong commit is caught before any gas is spent.
- The list shows every submission with its id, and flags later copies of a commit.

## Non-goals

- The scoring screen (reviewers score by submission id): not built yet.
- What happens at closing to a pre-registration never followed by a pull request.
- Any contract change.

## What the hunter sees

```
Submit your fix                                    step 1 of 2
  Commit your fix but don't push it yet. Paste the commit's hash
  (git rev-parse HEAD). Only a fingerprint of it and your wallet
  goes on-chain.
  commit hash  [______________________________]
  Lock 50 LINT as your stake.               [lock my commit]

Send your pull request                             step 2 of 2
  Commit a1b2c3d locked as submission #2.
  Push it and open a PR on owner/repo that references #42, with
  your wallet in its description, before <deadline>.
  pull request URL  [__________________________]
  ✓ found · ✓ references #42 · ✓ wallet · ✓ its latest commit is a1b2c3d
                                         [send pull request]

Submissions
  #1  0xab…12 (you)  PR #57 ↗ · commit a1b2c3d · verified
  #2  0xcd…34        locked, pull request not sent yet
  #3  0xef…56        PR #58 ↗ · commit a1b2c3d · copy of #1
```

## Behaviour

- **Step 1** (open bounty, before the deadline, not the owner or a seated reviewer, no
  submission of theirs yet): the hunter pastes a 40-character commit hash. The app computes
  `keccak256(encodePacked(["bytes20", "address"], [sha, account]))`, approves the stake when
  the allowance is short (`useLintApproval`), then sends `preRegisterSubmission`. The receipt
  must hold this account's `SubmissionPreRegistered` for this bounty; its `submissionId` is
  the id shown next.
- **The app remembers the locked hash** in the browser (per chain, bounty and account), to show
  it in step 2 and to use it when GitHub is unreachable. Storage can fail or be empty: then the
  hunter types the hash again.
- **Step 2** (the account has a pre-registered submission without a pull request, before the
  deadline): the hunter pastes the pull request URL. The app runs the existing GitHub checks
  (on the bounty's repository, references the issue, wallet in the description, latest commit),
  then simulates `submit(bountyId, submissionId, latestCommit, prUrl)` from the account.
  `CommitShaMismatch` becomes "its latest commit isn't the one you locked", before the wallet
  opens. One transaction, no stake.
- **GitHub unreachable** in step 2: the app uses the remembered hash (or the typed one) and
  sends the pull request unchecked. The list then shows "not checked", as today.
- **After the deadline** with a pre-registration never sent: the panel says so, with no action.
- **The list** merges the two events by submission id, in id order. A pre-registration alone
  shows "locked, pull request not sent yet". An opened submission shows its pull request,
  commit and verdict (verified / unverified / not checked, as today). A submission whose commit
  an earlier id already opened shows **copy of #n** instead of its verdict.
- **Errors:** plain sentences for `CommitShaMismatch`, `NotSubmissionOwner`, `PrUrlRequired`,
  `CommitShaAddressHashRequired`, `SubmissionNotFound`; `AlreadySubmitted` reworded (one
  submission per wallet, or the pull request was already sent). The stale
  `SafeCastOverflowedUintDowncast` message goes.
- The draft-PR advice goes: the code can be public once the commit is locked.

## Approaches considered

- **Simulate `submit` to check the commit (picked):** no contract change. The app learns about
  a mismatch from the contract itself, the same check the transaction will run.
- **Ask for the hash in `SubmissionPreRegistered` (or a getter):** the app could compare
  hashes itself, but it needs a contract change for what a simulation already gives.
- **No pre-check:** the wallet's gas estimate would fail on a mismatch, with a vaguer message.

## Left to the builder (Claude's calls)

- Component and hook split, names, the storage key, the exact wording.
- How the copy check treats a submission listed before its original (it can't: the original
  always has the lower id, since the commit was hidden until it was locked).
