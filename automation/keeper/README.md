# Backup keeper

Closes due bounties on the Sepolia `BountyManager` when the primary closer (the KeeperHub
workflow, see [ARCHITECTURE.md §6.4](../../docs/ARCHITECTURE.md)) has not. It is run every
15 minutes by [`.github/workflows/keeper.yml`](../../.github/workflows/keeper.yml), or by hand.

Each run:

1. calls `openReview(id)` while `nextReviewable()` returns an id (open bounties past their
   deadline);
2. then calls `finalize(id)` while `nextFinalizable()` returns an id (bounties past their
   review end, or unfilled past their registration end).

Opening first lets a bounty overdue for both be finalized in the same run. A run sends at
most 20 transactions; the next run continues. Every call is simulated first: when another
closer got there first, the call reverts with `BountyNotFinalizable` before any gas is spent,
and the keeper logs it and moves on. Any other error fails the run.

Both functions are permissionless, so the keeper's key has no special power: if it leaked,
an attacker could only spend its Sepolia ETH.

## Configuration

| Variable | What |
|---|---|
| `SEPOLIA_RPC_URL` | Sepolia RPC endpoint |
| `KEEPER_PRIVATE_KEY` | The keeper wallet's key (`0x…`), funded with a little Sepolia ETH |

The `BountyManager` address is read from the committed Ignition record,
`contracts/ignition/deployments/chain-11155111/deployed_addresses.json`, so a merged
redeploy is picked up without any change here.

## Commands

```bash
pnpm install
pnpm test        # unit tests (no network)
pnpm typecheck
SEPOLIA_RPC_URL=… KEEPER_PRIVATE_KEY=… pnpm start
```

Node ≥ 22.18 runs the TypeScript directly; there is no build step.
