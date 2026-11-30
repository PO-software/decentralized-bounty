# Bounty pages Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the "coming soon" home page with a public bounty list (state filter), add a page per bounty and a wallet-only create page, all against today's `BountyManager`.

**Architecture:** Pure logic (issue URL parsing, GitHub check, phase and time rules, ladder and deadline validation, event joining) lives in `src/lib/` with unit tests. Hooks in `src/hooks/` do the I/O (wagmi, TanStack Query, `fetch`) and stay thin; pages mock them in component tests. Transactions go through the existing `useTx` + `TxStatus`.

**Tech Stack:** React 19, TypeScript 7, Vite 8, wagmi 2.19.5 (+ `wagmi/actions`), viem 2, TanStack Query 5, React Router 8, Vitest 5 + React Testing Library + jsdom, oxlint.

**Spec:** `docs/superpowers/specs/2026-11-10-bounty-pages-design.md` (parent: `docs/ARCHITECTURE.md` §6.3). Read it before starting.

## Global Constraints

- Claude writes no Solidity: never edit `contracts/contracts/*.sol`. The contract is a fixed input (spec §4).
- Contract reads: `bountyCount()` → `bigint`; `getBounty(id)` → `{ state: number, bestScore: number, currentWinner: Address, owner: Address, rewardLadder: readonly [bigint, bigint, bigint, bigint], deadline: bigint }`, reverts `BountyNotFound` for 0 / unknown ids; `minDelayForReviewersRegistration()` and `minDelayForOpenBounty()` → `number` (uint24 seconds; convert with `BigInt`). `BountyState`: 0 ReviewersRegistration, 1 Open, 2 Closed, 3 Cancelled.
- Contract write: `createBounty(issueUrl: string, rewardLadder: readonly [bigint×4], delay: bigint)`; event `BountyCreated(address indexed owner, uint256 indexed id, string issueUrl)`. It takes no LINT: no approve step, no balance check, never say the reward is locked.
- Event reads start at `deployment.bountyManagerDeployBlock`, in `LOG_CHUNK_SIZE` chunks (`blockRanges` from `src/lib/purchases.ts`), up to `getBlockNumber({ cacheTime: 0 })`.
- Routes: `/` list (public), `/bounties/new` (inside `RequireWallet`), `/bounties/:id` (public). `new` must be matched before `:id`. No wallet address in any URL.
- GitHub: `GET https://api.github.com/repos/{owner}/{repo}/issues/{number}`, no token, `Accept: application/vnd.github+json`. Cache per issue for the session (`staleTime: Infinity`, `retry: false`).
- Phase labels (exact): `reviewers join`, `open`, `ended`, `closed`, `cancelled`. Filter values in the URL: `?state=reviewers-join|open|ended|closed|cancelled`; anything else means all.
- Fixed copy (spec §3): `bounties · N`, `create a bounty`, `all`, `up to {X} LINT`, `reviewers join until {day}`, `{N} days left`, `ended {day}`, `no bounties yet`, `create the first one`, `no {label} bounties`, `show all`, `loading bounties…`, `Couldn't load the bounties. Try again later.`, `The contracts aren't deployed on {chain} yet.`, `Bounty #{id} doesn't exist.`, `ended {date}, waiting to be closed`, `✓ {title} · open issue`, `No issue at this address.`, `This issue is closed.`, `Couldn't check the issue on GitHub (limit of 60 checks per hour). You can still create the bounty.`, `Tier 1 must be above 0`, `Tier {n} must be above tier {n-1}`, `you have {X} LINT`, `The deadline must be after {date} (at least {N} weeks from now).`, button `create bounty`.
- Reuse the shop slice's look, `formatToken`, `formatDateTime`, `RequireWallet`, `useReadChain`, `TxStatus`, `describeTxError`. Status in `role="status"`, errors `role="alert"`. Works at 360 px.
- oxlint `only-export-components`: component files export only components.
- Tests: Vitest + RTL; test accounts are `USER1`, `USER2`… (never alice/bob); hardhat chain id 31337.

## Review Focus

