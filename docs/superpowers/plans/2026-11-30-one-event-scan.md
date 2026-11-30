# One shared event scan Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every page reads contract events through one shared, incremental `eth_getLogs` scan per 10,000-block slice, with dates from `blockTimestamp`.

**Architecture:** `scanEvents` (lib) + `useEvents` (hook, React Query cache) produce an `EventScan`; the old fetchers become pure functions of it; only contract dry runs still call the node.

**Tech Stack:** React 19, wagmi 2 / viem 2.57.16, TanStack Query, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-30-one-event-scan-design.md`

## Global Constraints

- One RPC (Infura on Sepolia); no new dependency.
- `LOG_CHUNK_SIZE = 10_000n` (Infura: "range … exceeds limit of 10000").
- Hook names and return shapes unchanged (page/component tests mock them).
- pnpm only. Test accounts are `USER1`, `USER2`…
- Commands run in `frontend/`: `pnpm test`, `pnpm typecheck`, `pnpm lint`, `pnpm build`.

## Review Focus

1. A local node that sends no `blockTimestamp` → dates still right (one `getBlock` per block).
2. A refresh with no new event → no dry run re-runs, no re-render churn.
3. A bounty just created → appears once the scan catches up (BountyPage waits on `isFetching`).
4. Events of both contracts in one slice → each decoded with its own ABI (both have `OwnershipTransferred`).
5. A failed scan keeps the previous cached scan (no partial append).

---

### Task 1: `scanEvents` and `useEvents`

**Files:** Create `src/lib/events.ts`, `src/lib/events.test.ts`, `src/hooks/useEvents.ts`; modify `src/lib/purchases.ts` (`blockRanges`, `LOG_CHUNK_SIZE` move to events), `src/lib/purchases.test.ts` (blockRanges tests move), `src/hooks/useTx.ts` (invalidate `["events"]`).

**Produces:**
```ts
export type Timed<T> = T & { timestamp: bigint };
export type ShopEvent = Timed<…decoded log of shopAbi…>;
export type BountyManagerEvent = Timed<…decoded log of bountyManagerAbi…>;
export type EventScan = { toBlock: bigint; shop: ShopEvent[]; bountyManager: BountyManagerEvent[] };
export function scanEvents(client: Pick<PublicClient, "getBlockNumber" | "getLogs" | "getBlock">,
  p: { shop: Address; bountyManager: Address; fromBlock: bigint; previous?: EventScan; chunkSize?: bigint }): Promise<EventScan>;
export function eventsNamed<N extends BountyManagerEvent["eventName"]>(events: readonly BountyManagerEvent[], name: N): Extract<BountyManagerEvent, { eventName: N }>[];
export function useEvents(read: ReadChain): { scan?: EventScan; isLoading: boolean; isFetching: boolean; isError: boolean; refetch: () => void };
```

- [ ] Tests (fake client, real encoded logs via `encodeEventTopics`/`encodeAbiParameters`):
  one `getLogs` per slice with `address: [shop, bountyManager]` up to a fresh block number;
  each contract's logs decoded with its own ABI, oldest first; timestamps from `blockTimestamp`
  with no `getBlock`; one `getBlock` per block when `blockTimestamp` is missing; with `previous`,
  scans from `previous.toBlock + 1n` and appends; nothing new → same events, `toBlock` advanced.
- [ ] Run, watch fail; implement; run, pass. Commit `perf(frontend): one shared event scan`.

### Task 2: Bounties, reviewers, submissions from the scan

**Files:** `src/lib/{bounties,reviewers,submissions}.ts` + tests; hooks `useBounties`, `useReviewers`, `useBountyReviewers`, `useSubmissions`.

**Produces:** `bountyCreations(scan): Map<bigint, BountyCreation>`, `reviewerPool(scan): Address[]`, `bountyReviewers(scan, bountyId): Address[]`, `submissionsOf(scan, bountyId): SubmissionView[]`. Removes `fetchBountyCreations`, `fetchReviewers`, `fetchBountyReviewers`, `fetchSubmissions`.

- [ ] Port the existing behaviour tests (ordering, re-added reviewer last, added twice once, joins in order, pre-registration merged with its pull request by id) to scan fixtures; watch fail; implement; pass.
- [ ] Hooks derive with `useMemo` from `useEvents`; `useBounties` joins its on-chain query with the scan; `refetch` refetches both without cancelling an in-flight scan. Commit.

### Task 3: Purchases, shares, claims, history from the scan

**Files:** `src/lib/{purchases,claims,history}.ts` + tests; hooks `useMyShares`, `useShare`, `useHistory`.

**Produces:** `purchasesOf(scan, buyer, rate): Purchase[]`, `mySharesOf(scan, account): Map<bigint, Share>`, `pastClaim(scan, { account, bountyId, share }): PastClaim | undefined`, `claimableShares(client: Pick<PublicClient,"simulateContract">, { scan, bountyManager, account, bounties })`, `fetchHistory(client: Pick<PublicClient,"simulateContract">, { scan, bountyManager, account, rate, bounties })`. Removes `fetchPurchases`, `fetchMyShares`, `fetchClaim`, `readShare`.

- [ ] Port the existing tests (purchases newest first; shares from the three roles; past claim per role by its own wallet field; claimable only when the dry run passes, ended bounties only; history rows, winner naming, same-block order, burned check rules, unknown bounty left out) to scan fixtures; watch fail; implement; pass.
- [ ] Hooks: dry-run queries keyed on the event count; `useShare` view = dry run + `pastClaim` from the scan. Commit.

### Task 4: Verify

- [ ] `pnpm lint && pnpm typecheck && pnpm test && pnpm build`.
- [ ] Count RPC calls on `/profile` (fake wallet, Playwright) against Sepolia with a local build; expect ~5–6 calls, no 429.
- [ ] Docs: ARCHITECTURE (frontend data reads) if it describes per-section scans. Commit.
