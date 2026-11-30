# One shared event scan — design

**Date:** 2026-11-30 · **Approved by the author in conversation** ("go ahead"; "i don't want two rpc").

## Why

The live site (Infura free plan: 500 credits/s, `eth_getLogs` = 255 credits, a scan capped at
10,000 blocks) answers `/profile` with `429 Too Many Requests`. Measured on production: 34 RPC
calls, 14 refused. The page runs 10 separate `eth_getLogs` per 10,000-block slice since the
deploy (bounty creations; "to claim" ×3; purchases; history ×5), several of them duplicates,
plus one `eth_getBlock` per event block just for dates, and 4 block-number reads. Sepolia adds
~7,200 blocks a day, so by the hand-in (12 Dec) that is ~9 slices: ~90 scans, ~23,000 credits,
~45 s per profile load. The bounty page has the same pattern (reviewers, submissions, shares).

## Goals

- Every page reads the contracts' events with **one** scan per slice, shared by every section.
- No `eth_getBlock` for dates: Infura sends `blockTimestamp` with each log (checked on Sepolia).
- A refresh scans only the blocks added since the last scan.
- Pages behave exactly as before (same data, same states); hook return shapes unchanged.

## Non-goals / anti-goals

- No second RPC provider (author: "i don't want two rpc").
- No indexer, no backend, no contract change.
- No change to what the pages show.

## Approaches considered

1. **Fallback RPC** (Infura → public endpoint): rejected by the author.
2. **Cut duplicates inside each fetcher** (derive "created by me" from the bounty list, share the
   pre-registration scan): ~10 → 6 scans per slice; still grows with time. Not enough.
3. **One shared scan (chosen):** one `eth_getLogs` per slice over both addresses (Shop and
   BountyManager), no event filter; the result is cached by React Query and every section
   filters it in memory. ~10 → 1 scan per slice; refreshes are incremental.

## Design

- `lib/events.ts`: `scanEvents(client, { shop, bountyManager, fromBlock, previous? })` →
  `EventScan { toBlock, shop: ShopEvent[], bountyManager: BountyManagerEvent[] }`, each event
  decoded with its own contract's ABI and carrying `timestamp` (from `blockTimestamp`; one
  `getBlock` per block only when a node doesn't send it, e.g. a local node). One fresh block
  number per scan. With `previous`, it scans from `previous.toBlock + 1` and appends.
  `blockRanges` / `LOG_CHUNK_SIZE` (10,000, Infura's cap) move here.
- `hooks/useEvents.ts`: one React Query entry per chain and deployment; its query function
  passes the cached scan as `previous`. Every confirmed transaction invalidates it (`useTx`).
- The fetchers become pure functions of an `EventScan`: bounty creations, reviewer pool, seated
  reviewers, submissions, purchases, the wallet's shares, a share's past claim, history rows.
  Only the contract dry runs (`checkShare`: claimable / burned) still call the node.
- Hooks keep their names and return shapes; derived hooks key their dry-run queries on the
  number of events, not the block number, so an empty refresh re-runs nothing.

## Left to the builder

Type plumbing for the decoded events, test fixtures, `staleTime` of the shared scan.
