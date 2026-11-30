# Wallet history and header balance Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The profile's "Purchases" becomes a History of every purchase, every LINT spent in the app and every claim; the header shows the wallet's LINT balance next to the wallet buttons.

**Architecture:** `lib/history.ts` reads the wallet's events (the shop's purchases through the existing `fetchPurchases`, plus five bounty-manager events filtered by the indexed wallet), turns them into signed rows with amounts from the stored bounties, and marks burned stakes with the claims' dry run (`checkShare`). A thin `useHistory` hook feeds the profile table. `useTx` re-reads balances and the history after every confirmed transaction, and the header badge reads the shared balance query.

**Tech Stack:** React 19, wagmi + viem 2.57, @tanstack/react-query, vitest + Testing Library; the local chain already seeded with four ended bounties for the browser check.

**Spec:** `docs/superpowers/specs/2026-11-25-history-and-balance-design.md`

## Global Constraints

- pnpm only; no Solidity edits; test accounts user1, user2…; no commits (the author commits on request).
- Copy from the spec, verbatim: "History", "bought · paid X ETH", "created bounty #n · reward + fees locked", "stake · bounty #n, submission #m", " · burned", "claimed · bounty #n, " + "reward + stake" / "stake back" / "reviewer fee" / "owner refund", "no transactions yet · buy LINT in the shop", header "750 LINT".
- Amounts: "+2,550 LINT" for LINT received, "−50 LINT" (U+2212 minus) for LINT spent.
- The burn rule is never written in TypeScript: "burned" comes only from `checkShare` (lib/claims.ts).

## Review Focus

