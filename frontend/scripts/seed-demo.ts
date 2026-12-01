// Seeds a freshly deployed local chain (Hardhat, 31337) with one bounty at each step, for a demo.
// From frontend/, after the deploy and `node scripts/export-abi.ts` (see "Demo data" in README.md):
//
//   pnpm seed:demo
//
// It moves the chain's clock about 3 weeks ahead: the demo bounties use 1-week phases, then the
// admin rules go back to what they were, so a bounty created during the demo follows them.
import {
  type Abi,
  type Address,
  createPublicClient,
  createWalletClient,
  encodePacked,
  type Hex,
  http,
  keccak256,
  maxUint256,
  parseEther,
  toHex,
} from "viem";
import { hardhat } from "viem/chains";

import { bountyManagerAbi, lintTokenAbi, shopAbi } from "../src/contracts/abis.ts";
import { deployments } from "../src/contracts/deployments.ts";

const RPC = "http://127.0.0.1:8545";
const transport = http(RPC);
const chain = createPublicClient({ chain: hardhat, transport });
const { bountyManager, lintToken, shop } = deployments[31337];

// Hardhat's test accounts: the node signs for them.
const ADMIN: Address = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8"; // #1
const OWNER: Address = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC"; // #2
const R3: Address = "0x90F79bf6EB2c4f870365E785982E1f101E93b906"; // #3, reviewer
const R4: Address = "0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65"; // #4, reviewer
const R5: Address = "0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc"; // #5, reviewer
const H6: Address = "0x976EA74026E726554dB657fA54763abd0C3a0aa9"; // #6, hunter: spare, holds LINT
const H7: Address = "0x14dC79964da2C08b23698B3D3cc7Ca32193d9955"; // #7, hunter
const H8: Address = "0x23618e81E3f5cdF7f54C3d65f7FBc0aBf5B21E8f"; // #8, hunter
// The wallet in PR #2: it makes the live submission. Not a Hardhat account, so the node can't sign
// for it (connect it in MetaMask); the seed only gives it ETH.
const LIVE_HUNTER: Address = "0x12296AEf0621D48a0C4Acadcc1245B5a570887e5";

const REPO = "https://github.com/PO-software/decentralized-bounty-testing";
// The fix pull requests in the testing repo, each with its hunter's wallet, and their commit.
// PR #2 (issue #1, LIVE_HUNTER's wallet) is left for the live submission.
const PULLS = {
  queryPath: { pr: 8, sha: "0x49a4f0777de37dd148d5a28d9b81494378a354f6" }, // #3, H7
  queryRegex: { pr: 9, sha: "0x8acb37c968672e5a64f7e192e74cc01d9a5cd5b3" }, // #3, H8
  missingPage: { pr: 10, sha: "0xf1ec7767175745198da64f7a95540a13a85b5c81" }, // #4, H8
  cacheHeaders: { pr: 11, sha: "0x9ab7d289557a7cf9d96f0da906a8726ae10a0177" }, // #6, H7
  cacheCopy: { pr: 12, sha: "0x9ab7d289557a7cf9d96f0da906a8726ae10a0177" }, // #6, H8: the same commit as #11
} as const satisfies Record<string, { pr: number; sha: Hex }>;
const LINT = 10n ** 18n;
const HOUR = 3600n;
const WEEK = 7n * 24n * HOUR;
const FEE = 100n * LINT;

const lint = (...amounts: number[]) => amounts.map((amount) => BigInt(amount) * LINT);
/** A made-up commit hash, for a commit locked but never pushed. */
const commit = (name: string): Hex => keccak256(toHex(name)).slice(0, 42) as Hex;

async function tx(account: Address, address: Address, abi: Abi, functionName: string, args: readonly unknown[] = [], value?: bigint) {
  const wallet = createWalletClient({ chain: hardhat, transport, account });
  const hash = await wallet.writeContract({ address, abi, functionName, args, value } as never);
  const receipt = await chain.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error(`${functionName}(${args.join(", ")}) reverted`);
}

const manager = (account: Address, functionName: string, args: readonly unknown[] = []) =>
  tx(account, bountyManager, bountyManagerAbi as Abi, functionName, args);

