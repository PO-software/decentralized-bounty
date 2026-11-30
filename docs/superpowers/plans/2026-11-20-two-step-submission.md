# Two-step submission Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The bounty page follows the contract's commit pre-registration: a hunter locks a hash of their commit and wallet, then sends the pull request; the list shows every submission by id and flags copies.

**Architecture:** The data layer (`lib/`) reads `SubmissionPreRegistered` + `SubmissionOpened` and merges them by submission id; pure helpers compute the commitment, find copies, remember the locked commit and pre-check `submit` by simulation. `useSubmitFix` gets two actions (`lock`, `send`). `Submissions.tsx` keeps the list and picks the step; the two step forms move to `SubmitFix.tsx`.

**Tech Stack:** React 19, wagmi + viem 2.57, @tanstack/react-query, vitest + Testing Library; Hardhat 3 local node for the browser check.

**Spec:** `docs/superpowers/specs/2026-11-20-two-step-submission-design.md`

## Global Constraints

- pnpm only (`pnpm test`, `pnpm typecheck`, `pnpm lint`, `pnpm exec …`); never npm/npx.
- No Solidity edits. The contract on disk is the source of truth (`contracts/contracts/BountyManager.sol`).
- Commitment = `keccak256(encodePacked(["bytes20", "address"], [commitSha, wallet]))`, byte-for-byte what the contract hashes.
- Copy from the spec, verbatim: "step 1 of 2", "step 2 of 2", "lock my commit", "send pull request", "locked, pull request not sent yet", "copy of #n".
- Test accounts are user1, user2… (never alice/bob).
- No commits: the author commits on request. Each task ends with its tests green instead.
- After `node scripts/export-abi.ts`, `pnpm typecheck` stays red until Task 3 is done; each task runs its own test files.

## Review Focus

1. A hash pasted with `0x`, uppercase or surrounding spaces must still lock (normalize via `parseCommitSha`) → test in Task 3, step 1.
2. Browser storage that throws (private window) must not break step 2: it falls back to "Your commit is locked as submission #n." and asks for the hash only when GitHub is unreachable → tests in Task 1 (`lockedCommit`) and Task 3.
3. The hunter pushed another commit after opening the PR (head ≠ locked commit) → the mismatch line, button disabled → test in Task 3.
4. The deadline passes while step 2 is open → the simulation refuses with `SubmissionNotOpened`'s sentence, button disabled → test in Task 1 (`checkCommit` "refused") and Task 3.
5. The page reloads after step 1 on another device (nothing remembered) → step 2 is offered from the events alone → test in Task 3.

---

### Task 1: Data layer for two-step submissions

**Files:**
- Regenerate: `frontend/src/contracts/abis.ts` (`node scripts/export-abi.ts` from the repo root, after `pnpm hardhat build` in `contracts/`)
- Modify: `frontend/src/lib/submissions.ts`, `frontend/src/lib/errors.ts`
- Create: `frontend/src/lib/lockedCommit.ts`, `frontend/src/lib/commitCheck.ts`
- Test: `frontend/src/lib/submissions.test.ts`, `frontend/src/lib/lockedCommit.test.ts`, `frontend/src/lib/commitCheck.test.ts`, `frontend/src/lib/errors.test.ts`

**Interfaces:**
- Produces (`lib/submissions.ts`):
  - `type SubmissionView = { id: bigint; hunter: Address; opened?: { commitSha: Hex; prUrl: string } }`
  - `fetchSubmissions(client: SubmissionsClient, p: { bountyManager: Address; bountyId: bigint; fromBlock: bigint; chunkSize?: bigint }): Promise<SubmissionView[]>`, sorted by id
  - `copyOf(submissions: readonly SubmissionView[], submission: SubmissionView): bigint | undefined`: the lowest lower id whose `opened.commitSha` equals this one's
  - `commitment(commitSha: Hex, wallet: Address): Hex`
- Produces (`lib/lockedCommit.ts`):
  - `type LockKey = { chainId: number; bountyId: bigint; account: Address }`
  - `rememberLockedCommit(key: LockKey, sha: Hex): void` and `lockedCommit(key: LockKey): Hex | undefined`; storage key `locked-commit:<chainId>:<bountyId>:<account lowercased>`; both swallow storage errors; a stored value that `parseCommitSha` rejects reads as undefined.