1. A wallet with several roles across bounties (owner of one, hunter and claimer on others) → every row present, each with its own label and sign → test in Task 1.
2. A stake whose share was claimed (or whose bounty isn't closed) → no "burned" note and no dry run asked → test in Task 1.
3. The node can't answer the burned dry run → the history still loads, without the note → test in Task 1.
4. The wallet switches → the badge and the history follow the new wallet → tests in Tasks 3 and 4.
5. Wrong network, or contracts not deployed on the chain → no badge (the profile keeps its existing message) → test in Task 3.

---

### Task 1: `lib/history.ts`

**Files:**
- Create: `frontend/src/lib/history.ts`
- Test: `frontend/src/lib/history.test.ts`

**Interfaces:**
- Consumes: `fetchPurchases`, `blockRanges`, `LOG_CHUNK_SIZE` (lib/purchases.ts); `checkShare` (lib/claims.ts); `BountyView` (lib/bounties.ts).
- Produces:
  - `type HistoryRow = { txHash: Hash; blockNumber: bigint; logIndex: number; timestamp: bigint; delta: bigint } & ({ kind: "bought"; eth: bigint } | { kind: "created"; bountyId: bigint } | { kind: "stake"; bountyId: bigint; submissionId: bigint; burned: boolean } | { kind: "claimed"; bountyId: bigint; what: "reward + stake" | "stake back" | "reviewer fee" | "owner refund" })`. `delta` is positive for LINT received and negative for LINT spent.
  - `fetchHistory(client: Pick<PublicClient, "getBlockNumber" | "getContractEvents" | "getLogs" | "getBlock" | "simulateContract">, p: { shop: Address; bountyManager: Address; account: Address; shopFromBlock: bigint; bountyManagerFromBlock: bigint; rate: bigint; bounties: readonly BountyView[]; chunkSize?: bigint }): Promise<HistoryRow[]>`, sorted newest first (block, then `logIndex`, both descending; purchases count as `logIndex` 0).

The rules:
- **bought:** from `fetchPurchases`; `delta = +tokens`, `eth` as given.
- **created:** `BountyCreated { owner: account }`; `delta = −(rewardLadder[3] + reviewerFee × reviewerSeats)`.
- **stake:** `SubmissionPreRegistered { hunter: account }`; `delta = −hunterStake`.
- **claimed:**
  - `SubmissionClaimed { hunter }`: "reward + stake" when its `submissionId` is the bounty's `winningSubmissionId`, else "stake back";
  - `ReviewerBountyClaimed { reviewer }`: "reviewer fee";
  - `OwnerBountyClaimed { owner }`;
  - in all three, `delta = +claimedAmount`.
- **Unknown bounty:** a row whose bounty isn't in `bounties` is left out.
- **burned:** only for a stake on a bounty in state 3 with no `SubmissionClaimed` for the same bounty and submission. Then `checkShare` decides (`status === "burned"`); if it throws, `burned` is false.
- **Timestamps:** one `getBlock` per distinct block of the bounty-manager events.

- [ ] **Step 1: Write the failing tests** (`history.test.ts`). The fake client answers `getLogs` per `event.name` and filters by block range. `getContractEvents` returns the purchases, `getBlock` gives timestamp `1_800_000_000n + blockNumber`, and `simulateContract` is per test. The fixture has a ladder of 1,000/2,500/5,000/10,000 LINT, a fee of 100, a stake of 50 and 3 seats; bounty 1 is closed with winner #1 at tier 2, bounty 3 is closed with no winner.
  - "lists purchases, bounties created, stakes and claims of the wallet, newest first, with signed amounts". USER2 bought 21,000 (block 3, 21 ETH), created bounty 3 (block 5), staked on bounty 1 as submission #2 (block 8), and claimed: the stake back on bounty 1 #2 (block 40), the owner refund on bounty 3 of 10,000 (block 41), and a reviewer fee of 100 on bounty 2 (block 42). Expect the kinds/deltas `[claimed reviewer fee +100, claimed owner refund +10,000, claimed stake back +50, stake −50 (burned false), created −10,300, bought +21,000]` and that `getLogs` was asked with `args: { owner: USER2 }`, `{ hunter: USER2 }`, `{ reviewer: USER2 }` (Review Focus 1).
  - "names a winner's claim reward + stake".
  - "orders two rows of one block by their position in it" (`logIndex`).
  - "marks a stake burned when the contract says so": no claim of it, bounty 1 closed, and `simulateContract` rejects with `SubmissionStakeBurned`, so `burned: true`.
  - "asks no dry run for a claimed stake, or for one on a bounty not closed" (Review Focus 2): `simulateContract` is not called.
  - "keeps the history when the burned check can't be asked" (Review Focus 3): `simulateContract` rejects with `HttpRequestError`, so the row has `burned: false` and nothing is thrown.
  - "leaves out a row whose bounty isn't known yet".

- [ ] **Step 2: Run `pnpm vitest run src/lib/history.test.ts`.** Expected: FAIL (no module).
- [ ] **Step 3: Implement** `fetchHistory` per the Interfaces and rules.
- [ ] **Step 4: Run the same command.** Expected: PASS.

### Task 2: Every confirmed transaction re-reads balances and the history

**Files:**
- Modify: `frontend/src/hooks/useTx.ts`, `frontend/src/hooks/useClaim.ts` (drop its own `["readContract"]` invalidation, now in `useTx`)
- Test: `frontend/src/hooks/useTx.test.tsx`; add a partial mock of `@tanstack/react-query` (`useQueryClient` returning `{ invalidateQueries: vi.fn() }`, the rest real) to `useJoinBounty.test.tsx`, `useCreateBounty.test.tsx`, `useSubmitFix.test.tsx`, `useAdminActions.test.tsx`, `useCloseBounty.test.tsx`

**Interfaces:**
- Produces: `useTx` calls `queryClient.invalidateQueries({ queryKey: ["readContract"] })` and `({ queryKey: ["history"] })` after a confirmed (success) receipt, before `onConfirmed`; nothing on a rejection, a revert or an unexpected receipt.

- [ ] **Step 1: Write the failing tests** in `useTx.test.tsx` (mock `useQueryClient` as above):
  - "re-reads every balance and the history once a transaction is confirmed";
  - "re-reads nothing when the transaction fails or is rejected".
- [ ] **Step 2: Run `pnpm vitest run src/hooks/useTx.test.tsx`.** Expected: FAIL.
- [ ] **Step 3: Implement**, add the partial mocks, and remove `["readContract"]` from `useClaim`'s own list. `useClaim.test.tsx` keeps passing, since its mocked client now receives it from `useTx`.
- [ ] **Step 4: Run `pnpm vitest run src/hooks`.** Expected: PASS.

### Task 3: The header's LINT balance

**Files:**
- Modify: `frontend/src/components/AppShell.tsx`, `frontend/src/components/AppShell.module.css`, `frontend/src/components/AppShell.test.tsx`

**Interfaces:**
- Consumes: `useReadChain`, `useTokenBalance(read, account)`.
- Produces: in the header's wallet area, left of `ConnectButton`, a link to `/profile` whose text is `${formatToken(balance)} LINT`. It appears only when `read.account` is set, `!read.isWrongNetwork`, `read.deployment` is defined and the balance is known.

- [ ] **Step 1: Write the failing tests** (mock `../hooks/useTokenBalance` and `../hooks/useReadChain`):
  - "shows the wallet's LINT balance next to the wallet, linking to the profile": "750 LINT", `href` `/profile`, `useTokenBalance` called with USER1;
  - "follows the wallet when it switches" (Review Focus 4);
  - "shows no balance without a wallet, on the wrong network, or where the contracts aren't deployed" (Review Focus 5);
  - "shows no balance while it is unknown".
- [ ] **Step 2: Run `pnpm vitest run src/components/AppShell.test.tsx`.** Expected: FAIL.
- [ ] **Step 3: Implement.** The badge is styled like RainbowKit's account button: the panel background, a border, `--balance` for the amount and `--radius`. `.wallet` becomes a flex row with a gap.
- [ ] **Step 4: Run the same command.** Expected: PASS.

### Task 4: History on the profile

**Files:**
- Create: `frontend/src/hooks/useHistory.ts`, a thin query over `fetchHistory` with key `["history", chainId, bountyManager, account, <bounty ids and states>]`, enabled once `rate` and `bounties` are known
- Delete: `frontend/src/hooks/usePurchases.ts` (its only user was the profile; `fetchPurchases` stays)
- Modify: `frontend/src/pages/ProfilePage.tsx`, `ProfilePage.module.css`, `ProfilePage.test.tsx`

**Interfaces:**
- Consumes: `HistoryRow` (Task 1); `useBounties`, `useShopReads` (`rate`), `txUrl`, `formatDateTime`, `formatToken`, `shortAddress`.
- Produces: `useHistory(read: ReadChain, bounties: readonly BountyView[] | undefined, rate: bigint | undefined): { rows?: HistoryRow[]; isLoading: boolean; isError: boolean }`.

The section:
- the heading "History" replaces "Purchases";
- a table with the columns date, what, LINT and proof;
- "what" uses the spec's sentences, and its bounty number links to `/bounties/:id`;
- "+" amounts use `.gain`, "−" amounts use `--muted`;
- states: "loading the history…", "Couldn't load the history. Try again later.", and the empty "no transactions yet · buy LINT in the shop" (with a link to `/shop`).

- [ ] **Step 1: Update `ProfilePage.test.tsx`.** Mock `useHistory` instead of `usePurchases`.
  - "lists every kind of row with its sentence, signed amount and proof": the six rows of Task 1's first test, plus a burned stake (" · burned") and a winner's claim; the Etherscan link on Sepolia.
  - "links each bounty number to its page"
  - "follows the wallet when it switches": `useHistory` is called with the new account (Review Focus 4).
  - Adapt the purchase-era cases (title, loading, error, empty with the shop link, balance) to the History, and keep the "To claim" ones.
- [ ] **Step 2: Run `pnpm vitest run src/pages/ProfilePage.test.tsx`.** Expected: FAIL.
- [ ] **Step 3: Implement** `useHistory` and the section, then delete `usePurchases.ts`.
- [ ] **Step 4: Run the whole suite:** `pnpm test && pnpm typecheck && pnpm exec oxlint`. Expected: all pass, typecheck and lint clean.

### Task 5: Docs, then the real thing in the browser

**Files:**
- Modify: `docs/ARCHITECTURE.md`:
  - the §6.3 `/profile` row: History instead of purchases;
  - the header badge, in the same table's shell or the §6.3 text where the header is described;
  - §9: a known limit, "LINT moved between wallets outside the app isn't in the history".
- Modify: `frontend/README.md`, wherever it mentions the profile's purchases.

- [ ] **Step 1: Update the docs.**
- [ ] **Step 2: Browser check** on the running seeded chain, with the fake wallet:
  - Account #2's profile lists: bought 42 ETH, created bounties 1–4, and no claims yet.
  - Claim bounty 3's owner refund from "To claim": a "claimed · bounty #3, owner refund +10,000" row appears, and the header badge rises by 10,000.
  - Account #8 shows "stake · bounty #1, submission #3 · burned".
  - Account #6, after claiming, shows "claimed · bounty #1, reward + stake +2,550".
- [ ] **Step 3: Final verification.** `pnpm test && pnpm typecheck && pnpm exec oxlint` in `frontend/`, and `pnpm hardhat test` in `contracts/`. Expected: all green, numbers reported.
