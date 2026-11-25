# Claims, closing and the result in the app: design

Talked through with the author on 2026-11-25 ("do both", "go with C", "go"). Waiting for the
author's approval of this document.

## Why

The contract now closes a bounty completely: `finalize` stores the winner (a majority of seats
needed), burns the stakes lost, and pays nobody. Each participant then claims their own share
with `submissionClaim(bountyId, submissionId)`, `reviewerBountyClaim(bountyId)` or
`ownerBountyClaim(bountyId)` (ARCHITECTURE §4.7). Today nobody can do any of that from the app:
there is no claim, the bounty page says nothing once a bounty has ended, and nothing in the app
calls `openReview` or `finalize`, so a bounty only closes when KeeperHub (not built yet) or a
script does it. The jury demo needs the whole cycle, up to the money coming back.

## Goals

- On a bounty's page, a connected participant sees what they can claim, how it adds up or why
  there is nothing, and claims it in one transaction.
- The profile gathers every share the wallet still has to claim, across all bounties.
- The app never shows an amount or a button the contract would refuse: it asks the contract
  with a dry run.
- Anyone can move a due bounty to its next step from its page (`openReview`, `finalize`).
- Every visitor sees the result of a closed or cancelled bounty.
- The new contract errors read as plain sentences; the frontend uses the new ABI.

## Non-goals

- The scoring screen, and final scores per submission in the list.
- Past claims on the profile (they show on each bounty page only).
- How many stakes were burned on a bounty, or anyone else's share.
- Claiming several shares in one transaction.
- Any contract change.

## Anti-goals

- An amount or a Claim button the contract would refuse.
- The burn rule (majority of seats, PR never sent) written again in TypeScript: it lives only in
  Solidity.
- Spending gas to find anything out: checks are dry runs (`eth_call`), never transactions.

## What people see

Bounty page, closed bounty, connected as the winner:

```
Result
  #2 by 0x90F7…b906 won tier 2 · 200 LINT

Your share · hunter, submission #2
  reward 200 LINT + stake back 5 LINT = 205 LINT        [ Claim 205 LINT ]
```

In the same place, the other cases:

- reviewer: "the full fee: 5 LINT [Claim 5 LINT]";
- owner: "back from the max reward: 200 LINT [Claim 200 LINT]"; after a top-tier win, "nothing
  comes back: the top tier was won", no button (the claim would pay 0);
- already claimed: "✓ you claimed 205 LINT on 25 Nov 2026 · Etherscan ↗";
- stake burned: "Your 5 LINT stake was burned: a majority of seats scored your pull request 0."
  or "…: you didn't send your pull request before the deadline.";
- cancelled bounty: owner "everything comes back: 415 LINT [Claim 415 LINT]"; seated reviewer
  "cancelled before it opened: no fee".

Bounty page, bounty due for its next step (anyone with a connected wallet):

```
The review ended on 12 Dec 2026.  [ Close this bounty ]
Closing picks the winner and burns the lost stakes. KeeperHub does it automatically too.
```

Profile (`/profile`, title "Your profile"): the balance, then a new "To claim" section, then
the purchases.

```
To claim
  bounty                  role     amount
  #3 Slow home page       hunter   205 LINT   [ Claim ]
  #1 Fix the login        owner    200 LINT   [ Claim ]
```

Empty: "nothing to claim".

## Behaviour

### Who has a share on a bounty

Roles are exclusive on a bounty (the contract enforces it), so a wallet has at most one share
per bounty:

- **owner**: `bounty.owner` is the wallet;
- **reviewer**: the wallet is among the bounty's `ReviewerJoinedBounty` events
  (`useBountyReviewers`);
- **hunter**: a `SubmissionPreRegistered` event of the bounty has the wallet as `hunter`; that
  gives the submission id (one per hunter per bounty) (`useSubmissions`).

### The amount

Worked out from `getBounty`, whose `winningSubmissionId` and `bestScore` the app doesn't read
yet (add them to `OnchainBounty` and `BountyView`):

- hunter: the bounty's `huntersStake`, plus `rewardLadder[bestScore − 1]` when their submission
  is `winningSubmissionId`;
- reviewer: `reviewersFees`;
- owner, closed: `rewardLadder[3]` minus `rewardLadder[bestScore − 1]` when `bestScore > 0`;
- owner, cancelled: `rewardLadder[3] + reviewersFees × reviewersMaxCount`.

The amount says how much; whether it can be claimed is the dry run's answer, never the app's.

### Can it be claimed: the dry run

Only for a bounty whose stored state is `Closed` or `Cancelled` (phases *closed* and
*cancelled*). The app simulates the role's claim from the wallet (`simulateContract` with
`account`, like `checkCommit` does for `submit`):

