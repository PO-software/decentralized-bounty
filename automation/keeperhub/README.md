# KeeperHub: the bounty closer

`bounty-closer.json` is the KeeperHub workflow that moves Sepolia bounties forward on time
(design: [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md) §6.4). It lives in the author's
KeeperHub account, which holds its wallet. This file is its definition, kept in git because
KeeperHub has no version history. Account identifiers (user, organization) are left out.

## What it does

On every run (every 15 minutes, UTC), two independent branches:

1. `nextReviewable()` → if the id isn't 0, `openReview(id)`: an open bounty past its deadline
   moves to review, or is cancelled when nobody locked a commit.
2. `nextFinalizable()` → if the id isn't 0, `finalize(id)`: a bounty past its review end closes,
   and one whose registration ended with free seats is cancelled.

One bounty per branch per run. Both functions are permissionless, so the KeeperHub wallet has
no power over funds; anyone can do the same with the app's buttons.

## After each Sepolia deploy

The file targets the `BountyManager` of the current deployment
(`frontend/src/contracts/deployments.ts`, chain `11155111`). After a contract deploy:

1. In KeeperHub, set **Contract address** to the new `BountyManager` on the 4 contract steps:
   Read nextReviewable, Call openReview, Read nextFinalizable, Call finalize. The deploy run's
   summary gives the address.
2. Update the 4 `contractAddress` fields here to match.
3. Run the workflow once by hand: with no bounty due, both reads return 0 and nothing is sent.

## Schedule

`*/15 * * * *` normally. To see a bounty close within a minute, switch it to `* * * * *`, then
back: every minute is about 43,000 runs a month, far over the free plan's 5,000. The workflow is
switched on and off in KeeperHub (its **enabled** toggle).

## Re-export

After a change in KeeperHub, export the workflow again
(`GET /api/workflows/{id}/download`, or the KeeperHub MCP server), drop `userId`,
`organizationId` and the timestamps, and commit it here.