/** A raw call to the node, for the methods viem's clients here don't expose. */
async function rpc(method: string, params: readonly unknown[]) {
  await fetch(RPC, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
}

async function travel(seconds: bigint) {
  await rpc("evm_increaseTime", [Number(seconds)]);
  await rpc("evm_mine", []);
}

const read = (functionName: string) =>
  chain.readContract({ address: bountyManager, abi: bountyManagerAbi as Abi, functionName }) as Promise<bigint>;

let bounties = 0n;
const submissions = new Map<bigint, bigint>();

async function createBounty(issue: number, tiers: bigint[]): Promise<bigint> {
  await manager(OWNER, "createBounty", [3, `${REPO}/issues/${issue}`, WEEK, WEEK, FEE, tiers]);
  return ++bounties;
}

async function join(bountyId: bigint, ...reviewers: Address[]) {
  for (const reviewer of reviewers) await manager(reviewer, "reviewerJoinBounty", [bountyId]);
}

/** Locks a commit for a hunter (step 1), then sends its pull request (step 2) when there is one. */
async function submit(bountyId: bigint, hunter: Address, sha: Hex, pr?: number): Promise<bigint> {
  const id = (submissions.get(bountyId) ?? 0n) + 1n;
  submissions.set(bountyId, id);
  await manager(hunter, "preRegisterSubmission", [bountyId, keccak256(encodePacked(["bytes20", "address"], [sha, hunter]))]);
  if (pr !== undefined) await manager(hunter, "submit", [bountyId, id, sha, `${REPO}/pull/${pr}`]);
  return id;
}

const send = (bountyId: bigint, hunter: Address, { sha, pr }: { sha: Hex; pr: number }) => submit(bountyId, hunter, sha, pr);

async function score(bountyId: bigint, submissionId: bigint, scores: [Address, number][]) {
  for (const [reviewer, value] of scores) await manager(reviewer, "review", [bountyId, submissionId, value]);
}

if ((await chain.getChainId()) !== 31337) throw new Error("Run against the local Hardhat chain.");
if ((await read("bountyCount")) !== 0n) {
  throw new Error("This chain already has bounties: restart the node and deploy again with --reset first.");
}

// The pool, LINT for everyone, and 1-week phases for the demo bounties.
for (const reviewer of [R3, R4, R5]) await manager(ADMIN, "addReviewerToWhitelist", [reviewer]);
const rules = {
  registration: await read("minDelayForReviewersRegistration"),
  open: await read("minDelayForOpenBounty"),
  review: await read("minDelayForBountyReview"),
};
await manager(ADMIN, "setMinDelayForReviewersRegistration", [WEEK]);
await manager(ADMIN, "setMinDelayForOpenBounty", [WEEK]);
await manager(ADMIN, "setMinDelayForBountyReview", [WEEK]);
await tx(OWNER, shop, shopAbi as Abi, "buy", [], parseEther("25"));
await tx(OWNER, lintToken, lintTokenAbi as Abi, "approve", [bountyManager, maxUint256]);
for (const hunter of [H6, H7, H8]) await tx(hunter, shop, shopAbi as Abi, "buy", [], parseEther("1"));
// The live hunter gets ETH only: the demo shows buying LINT, then the wallet's approval, then the lock.
await rpc("hardhat_setBalance", [LIVE_HUNTER, toHex(parseEther("10"))]);
for (const hunter of [H7, H8]) await tx(hunter, lintToken, lintTokenAbi as Abi, "approve", [bountyManager, maxUint256]);

// Three weeks ago: the bounties that are now over.
const closed = await createBounty(3, lint(200, 500, 1_000, 2_000));
await join(closed, R3, R4, R5);
const winner = await send(closed, H7, PULLS.queryPath);
const runnerUp = await send(closed, H8, PULLS.queryRegex);
await score(closed, winner, [[R3, 3], [R4, 4], [R5, 3]]);
await score(closed, runnerUp, [[R3, 1], [R4, 0], [R5, 1]]);

const ended = await createBounty(4, lint(300, 750, 1_500, 3_000));
await join(ended, R3, R4, R5);
const crashFix = await send(ended, H8, PULLS.missingPage);
await score(ended, crashFix, [[R3, 2], [R4, 2]]);

const cancelled = await createBounty(5, lint(50, 100, 200, 400));
await join(cancelled, R3);

await travel(WEEK + HOUR);
await manager(ADMIN, "finalize", [cancelled]); // Registration over with free seats: cancelled.

// Two weeks ago: now in review, a copy among its submissions, reviewer #3 still to score.
const inReview = await createBounty(6, lint(250, 500, 1_000, 2_500));
await join(inReview, R3, R4, R5);
const caching = await send(inReview, H7, PULLS.cacheHeaders);
const copy = await send(inReview, H8, PULLS.cacheCopy);
await score(inReview, caching, [[R4, 3], [R5, 4]]);
await score(inReview, copy, [[R4, 0]]);

await travel(WEEK);

// One week ago: open, hunter #8 locked a commit but hasn't sent its pull request; #6 is free.
const open = await createBounty(1, lint(1_000, 2_500, 5_000, 10_000));
await join(open, R3, R4, R5);
await submit(open, H8, commit("home-page-cache"));

await travel(WEEK + HOUR);
await manager(ADMIN, "openReview", [closed]);
await manager(ADMIN, "finalize", [closed]);
await manager(ADMIN, "openReview", [ended]); // Review over, not closed: "Close this bounty" is left to do.
await manager(ADMIN, "openReview", [inReview]);

// Today: reviewers still joining, one seat left for reviewer #5.
const joining = await createBounty(7, lint(100, 250, 500, 1_000));
await join(joining, R3, R4);

// A bounty created during the demo follows the usual rules again.
await manager(ADMIN, "setMinDelayForReviewersRegistration", [rules.registration]);
await manager(ADMIN, "setMinDelayForOpenBounty", [rules.open]);
await manager(ADMIN, "setMinDelayForBountyReview", [rules.review]);

console.log(`Seeded ${bounties} bounties:
  #${closed}  closed      issue #3  winner #7 (tier 3); shares to claim
  #${ended}  ended       issue #4  scored 2/3, waiting for "Close this bounty"
  #${cancelled}  cancelled   issue #5  1 of 3 seats taken
  #${inReview}  in review   issue #6  reviewer #3 still to score; #2 is a copy of #1
  #${open}  open        issue #1  PR #2 left for a live submission by ${LIVE_HUNTER} (10 ETH); #8 locked, not sent
  #${joining}  reviewers   issue #7  2/3 seats; reviewer #5 can take the last one`);