- Produces (`lib/commitCheck.ts`):
  - `type CommitCheck = { status: "ok" } | { status: "mismatch" } | { status: "refused"; message: string }`
  - `checkCommit(client: Pick<PublicClient, "simulateContract">, p: { bountyManager: Address; account: Address; bountyId: bigint; submissionId: bigint; commitSha: Hex; prUrl: string }): Promise<CommitCheck>`. It simulates `submit` with `bountyManagerCallAbi`. The revert `CommitShaMismatch` gives `mismatch`; any other error gives `refused` with `describeTxError(error)`.

- [ ] **Step 1: Regenerate the ABI** and confirm `SubmissionPreRegistered`, `SubmissionOpened`, `preRegisterSubmission`, `CommitShaMismatch` are in `abis.ts` and `SubmissionCreated` is gone (`grep -c`).

- [ ] **Step 2: Write the failing tests**

`submissions.test.ts`: the fake client answers `getLogs` per `event.name`.
- `fetchSubmissions` "merges each pre-registration with its pull request by id, in id order, across chunks": pre-registered (user1, id 1, block 3), (user2, id 2, block 4), opened (user1, id 1, SHA1, PR 57, block 20_001); another bounty's events ignored. It expects `[{ id: 1n, hunter: USER1, opened: { commitSha: SHA1, prUrl: ".../pull/57" } }, { id: 2n, hunter: USER2 }]`.
- "asks the node for both events of this bounty only, up to the real latest block": `getBlockNumber({ cacheTime: 0 })`; `getLogs` called with `event.name` `SubmissionPreRegistered` and `SubmissionOpened`, `args: { bountyId: 7n }`.
- `copyOf` "points a later submission of an opened commit to the earliest one": ids 1 (SHA1), 2 (SHA2), 3 (SHA1). `copyOf(.., #3)` is `1n`; `#1` and `#2` are undefined; a pre-registration alone is undefined.
- `commitment` "hashes the commit and the wallet like the contract": `commitment(SHA1, USER2)` equals `"0x73fbfa4ebca0ea72cf5fe6a963af837f566480b9465c3f5e868d661b71c1df7c"`; with USER1 it differs.

`lockedCommit.test.ts`:
- "remembers a locked commit per chain, bounty and account". A round trip works; another bountyId or account reads undefined; the account's case doesn't matter.
- "reads nothing, and throws nothing, when storage fails": stub `localStorage.getItem`/`setItem` to throw.
- "ignores a stored value that isn't a commit hash".

`commitCheck.test.ts`: a fake `simulateContract`.
- It resolves to `ok` and was called with `functionName: "submit"`, `args: [7n, 2n, SHA1, PR]`, `account: USER2`.
- A `CommitShaMismatch` revert gives `mismatch`. Build the error with viem's `ContractFunctionRevertedError` wrapped in `ContractFunctionExecutionError`, as `errors.test.ts` does.
- A `SubmissionNotOpened` revert gives `refused` with the sentence from `errors.ts`.

`errors.test.ts`: there is one plain sentence each (not the generic fallback) for `CommitShaMismatch`, `NotSubmissionOwner`, `PrUrlRequired`, `CommitShaAddressHashRequired`, `SubmissionNotFound`, `SubmissionNotOpenedForReview`.

- [ ] **Step 3: Run them to see them fail.** `pnpm vitest run src/lib/submissions.test.ts src/lib/lockedCommit.test.ts src/lib/commitCheck.test.ts src/lib/errors.test.ts`. Expected: FAIL (missing exports, old event names).

- [ ] **Step 4: Implement** the Interfaces above.
  - `errors.ts`: add the six sentences and drop `SafeCastOverflowedUintDowncast`. Reword `AlreadySubmitted` to "You already have a submission on this bounty, or its pull request was already sent."
  - `CommitShaMismatch`: "This isn't the commit you locked: send the pull request whose latest commit is the locked one."

- [ ] **Step 5: Run the same command.** Expected: PASS.

### Task 2: `useSubmitFix` locks, then sends; `useCommitCheck`

**Files:**
- Modify: `frontend/src/hooks/useSubmitFix.ts`, `frontend/src/hooks/useSubmitFix.test.tsx`
- Create: `frontend/src/hooks/useCommitCheck.ts` (thin `useQuery` over `checkCommit`, like `usePull` over `fetchPull`; no test of its own)