| Dry run | Shown |
|---|---|
| succeeds, amount > 0 | the amount, how it adds up, the Claim button |
| succeeds, amount 0 (owner after a top-tier win) | "nothing comes back: the top tier was won", no button |
| `SubmissionAlreadyClaimed` / `BountyAlreadyClaimed` | "✓ you claimed …": amount, date and proof from the wallet's claim event on this bounty (`SubmissionClaimed`, `ReviewerBountyClaimed`, `OwnerBountyClaimed`, indexed by wallet) |
| `SubmissionStakeBurned` | the stake burned, with its reason: no `SubmissionOpened` for that submission → "you didn't send your pull request before the deadline"; otherwise "a majority of seats scored your pull request 0" |
| `BountyNotClosed`, reviewer on a cancelled bounty | "cancelled before it opened: no fee" |
| any other refusal | the error in plain words (`describeTxError`) |
| the node can't be asked | "Couldn't check your share. Try again later." |

Answers are cached per chain, bounty and wallet (react-query), and asked again after a claim,
a close, or a switch of wallet or network.

### Claiming

The button sends the role's claim. `TxStatus` shows the progress under it, as for joining. The
receipt must hold the matching claim event for this wallet and bounty, otherwise
`UnexpectedReceiptError` ("The transaction was replaced or cancelled. Nothing was claimed.").
Success: "You claimed 205 LINT.", then the share, the claim events and the profile list are read
again. On the wrong network the button is "switch to …", as elsewhere.

### Closing from the page

Worked out from the stored state and the bounty's dates against the chain's "now"
(`useChainNow`), with the contract's strict comparisons (`now > date`):

| Stored state | Due when | Button | Call | Receipt must show |
|---|---|---|---|---|
| `Open` | now > deadline | End submissions | `openReview(id)` | `BountyStatusUpdate(id, ReviewInProgress)` |
| `ReviewInProgress` | now > review end | Close this bounty | `finalize(id)` | `BountyStatusUpdate(id, Closed)` |
| `ReviewersRegistration` | now > registration end | Close this bounty (it cancels it: the seats never filled) | `finalize(id)` | `BountyStatusUpdate(id, Cancelled)` |

An `Open` bounty past its review end needs both: "End submissions", then "Close this bounty".
Anyone with a connected wallet can do it; a refusal reads as a plain sentence
(`BountyNotFinalizable`). After success the bounties are read again.

### The result

For every visitor, on a *closed* bounty: "#n by 0x… won tier k · reward LINT" (the hunter from the
submissions list), or "No winner: no pull request reached tier 1 with scores from a majority of
seats. The owner gets the whole max reward back." On a *cancelled* bounty: "Cancelled: its seats
were never all taken. The owner gets everything back."

### The profile's "To claim"

- The wallet's bounties come from events filtered by the indexed wallet, read in chunks from the
  bounty manager's deployment block: `BountyCreated` (`owner`), `ReviewerJoinedBounty`
  (`reviewer`), `SubmissionPreRegistered` (`hunter`, with the submission id).
- Of those, the ones whose stored state is `Closed` or `Cancelled` (from `useBounties`) get the
  dry run. Each one that succeeds with an amount above 0 is a row: bounty id and issue title
  (linking to the bounty), role, amount, Claim button.
- Loading, error and empty states as for the purchases.

### Error messages

Plain sentences in `lib/errors.ts` for `BountyNotClosed`, `SubmissionAlreadyClaimed`,
`SubmissionStakeBurned`, `BountyAlreadyClaimed`, `NotBountyOwner`, `NotBountyReviewer` and
`BountyNotFinalizable`.

### ABI

Build the contracts, deploy locally with Ignition, `node scripts/export-abi.ts`; the frontend's
type-check and tests run against the new `abis.ts`.

### Docs

`frontend/README.md`: the *ended* phase ("waiting for `finalize`"), the close button and how to
try the claims locally. ARCHITECTURE §6.3 (pages): what the bounty page and the profile now do.

## Approaches considered

- **A. Rebuild everything from the events.** Read every score, work out each median and score
  count, apply the burn rule in TypeScript, read the claim events. No contract change, but the
  rules live twice and can drift apart, and it reads the most.
- **B. Read functions added to the contract** (`getSubmission`, a public claimed mapping).
  Authoritative data, but Solidity work for the author, and the app still repeats the burn rule.
- **C. Ask the contract with a dry run (picked by the author).** No contract change, the rules
  stay in Solidity only, and the app can't promise a claim the contract would refuse. It depends
  on the node answering, and it only knows why a claim is refused once the bounty is closed.

## Left to the builder (Claude's calls)

- The result line for every visitor; no button when the owner's claim would pay 0; the close
  button; the profile listing only what is still to claim (all agreed in the conversation as
  Claude's proposals).
- The result and the share sit at the top of the bounty page, under its title line, once the
  bounty is closed or cancelled: they are what a visitor comes back for. The close button sits
  in the same place while the bounty is due.
- Without a connected wallet: the result, and "Connect your wallet to see your share." No share
  is shown before the bounty is closed or cancelled.
- Component, hook and file names, and the exact sentences.
- The close button follows the dates, without a dry run of its own: a stale "now" only means a
  plain refusal.
- The bounty list isn't polled: a bounty closed by KeeperHub shows as closed after the next read
  (reload, or any action that reads the bounties again).
- Tests: vitest, as for the other hooks and pages (mocked clients for the dry runs and events).
