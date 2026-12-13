# KeeperHub: the bounty closer

`bounty-closer.json` is the KeeperHub workflow that moves Sepolia bounties forward on time
(design: [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md) §6.4). It lives in the author's
KeeperHub account, which holds its wallet. This file is its definition, kept in git because
KeeperHub has no version history. Account identifiers (user, organization) are left out.

## What it does

On every run (every minute, UTC), two independent branches:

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

`* * * * *` until the jury demo (2026-12-13 to 2026-12-15), so a due bounty moves within a
minute. Every run counts against the free plan's 5,000 a month, even one that finds nothing:
every minute is 1,440 runs a day (about 43,000 a month), so it fits only for those few days.
After the demo, switch back to every 15 minutes (`*/15 * * * *`, about 2,900 a month) or off. The workflow is switched on and off in KeeperHub (its
**enabled** toggle), which only the account owner can do from the editor.

## Re-export

After a change in KeeperHub, export the workflow again
(`GET /api/workflows/{id}/download`, or the KeeperHub MCP server), drop `userId`,
`organizationId` and the timestamps, and commit it here.