**Interfaces:**
- Consumes: `commitment`, `rememberLockedCommit` (Task 1); `checkCommit`, `CommitCheck` (Task 1); `useLintApproval`, `useTx`.
- Produces:
  - `type Fix = { prUrl: string; commitSha: Hex }` (unchanged)
  - `useSubmitFix(read)` returns `{ approval: TxState<{ amount: bigint }>; lockState: TxState<{ bountyId: bigint; submissionId: bigint }>; sendState: TxState<{ bountyId: bigint; submissionId: bigint }>; lock(bounty: { id: bigint; hunterStake: bigint }, commitSha: Hex, onLocked?: () => void): Promise<void>; send(bounty: { id: bigint }, submissionId: bigint, fix: Fix, onSent?: () => void): Promise<void>; reset(): void }`
  - `useCommitCheck(read: ReadChain, p?: { bountyId: bigint; submissionId: bigint; commitSha: Hex; prUrl: string }): CommitCheck | { status: "checking" } | undefined`. It returns undefined while `p` is undefined. The query key holds the chain, manager, account and every field of `p`; `retry: false`, `staleTime: Infinity`.

- [ ] **Step 1: Rewrite `useSubmitFix.test.tsx`.** Keep the mocks; the receipt logs are encoded from `SubmissionPreRegistered` (all three args indexed, empty data) and `SubmissionOpened`.
- "locks the commit: approves the stake, then pre-registers its hash with this wallet". `sent()` is `["approve", "preRegisterSubmission"]`, and the second call's `args` are `[7n, commitment(SHA, USER1)]`. `lockState` succeeds with `{ bountyId: 7n, submissionId: 2n }` (taken from the log), and `localStorage` holds SHA under the Task 1 key.
- "skips the approval when the allowance already covers the stake" (adapted).
- "fails the lock when the receipt lacks this wallet's pre-registration": the log from USER2 gives `lockState` error "The transaction was replaced or cancelled. Nothing was locked."
- "sends the pull request once, without approving anything": `sent()` is `["submit"]`, with args `[7n, 2n, SHA, PR_URL]`, and `sendState` succeeds.
- "fails the send when the receipt lacks this submission's SubmissionOpened": "…Nothing was sent."
- Keep the existing rejected-wallet / reverted-receipt cases, adapted to `lock`.

- [ ] **Step 2: Run `pnpm vitest run src/hooks/useSubmitFix.test.tsx`.** Expected: FAIL.

- [ ] **Step 3: Implement** `useSubmitFix` (two `useTx`, one `useLintApproval`) and `useCommitCheck` per the Interfaces. `lock` remembers the commit only after the receipt check passes.

- [ ] **Step 4: Run the same command.** Expected: PASS.

### Task 3: The list and the two steps on the bounty page

**Files:**
- Modify: `frontend/src/components/Submissions.tsx` (list, which step to show, `TxStatus` lines), `frontend/src/components/Submissions.test.tsx`
- Create: `frontend/src/components/SubmitFix.tsx` (`LockStep`, `SendStep`; styles stay in `Submissions.module.css`)

**Interfaces:**
- Consumes: `SubmissionView`, `copyOf` (Task 1); `lockedCommit` (Task 1); `useSubmitFix`, `useCommitCheck` (Task 2); `checkPull`, `parseCommitSha`, `usePull`, `formatDateTime`.
- Produces: `LockStep({ bounty, read, fix, onLocked })` and `SendStep({ bounty, read, issue, submissionId, fix, onSent })`.