1. GitHub rate-limits the list (60/h): rows must still render, titled `owner/repo#n` → Task 6 `falls back to owner/repo#n when GitHub can't be reached`.
2. Issue URLs pasted with `www.`, `http://`, a trailing `/`, `?…` or `#…`: accepted and normalized; other GitHub pages (`/pull/3`, repo root) refused → Task 1 table test.
3. The user picks a valid deadline, then leaves the page open past the minimum: the click must not send a delay the contract rejects → Task 8 `blocks the create button once the chosen deadline falls below the minimum`.
4. Hand-typed ids `/bounties/0`, `/bounties/abc`, `/bounties/1e3`, `/bounties/99`: "doesn't exist", no crash → Task 7 table test.
5. Unknown filter in the URL (`/?state=foo`): show all, no empty page → Task 6 `treats an unknown state filter as all`.

---

### Task 0: Commit the work already done

**Files:** none created. Commits the uncommitted work on `feat/frontend-shop` (the untracked `contracts/` folder is the author's: never add it).

- [ ] **Step 1: Verify** — `cd frontend && npm test && npm run typecheck && npm run lint` and `node --test scripts/` from the root: all pass.
- [ ] **Step 2: Commit in three commits**

```bash
git add docs/ARCHITECTURE.md README.md docs/superpowers/specs/2026-11-08-shop-page-design.md
git commit -m "docs: KeeperHub closer, TokenPurchased, burnable LINT"
git add .prettierrc.json scripts/ frontend/
git commit -m "feat(frontend): admin page (reviewers, shop withdrawal); export bounty manager deploy block"
git add docs/superpowers/specs/2026-11-10-bounty-pages-design.md docs/superpowers/plans/2026-11-10-bounty-pages.md
git commit -m "docs: bounty pages design and plan"
```

### Task 1: Issue URL parsing and the GitHub check

**Files:**
- Create: `frontend/src/lib/issueUrl.ts`, `frontend/src/lib/issueUrl.test.ts`, `frontend/src/lib/github.ts`, `frontend/src/lib/github.test.ts`

**Interfaces:**
- Produces: `type IssueRef = { owner: string; repo: string; number: number; url: string }` (`url` normalized to `https://github.com/{owner}/{repo}/issues/{number}`); `parseIssueUrl(input: string): IssueRef | undefined`; `issueLabel(ref: IssueRef): string` → `"owner/repo#12"`.
- Produces: `type IssueCheck = { status: "open" | "closed"; title: string } | { status: "not-found" } | { status: "unreachable" }`; `fetchIssue(ref: IssueRef, fetchFn: typeof fetch = fetch): Promise<IssueCheck>`.

- [ ] **Step 1: Write the failing tests**
  - `parseIssueUrl` table (`it.each`), input → expected `url` or `undefined`:
    - `https://github.com/PO-software/decentralized-bounty/issues/12` → same, owner `PO-software`, repo `decentralized-bounty`, number `12`
    - `  https://www.github.com/a/b/issues/7/  `, `http://github.com/a/b/issues/7`, `https://github.com/a/b/issues/7?x=1`, `https://github.com/a/b/issues/7#issuecomment-1` → `https://github.com/a/b/issues/7`
    - `https://github.com/a/b/pull/7`, `https://github.com/a/b`, `https://gitlab.com/a/b/issues/7`, `https://github.com/a/b/issues/0`, `https://github.com/a/b/issues/x`, `""` → `undefined`
  - `issueLabel` → `"a/b#7"`.
  - `fetchIssue` with a fake `fetchFn` (assert it was called with `https://api.github.com/repos/a/b/issues/7`):
    - 200 `{ title: "T", state: "open" }` → `{ status: "open", title: "T" }`; `state: "closed"` → `closed`
    - 200 with a `pull_request` field → `not-found`; 404 → `not-found`
    - 403, 429, and a rejected promise (network error) → `unreachable`
- [ ] **Step 2: Run** `npx vitest run src/lib/issueUrl.test.ts src/lib/github.test.ts` → FAIL (modules missing).
- [ ] **Step 3: Implement** both files. One regex on the trimmed input: optional `http(s)://`, optional `www.`, `github.com/{owner}/{repo}/issues/{n}` with `n ≥ 1`, then optional `/`, `?…`, `#…`. Owner/repo keep their case.
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(frontend): parse GitHub issue URLs and check issues on GitHub"`

### Task 2: Phase, time and deadline rules

**Files:**
- Create: `frontend/src/lib/bountyPhase.ts`, `frontend/src/lib/bountyPhase.test.ts`, `frontend/src/lib/deadline.ts`, `frontend/src/lib/deadline.test.ts`
- Modify: `frontend/src/lib/format.ts`, `frontend/src/lib/format.test.ts`

**Interfaces:**
- Produces (`bountyPhase.ts`): `type BountyPhase = "reviewers-join" | "open" | "ended" | "closed" | "cancelled"`; `PHASES: readonly BountyPhase[]` (that order); `PHASE_LABELS: Record<BountyPhase, string>`; `registrationEnd(createdAt: bigint, registrationDelay: bigint): bigint`; `bountyPhase(b: { state: number; createdAt: bigint; deadline: bigint }, registrationDelay: bigint, now: bigint): BountyPhase`; `isBountyPhase(value: string | null): value is BountyPhase`.
- Produces (`format.ts`): `formatDay(seconds: bigint): string` → `"Dec 8"`; `timeLeft(seconds: bigint): string` → `"41 days"`, `"5 hours"`, `"12 minutes"`.
- Produces (`deadline.ts`): `MIN_DEADLINE_MARGIN = 600n`; `minDeadline(now: bigint, registrationDelay: bigint, openDelay: bigint): bigint`; `parseDeadlineInput(value: string): bigint | undefined` (a `datetime-local` value, viewer's time zone → unix seconds); `toDateTimeLocal(seconds: bigint): string` (for the input's `min`).

- [ ] **Step 1: Write the failing tests**
  - `bountyPhase` with `createdAt 1000n`, delay `100n`, deadline `5000n`: state 2 → `closed` and 3 → `cancelled` at any time (also before 1100); state 0 at now `1099n` → `reviewers-join`, at `1100n` → `open`, at `4999n` → `open`, at `5000n` → `ended`; state 1 at `1050n` → `open`.
  - `isBountyPhase("open")` true; `"foo"`, `null`, `"all"` false.
  - `formatDay(BigInt(Date.UTC(2026, 11, 8, 12) / 1000))` → `"Dec 8"` (noon UTC is Dec 8 in every time zone from UTC−11 to UTC+11, so the test doesn't depend on the machine's zone).
  - `timeLeft`: `41n*86400n + 5n` → `"41 days"`; `2n*86400n` → `"2 days"`; `86400n + 3600n` → `"25 hours"`; `2n*3600n` → `"2 hours"`; `59n` → `"1 minute"`; `120n` → `"2 minutes"`.
  - `minDeadline(1000n, 100n, 200n)` → `1900n`.
  - `parseDeadlineInput("2027-01-19T16:40")` round-trips through `toDateTimeLocal` to `"2027-01-19T16:40"`; `""` and `"nope"` → `undefined`.
- [ ] **Step 2: Run** `npx vitest run src/lib/bountyPhase.test.ts src/lib/deadline.test.ts src/lib/format.test.ts` → FAIL.
- [ ] **Step 3: Implement.** `bountyPhase` order: Closed, Cancelled, then (`state !== 1` and `now < registrationEnd`) → reviewers-join, then `now < deadline` → open, else ended. `timeLeft`: ≥ 2 days → days, ≥ 2 hours → hours, else minutes (at least 1, singular for 1). `formatDay` uses `Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" })`.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(frontend): bounty phases, time left and deadline rules"`

### Task 3: Reward ladder validation (and a token-neutral amount parser)

**Files:**
- Modify: `frontend/src/lib/amount.ts` (rename `parseEthInput` → `parseAmountInput`, `AmountResult.wei` → `units`), `frontend/src/lib/amount.test.ts`, `frontend/src/pages/ShopPage.tsx`
- Create: `frontend/src/lib/ladder.ts`, `frontend/src/lib/ladder.test.ts`

**Interfaces:**
- Produces: `parseAmountInput(input: string): AmountResult` (`{ ok: true; units: bigint } | { ok: false; reason: … }`, same rules as before).
- Produces: `type Ladder = readonly [bigint, bigint, bigint, bigint]`; `type LadderResult = { ok: true; tiers: Ladder } | { ok: false; errors: readonly [string?, string?, string?, string?] }`; `validateLadder(inputs: readonly [string, string, string, string]): LadderResult`.

- [ ] **Step 1: Write the failing tests** (`ladder.test.ts`)
  - `["100","200","300","400"]` → ok, tiers `100n…400n × 10n**18n`; `["0,5","1","1.5","2"]` → ok.
  - `["0","200","300","400"]` → errors[0] `"Tier 1 must be above 0"`.
  - `["100","100","300","400"]` → errors[1] `"Tier 2 must be above tier 1"`; `["100","200","150","400"]` → errors[2] `"Tier 3 must be above tier 2"`.
  - `["100","","",""]` → not ok, no message on empty fields (errors all `undefined`).
  - `["abc","200","300","400"]` → errors[0] `"Enter a number, like 0.5"`; a 19-decimal value → `"LINT has at most 18 decimals"`.
  - Existing `amount.test.ts` cases still pass under the new name.
- [ ] **Step 2: Run** `npx vitest run src/lib` → FAIL.
- [ ] **Step 3: Implement** the rename (ShopPage keeps its ETH wording) and `validateLadder`: a tier is compared with the previous one only when both parse; a zero in tiers 2–4 gets the `above tier n−1` message (tier 1 is the only one with `above 0`).
- [ ] **Step 4: Run** `npx vitest run && npm run typecheck` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(frontend): validate reward ladders; token-neutral amount parser"`

### Task 4: Reading the bounties

**Files:**
- Create: `frontend/src/lib/bounties.ts`, `frontend/src/lib/bounties.test.ts`, `frontend/src/hooks/useBounties.ts`, `frontend/src/hooks/useBountyDelays.ts`, `frontend/src/hooks/useChainNow.ts`

**Interfaces:**
- Consumes: `Ladder` (Task 3), `blockRanges` and `LOG_CHUNK_SIZE` (`src/lib/purchases.ts`), `getDeployment(...).bountyManagerDeployBlock`.
- Produces (`bounties.ts`): `type BountyCreation = { id: bigint; owner: Address; issueUrl: string; createdAt: bigint }`; `type OnchainBounty = { state: number; owner: Address; rewardLadder: Ladder; deadline: bigint }`; `type BountyView = OnchainBounty & { id: bigint; issueUrl: string; createdAt: bigint }`; `type BountiesClient = Pick<PublicClient, "getBlockNumber" | "getContractEvents" | "getBlock">`; `fetchBountyCreations(client, p: { bountyManager: Address; fromBlock: bigint; chunkSize?: bigint }): Promise<Map<bigint, BountyCreation>>`; `joinBounties(onchain: readonly OnchainBounty[], creations: Map<bigint, BountyCreation>): BountyView[]` (`onchain[i]` is id `i + 1`; newest first; a bounty without its event is skipped).
- Produces (hooks): `useBounties(read: ReadChain): { bounties?: BountyView[]; isLoading: boolean; isError: boolean; refetch: () => void }` (query key `["bounties", chainId, bountyManager]`; reads `bountyCount`, then `readContracts` from `wagmi/actions` with `allowFailure: false` for `getBounty(1..n)`, then `fetchBountyCreations`, then `joinBounties`); `useBountyDelays(read): { registrationDelay?: bigint; openDelay?: bigint }`; `useChainNow(read): bigint` (max of `Date.now()/1000` and the latest block timestamp via `useBlock({ chainId, query: { refetchInterval: 60_000 } })`, re-rendering every 60 s).

- [ ] **Step 1: Write the failing tests** (`bounties.test.ts`, fake client like `reviewers.test.ts`)
  - `fetchBountyCreations` reads `BountyCreated` events of the bounty manager in chunks from the deploy block (3 calls for 1…25 000 with chunk 10 000), asks `getBlockNumber({ cacheTime: 0 })`, and maps id → `{ owner, issueUrl, createdAt }` with `createdAt` = its block's timestamp; one `getBlock` per distinct block.
  - `joinBounties`: two on-chain bounties + both events → ids `[2n, 1n]` with their URLs and dates; a bounty whose event is missing is left out.
- [ ] **Step 2: Run** `npx vitest run src/lib/bounties.test.ts` → FAIL.
- [ ] **Step 3: Implement** `bounties.ts` and the three hooks (hooks are thin wiring, covered by the page tests through mocks).
- [ ] **Step 4: Run** `npx vitest run && npm run typecheck` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(frontend): read bounties from getBounty and BountyCreated"`

### Task 5: Creating a bounty (transaction hook and errors)

**Files:**
- Modify: `frontend/src/hooks/useTx.ts`, `frontend/src/hooks/useTx.test.tsx`, `frontend/src/hooks/useAdminActions.ts`, `frontend/src/lib/errors.ts`, `frontend/src/lib/errors.test.ts`
- Create: `frontend/src/hooks/useCreateBounty.ts`, `frontend/src/hooks/useCreateBounty.test.tsx`

**Interfaces:**
- Changes: `useTx<T>(read).run(send: () => Promise<Hash>, toResult: (receipt: TransactionReceipt) => T, onConfirmed?: (result: T) => void): Promise<void>` — the result is built from the successful receipt and passed to `onConfirmed`. `useAdminActions` passes `() => ({ … })`.
- Produces: `useCreateBounty(read: ReadChain): { state: TxState<{ id: bigint }>; create(p: { issueUrl: string; tiers: Ladder; delay: bigint }, onCreated: (id: bigint) => void): Promise<void>; reset(): void }` — `id` from the receipt's `BountyCreated` whose `owner` is the account; no such event → error state "The transaction was replaced or cancelled. No bounty was created."
- Errors (`describeTxError`): `IssueUrlRequired` → `"Enter the GitHub issue's address."`; `MalformedRewardLadder` → `"Each reward tier must be above 0 and above the previous one."`; `DeadlineTooShort` → `"The deadline is too close: pick a later date."`; `BountyNotFound` → `"This bounty doesn't exist."`.

- [ ] **Step 1: Write the failing tests**
  - `useTx`: `onConfirmed` receives the value `toResult(receipt)` returned; existing cases updated to the new signature.
  - `useCreateBounty`: `writeContractAsync` called with `{ address: bountyManager, abi: bountyManagerAbi, functionName: "createBounty", args: [url, tiers, delay], chainId: 31337 }`; a receipt carrying `BountyCreated(USER1, 7n, url)` (built with `encodeEventTopics` / `encodeAbiParameters`, as in `useBuyTokens.test.tsx`) → state `success` with `result { id: 7n }` and `onCreated(7n)`; a receipt with only another owner's event → the "replaced or cancelled" error.
  - `describeTxError`: the four new errors.
- [ ] **Step 2: Run** `npx vitest run src/hooks src/lib/errors.test.ts` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx vitest run && npm run typecheck` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(frontend): create bounties; useTx builds results from the receipt"`

### Task 6: Bounty list page with the state filter

**Files:**
- Create: `frontend/src/hooks/useIssue.ts`, `frontend/src/components/PhaseBadge.tsx`, `frontend/src/components/PhaseBadge.module.css`, `frontend/src/components/IssueTitle.tsx`, `frontend/src/pages/BountyListPage.tsx`, `frontend/src/pages/BountyListPage.module.css`, `frontend/src/pages/BountyListPage.test.tsx`
- Modify: `frontend/src/router.tsx` (index → `BountyListPage`), `frontend/src/components/AppShell.test.tsx` (unknown paths now land on the list), delete `frontend/src/pages/ComingSoonPage.tsx`

**Interfaces:**
- Consumes: `useBounties`, `useBountyDelays`, `useChainNow` (Task 4), `bountyPhase`, `PHASES`, `PHASE_LABELS`, `registrationEnd`, `isBountyPhase` (Task 2), `formatDay`, `timeLeft`, `parseIssueUrl`, `issueLabel` (Task 1).
- Produces: `useIssue(url?: string): { ref?: IssueRef; check?: IssueCheck; isChecking: boolean }` (query key `["github-issue", url]`); `<PhaseBadge phase={BountyPhase} />`; `<IssueTitle url={string} />` (title when the check gives one, else `issueLabel`, else the raw URL).

- [ ] **Step 1: Write the failing tests** (`BountyListPage.test.tsx`; mock `useReadChain`, `useBounties`, `useBountyDelays`, `useChainNow`, `useIssue`; render inside a `MemoryRouter` at `/` or `/?state=…`). Fixture: 3 bounties (ids 3, 2, 1) in phases open, reviewers join, ended; delays `registrationDelay` 4 weeks.
  - `lists the bounties newest first, each linking to its page` (`#3` row links to `/bounties/3`).
  - `shows the title, state badge, repo, max reward and timing of each bounty` — `up to 400 LINT`, `41 days left`, `reviewers join until Dec 8`, `ended Jan 19`.
  - `falls back to owner/repo#n when GitHub can't be reached` (`useIssue` → `{ check: { status: "unreachable" } }`).
  - `filters by state from the URL and counts each state` — at `/?state=open` only `#3` shows; the radio `open (1)` is checked; clicking `all (3)` shows all three and drops `state` from the URL.
  - `treats an unknown state filter as all` (`/?state=foo`).
  - `says when there are no bounties yet, with a link to create the first one` (`/bounties/new`); `says when no bounty matches the filter, with a way to show all`.
  - `says while the bounties load`; `says when the bounties can't be loaded` (`role="alert"`); `says when the contracts aren't deployed`.
  - `always offers to create a bounty` → link `create a bounty` to `/bounties/new`.
- [ ] **Step 2: Run** `npx vitest run src/pages/BountyListPage.test.tsx` → FAIL.
- [ ] **Step 3: Implement.** The filter is a `<fieldset>` of radio inputs (`all (N)` then each phase with its count), state read and written with `useSearchParams`. Row timing per phase: reviewers-join → `reviewers join until {formatDay(registrationEnd)}`; open → `{timeLeft(deadline − now)} left`; ended → `ended {formatDay(deadline)}`; closed/cancelled → nothing.
- [ ] **Step 4: Run** `npx vitest run && npm run typecheck && npm run lint` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(frontend): bounty list with a state filter on the home page"`

### Task 7: Bounty page

**Files:**
- Create: `frontend/src/components/BountyTimeline.tsx`, `frontend/src/components/BountyTimeline.module.css`, `frontend/src/pages/BountyPage.tsx`, `frontend/src/pages/BountyPage.module.css`, `frontend/src/pages/BountyPage.test.tsx`
- Modify: `frontend/src/router.tsx` (`bounties/:id`, public)

**Interfaces:**
- Consumes: as Task 6.
- Produces: `<BountyTimeline createdAt registrationEnd deadline now />` — two-part bar with a "now" marker (`aria-hidden`), and text: `reviewers join until {formatDateTime(registrationEnd)}`, `deadline {formatDateTime(deadline)}`, plus `{timeLeft} left` for the current phase or `ended {formatDateTime(deadline)}, waiting to be closed` once past. Reused by Task 8's preview.

- [ ] **Step 1: Write the failing tests** (mock the same hooks; render at `/bounties/:id` with `MemoryRouter` + `Routes`)
  - `shows everything about the bounty` — `#3`, the title, the `open` badge, a link to the issue URL, the owner address, the creation date, the 4 tiers `100 LINT … 400 LINT` with `tier 4 · max`, the two timeline dates and `41 days left`.
  - `says an ended bounty waits to be closed`.
  - table `it.each(["0", "abc", "1e3", "99"])` → `Bounty #{id} doesn't exist.` and a link back to `/`.
  - `says while the bounty loads`.
- [ ] **Step 2: Run** `npx vitest run src/pages/BountyPage.test.tsx` → FAIL.
- [ ] **Step 3: Implement.** The id param must match `/^[1-9]\d*$/`; the bounty is looked up in `useBounties().bounties`.
- [ ] **Step 4: Run** `npx vitest run && npm run typecheck && npm run lint` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(frontend): a page per bounty with its rewards and timeline"`

### Task 8: Create page

**Files:**
- Create: `frontend/src/pages/CreateBountyPage.tsx`, `frontend/src/pages/CreateBountyPage.module.css`, `frontend/src/pages/CreateBountyPage.test.tsx`
- Modify: `frontend/src/router.tsx` (`bounties/new` inside `RequireWallet`, declared before `bounties/:id`), `frontend/src/components/AppShell.test.tsx` (`/bounties/new` asks to connect)

**Interfaces:**
- Consumes: `useIssue` (Task 6), `validateLadder` (Task 3), `minDeadline`, `parseDeadlineInput`, `toDateTimeLocal`, `MIN_DEADLINE_MARGIN` (Task 2), `useBountyDelays`, `useChainNow` (Task 4), `useCreateBounty` (Task 5), `useTokenBalance`, `BountyTimeline`, `TxStatus`; `useNavigate` to `/bounties/{id}` on success.

- [ ] **Step 1: Write the failing tests** (mock `useReadChain`, `useIssue`, `useBountyDelays` (4 weeks each), `useChainNow`, `useCreateBounty`, `useTokenBalance`; `MemoryRouter`)
  - `creates the bounty with the issue, the four tiers and the delay to the chosen deadline` → `create` called with `{ issueUrl: normalized url, tiers: [100…400 ×1e18], delay: deadline − now }`.
  - `shows the issue title once GitHub finds it open`; `blocks an issue that doesn't exist`; `blocks a closed issue`; `warns but allows when GitHub can't be reached`.
  - `shows the field's message for a bad tier` (`Tier 3 must be above tier 2`) and keeps the button disabled.
  - `refuses a deadline before the minimum` → `The deadline must be after {date} (at least 8 weeks from now).`; the input's `min` equals `toDateTimeLocal(minDeadline(...))`.
  - `blocks the create button once the chosen deadline falls below the minimum` (rerender with a later `useChainNow`).
  - `shows the timeline preview for a valid deadline`; `shows the LINT balance for information only` (`you have 1,000 LINT`, button enabled even with 0 balance).
  - `goes to the new bounty's page once created` (the `onCreated` callback passed to `create` → route `/bounties/7`).
  - `on another network, offers to switch instead of creating`.
- [ ] **Step 2: Run** `npx vitest run src/pages/CreateBountyPage.test.tsx` → FAIL.
- [ ] **Step 3: Implement.** Re-check `deadline − now ≥ registrationDelay + openDelay` at the click; the button is disabled while `useIssue` is checking, on `not-found`/`closed`, on any ladder error, or while a transaction is pending.
- [ ] **Step 4: Run** `npx vitest run && npm run typecheck && npm run lint && npm run build` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(frontend): create a bounty with a GitHub-checked issue and a deadline date"`

### Task 9: Docs and a check in the real app

**Files:**
- Modify: `frontend/README.md` (pages list; how to see phases locally by fast-forwarding the chain), `docs/ARCHITECTURE.md` §6.3.2 (routes as built; filter by state; no sort yet)

- [ ] **Step 1: Run the app** — `npx hardhat node` (contracts), deploy with `--reset --parameters ignition/parameters/localhost.json`, `node scripts/export-abi.ts`, `npm run dev`.
- [ ] **Step 2: Check in the browser** (injected test wallet as in the admin check): create a bounty for a real public issue → lands on `/bounties/1` with the title from GitHub; the list shows it under `reviewers join`; fast-forward the chain 4 weeks + 1 h (`evm_increaseTime` + `evm_mine`) → after the minute refresh it shows `open`; filter by `open`; `/bounties/99` says it doesn't exist.
- [ ] **Step 3: Update the two docs** with what was built.
- [ ] **Step 4: Run** the full suite once more: `npm test && npm run typecheck && npm run lint && npm run build` and `node --test scripts/`.
- [ ] **Step 5: Commit** — `git commit -m "docs: bounty pages in the README and architecture"`
