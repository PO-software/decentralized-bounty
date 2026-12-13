# Contracts

Hardhat 3 project (viem, `node:test`, Ignition) for decentralized-bounty. The Solidity is
written by the project author; the tests, the deployment module and these docs by Claude.
Rules and design: [docs/ARCHITECTURE.md](../docs/ARCHITECTURE.md) §4 (functional rules) and §6.2
(contracts).

## What's here

```
contracts/
  token/LintToken.sol   LINT, an ERC-20 (burnable); only its owner, the shop, mints
  token/Shop.sol        sells LINT for ETH at a fixed rate (1 ETH = 1,000 LINT); the admin withdraws the ETH
                        and can pause sales (OpenZeppelin Pausable)
  BountyManager.sol     the reviewer pool, the bounty rules, and each bounty's life
  Bounty.sol            the Bounty struct and BountyState
  Submission.sol        the Submission struct and SubmissionState
  lib/Errors.sol        custom errors
  lib/Events.sol        events
test/                   TypeScript tests (node:test + viem): BountyManager, Shop, LintToken, Deployment
ignition/
  modules/BountyManager.ts      deploys Shop (which deploys LintToken) and BountyManager
  parameters/localhost.json     the admin for local deployments
```

Every contract, function, modifier, state variable, event, error, struct and enum carries NatSpec
(`///` comments), which the block explorers show on the verified contracts.

`BountyManager` today: the admin manages the reviewer pool and the bounty rules; neither the
admin nor a pool reviewer can create a bounty or lock a commit, and the admin can't join the
pool; an owner creates a bounty (`createBounty`), pool reviewers take its seats (`reviewerJoinBounty`), hunters
lock a commit then send its pull request (`preRegisterSubmission`, `submit`), reviewers score it
(`review`, which keeps each submission's tier, the leader and the stakes to burn up to date),
and anyone moves a bounty to review after its deadline (`openReview`, which cancels it when no
commit was locked) and closes it after its review end (`finalize`, which cancels a bounty whose
seats never filled); the keeper finds
them with `nextReviewable()` and `nextFinalizable()`.
A submission's tier is the highest tier that more than half of the seats scored at or above;
it only goes up, so `finalize` needs no loop. It emits the winner (the highest tier, a tie to
the earliest submission) and burns the stakes lost: a 0 from more than half of the seats, or
a commit locked whose pull request was never sent. Then each one claims their share
(`submissionClaim`, `reviewerBountyClaim`, `ownerBountyClaim`): the winner their tier's reward,
every hunter not burned their stake, every seat the full fee, the owner what wasn't paid out.
Neither contract can be left without an admin: `renounceOwnership` reverts.
There is no early close: a bounty always waits for its review end. A seated reviewer can't
leave a bounty, and its owner can't cancel it (dropped: [ARCHITECTURE §9](../docs/ARCHITECTURE.md)).

## Commands

npm is refused here (`devEngines`): use pnpm.

```bash
pnpm install
pnpm hardhat build              # compile
pnpm hardhat test               # all tests
pnpm hardhat test --coverage    # with Solidity coverage
pnpm test:gas                   # with the gas used by each function (also in every CI run's summary)
pnpm exec tsc --noEmit          # typecheck the tests and the module (after a build)
```

## Deploy

The module takes one required parameter, `admin`: the owner of Shop and BountyManager. The
deployer only pays for gas. The bounty rules have defaults, set in
`ignition/modules/BountyManager.ts`; override any of them in the parameters file (amounts in
LINT base units as strings ending in `n`, e.g. `"100000000000000000000n"` for 100 LINT):

| Parameter | Default |
|---|---|
| `maxReviewersCount` | 5 |
| `maxSubmissionsCount` | 2000 per bounty (the admin can set any value from 1) |
| `minDelayForReviewersRegistration` | 4 weeks |
| `minDelayForOpenBounty` | 4 weeks |
| `minDelayForBountyReview` | 4 weeks |
| `minReviewersFees` | 100 LINT per reviewer |
| `huntersStake` | 50 LINT |
| `bountyFees` | 10 LINT, burned at each bounty's creation (0 for none) |

**Local chain** (the frontend README has the full walkthrough):

```bash
pnpm hardhat node
pnpm hardhat ignition deploy --network localhost --reset --build-profile default \
  --parameters ignition/parameters/localhost.json ignition/modules/BountyManager.ts
node ../scripts/export-abi.ts   # ABIs + addresses for the frontend
```

Keep `--build-profile default`: the `production` profile compiles each file on its own, gives
the struct-only files build files without contracts, and the next `pnpm hardhat node` then fails
with *Failed to parse build info: missing field `contracts`*. The fix is
`pnpm hardhat clean && pnpm hardhat build`.

**Sepolia** is deployed by CI: Actions → CI → Run workflow on `main`, with **Deploy the
contracts too** ticked (ARCHITECTURE §6.5). After your approval, it deploys a fresh copy with
`ignition/parameters/sepolia.json` (the admin and short demo rules), verifies the contracts,
LINT included, on the block explorers, and commits the new addresses to `main`. By hand, it
needs `SEPOLIA_RPC_URL`, `SEPOLIA_PRIVATE_KEY` (the deployer) and, to verify the source on
Etherscan, `ETHERSCAN_API_KEY`, set with the keystore (`pnpm hardhat keystore set …`) or as
environment variables; then deploy with
`--network sepolia --parameters ignition/parameters/sepolia.json --reset`.