The rules (the spec's Behaviour section):
- **Step 1:** shown when the bounty is open on-chain, the phase is `"open"`, and the wallet is not the owner, not seated, and has no submission yet.
- **Step 2:** shown for the wallet's submission without `opened`, while the phase is `"open"`. After the deadline, the panel instead says: "Your commit is locked as submission #n, but its pull request wasn't sent before the deadline."
- **Commit sent in step 2:**
  - If GitHub finds the PR: its `headSha`, once the issue and wallet checks pass.
  - If GitHub is unreachable: the remembered commit, or the typed "commit to judge" field when nothing is remembered.
- **Send button:** enabled only when `useCommitCheck` says `ok`.
- **Mismatch line:** "✗ Its latest commit (c3c3c3c) isn't the one you locked (a1a1a1a)." When nothing is remembered: "…isn't the commit you locked."

- [ ] **Step 1: Rewrite `Submissions.test.tsx`.** Mock `../hooks/useCommitCheck`; `setup` takes `commitCheck` and `locked` (seeded into `localStorage`, cleared in `beforeEach`). Fixtures become `SubmissionView` with ids. Tests:
  - **list:**
    - "shows each submission's id, hunter, pull request, commit and check result" (adapted, `#1` in the row)
    - "says a locked submission's pull request isn't sent yet"
    - "marks a later submission of the same commit as a copy of the earliest, instead of a verdict" (`copy of #1`, no "verified")
    - the existing evil-URL, verdict-reason, (you), empty and seats-not-filled cases, adapted
  - **step 1:**
    - "locks the pasted commit": typing `"  0xA1A1…"` (uppercase, spaces) calls `lock` with `(bounty, "0xa1a1…", fn)`; shows "step 1 of 2" and "Lock 5 LINT as your stake"
    - "refuses a hash that isn't 40 hex characters" (button disabled)
    - "asks for LINT first when the wallet holds less than the stake" (adapted)
    - "offers no step to the bounty's owner or a seated reviewer"
  - **step 2:**
    - "offers step 2 from the events alone, with nothing remembered": the wallet's pre-registration #2 without a PR, empty storage. It shows "step 2 of 2" and "Your commit is locked as submission #2."
    - "checks the pull request and the commit, then sends it": GitHub finds the PR, and `commitCheck` is ok. `send` is called with `(bounty, 2n, { prUrl: MY_PR, commitSha: "0x" + HEAD }, fn)`, after "✓ its latest commit is the one you locked".
    - "blocks a pull request whose latest commit isn't the locked one": the mismatch line, button disabled
    - "blocks the send when the contract refuses it, with its reason" (refused: SubmissionNotOpened sentence)
    - "when GitHub can't be reached, sends the remembered commit and says it will show as not checked". No "commit to judge" field appears, and `useCommitCheck` is called with the remembered sha.
    - "when GitHub can't be reached and nothing is remembered, asks for the commit"
    - "says a locked commit wasn't sent before the deadline, with no form" (phase `"review"`)
    - the wallet / issue / other-repository / URL-shape / check-again cases, moved from the old submit form
  - **removed:** "blocks a commit already submitted" (the contract has no SHA lock any more).

- [ ] **Step 2: Run `pnpm vitest run src/components/Submissions.test.tsx`.** Expected: FAIL.

- [ ] **Step 3: Implement** `Submissions.tsx` and `SubmitFix.tsx`.
  - Drop the draft-PR hint.
  - Step 2's instruction names the repository, the issue, the wallet and `formatDateTime(bounty.deadline)`.
  - The `TxStatus` success lines: "Commit locked as submission #n." and "Pull request sent for submission #n."

- [ ] **Step 4: Run the whole suite.** `pnpm test && pnpm typecheck && pnpm lint`. Expected: all pass, typecheck and lint clean. This includes `BountyPage.test.tsx`, which mocks `Submissions` and must be untouched.

### Task 4: Docs, then the real thing in the browser

**Files:**
- Modify: `docs/ARCHITECTURE.md`:
  - §4.5 (submissions);
  - §4.6 (copies: the earliest pre-registration is the original);
  - §5.2 sequence diagram (lock, push, send; `review(id, submissionId, score)`);
  - §6.2 interface and events;
  - §6.3.2 `/bounties/:id` row;
  - §6.3.4 (the PR check now ends with the commit check; no draft advice);
  - §9 (the two rows that named pre-registration as future work become current mitigations);
  - §11 (decision: pre-registration built 2026-11-20).
- Modify: `frontend/README.md` (the submit flow).

- [ ] **Step 1: Update the docs** to the built behaviour. Every Mermaid diagram must still parse (render them as on 2026-11-19).
- [ ] **Step 2: Browser check on a local chain.**
  - Setup: `pnpm hardhat node`; deploy with Ignition (`--build-profile default`, `ignition/parameters/localhost.json`); `node scripts/export-abi.ts`; open an issue-backed bounty and fill its 3 seats.
  - Drive it with the fake EIP-1193 wallet (Playwright `addInitScript` forwarding to 127.0.0.1:8545, account #6 as hunter).
  - Lock a commit, reload, and see step 2. Send a PR whose head is the locked commit. The row then shows `#1 … verified`, or `not checked` when GitHub has no such PR.
  - A second wallet locks the same commit: its row shows `copy of #1`.
- [ ] **Step 3: Final verification.** `pnpm test && pnpm typecheck && pnpm lint` in `frontend/`, and `pnpm hardhat test` in `contracts/`. Expected: all green, numbers reported.
