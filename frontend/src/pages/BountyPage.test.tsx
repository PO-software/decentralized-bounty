import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import type { Address } from "viem";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { type BountiesResult, useBounties } from "../hooks/useBounties";
import { useBountyReviewers } from "../hooks/useBountyReviewers";
import { useChainNow } from "../hooks/useChainNow";
import { useIssue } from "../hooks/useIssue";
import { useJoinBounty } from "../hooks/useJoinBounty";
import { type ReadChain, useReadChain } from "../hooks/useReadChain";
import { useReviewers } from "../hooks/useReviewers";
import { useTokenBalance } from "../hooks/useTokenBalance";
import type { BountyView } from "../lib/bounties";
import { parseIssueUrl } from "../lib/issueUrl";
import { BountyPage } from "./BountyPage";

vi.mock("../hooks/useReadChain", () => ({ useReadChain: vi.fn() }));
vi.mock("../hooks/useBounties", () => ({ useBounties: vi.fn() }));
vi.mock("../hooks/useChainNow", () => ({ useChainNow: vi.fn() }));
vi.mock("../hooks/useIssue", () => ({ useIssue: vi.fn() }));
vi.mock("../hooks/useReviewers", () => ({ useReviewers: vi.fn() }));
vi.mock("../hooks/useBountyReviewers", () => ({ useBountyReviewers: vi.fn() }));
vi.mock("../hooks/useTokenBalance", () => ({ useTokenBalance: vi.fn() }));
vi.mock("../hooks/useJoinBounty", () => ({ useJoinBounty: vi.fn() }));
// Tested on its own (BountyOutcome.test.tsx): here, only where the page puts it and what it gets.
vi.mock("../components/bounty/BountyOutcome", () => ({
  BountyOutcome: ({ bounty, phase, now }: { bounty: BountyView; phase: string; now: bigint }) => (
    <p>
      outcome of #{bounty.id.toString()} ({phase}, now {now.toString()})
    </p>
  ),
}));
// Tested on its own (TimeTravel.test.tsx): here, only where the page puts it and what it gets.
vi.mock("../components/bounty/TimeTravel", () => ({
  TimeTravel: ({ deadline, reviewEnd, phase }: { deadline: bigint; reviewEnd: bigint; phase: string }) => (
    <p>
      demo clock ({phase}, deadline {deadline.toString()}, review end {reviewEnd.toString()})
    </p>
  ),
}));
// Tested on its own (Submissions.test.tsx): here, only where the page puts it.
vi.mock("../components/bounty/Submissions", () => ({
  Submissions: ({ bounty, phase }: { bounty: BountyView; phase: string }) => (
    <p>
      submissions of #{bounty.id.toString()} ({phase})
    </p>
  ),
}));

const USER1: Address = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const USER2: Address = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC";
const USER3: Address = "0x90F79bf6EB2c4f870365E785982E1f101E93b906";
const USER4: Address = "0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65";
const DAY = 86400n;
const WEEK = 7n * DAY;
const at = (year: number, month: number, day: number) => BigInt(Date.UTC(year, month - 1, day, 12) / 1000);
const NOW = at(2026, 12, 1); // tests run in UTC
const LINT = 10n ** 18n;
const ISSUE = "https://github.com/PO-software/decentralized-bounty-testing/issues/3";

// Open: its 3 seats were filled before the registration end.
const OPEN: BountyView = {
  id: 3n,
  state: 1,
  owner: USER1,
  rewardLadder: [100n * LINT, 200n * LINT, 300n * LINT, 400n * LINT],
  reviewerSeats: 3,
  reviewersJoined: 3,
  reviewerFee: 5n * LINT,
  hunterStake: 5n * LINT,
  issueUrl: ISSUE,
  createdAt: NOW - 5n * WEEK,
  // Reviewers joined for 4 weeks after creation.
  registrationEnd: NOW - 1n * WEEK,
  deadline: NOW + 41n * DAY + 5n,
  reviewEnd: NOW + 44n * DAY + 5n,
  winningSubmissionId: 0n,
  bestScore: 0,
  submissionCount: 1n,
};
const ENDED: BountyView = {
  ...OPEN,
  id: 1n,
  createdAt: at(2026, 9, 1),
  registrationEnd: at(2026, 9, 1) + 4n * WEEK,
  deadline: at(2026, 11, 19),
  reviewEnd: at(2026, 11, 22),
};
// Reviewers still join: 3 weeks left, 1 of 3 seats taken (by USER2).
const JOINING: BountyView = {
  ...OPEN,
  id: 4n,
  state: 0,
  reviewersJoined: 1,
  createdAt: NOW - 1n * WEEK,
  registrationEnd: NOW + 3n * WEEK,
  deadline: at(2027, 2, 1),
  reviewEnd: at(2027, 2, 4),
};

const hardhat: ReadChain = {
  chainId: 31337,
  chainName: "Hardhat",
  account: undefined,
  isConnected: false,
  isWrongNetwork: false,
  deployment: {
    shop: "0xCf7Ed3AccA5a467e9e704C703E8D87F634fB0Fc9",
    lintToken: "0xd8058efe0198ae9dD7D563e1b4938Dcbc86A1F81",
    bountyManager: "0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0",
    shopDeployBlock: 3n,
    bountyManagerDeployBlock: 2n,
  },
  defaultChainName: "Hardhat",
  switchToDefault: () => {},
};

const join = vi.fn();

function setup(
  id: string,
  bounties: Partial<BountiesResult> = {},
  wallet: { read?: Partial<ReadChain>; pool?: readonly Address[]; seated?: readonly Address[]; balance?: bigint } = {},
) {
  vi.mocked(useReadChain).mockReturnValue({ ...hardhat, ...wallet.read });
  vi.mocked(useBounties).mockReturnValue({
    bounties: [OPEN, ENDED],
    isLoading: false,
    isFetching: false,
    isError: false,
    refetch: () => {},
    ...bounties,
  });
  vi.mocked(useChainNow).mockReturnValue(NOW);
  vi.mocked(useIssue).mockImplementation((url?: string) => ({
    ref: url === undefined ? undefined : parseIssueUrl(url),
    check: { status: "open", title: "Reduce the gas cost of buy" },
    isChecking: false,
  }));
  vi.mocked(useReviewers).mockReturnValue({
    reviewers: [...(wallet.pool ?? [USER1, USER2, USER3])],
    isLoading: false,
    isError: false,
    refetch: () => {},
  });
  vi.mocked(useBountyReviewers).mockReturnValue({
    reviewers: [...(wallet.seated ?? [USER2])],
    isLoading: false,
    isError: false,
    refetch: () => {},
  });
  vi.mocked(useTokenBalance).mockReturnValue(wallet.balance ?? 100n * LINT);
  vi.mocked(useJoinBounty).mockReturnValue({
    state: { status: "idle" },
    join,
    reset: () => {},
  });
  const router = createMemoryRouter(
    [
      { path: "/bounties", element: <p>bounty list</p> },
      { path: "/shop", element: <p>shop</p> },
      { path: "/bounties/:id", element: <BountyPage /> },
    ],
    { initialEntries: [`/bounties/${id}`] },
  );
  render(<RouterProvider router={router} />);
}

/** USER3: a pool reviewer, not the owner, not seated yet. */
const reviewer3: Partial<ReadChain> = { account: USER3, isConnected: true };

describe("BountyPage", () => {
  beforeEach(() => vi.clearAllMocks());

  it("shows everything about the bounty", () => {
    setup("3", {}, { seated: [USER2, USER3, USER4] });

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("#3 Reduce the gas cost of buy open");
    expect(screen.getByRole("link", { name: "PO-software/decentralized-bounty-testing#3 ↗" })).toHaveAttribute("href", ISSUE);
    expect(screen.getByText(USER1)).toBeInTheDocument();
    expect(screen.getByText("created Oct 27, 12:00", { exact: false })).toBeInTheDocument();

    const [rewardsTable, reviewersTable] = screen.getAllByRole("table");
    const tiers = within(rewardsTable).getAllByRole("columnheader").map((cell) => cell.textContent);
    expect(tiers).toEqual(["tier 1", "tier 2", "tier 3", "tier 4 · max"]);
    const rewards = within(rewardsTable).getAllByRole("cell").map((cell) => cell.textContent);
    expect(rewards).toEqual(["100 LINT", "200 LINT", "300 LINT", "400 LINT"]);

    const reviewerHeaders = within(reviewersTable).getAllByRole("columnheader").map((cell) => cell.textContent);
    expect(reviewerHeaders).toEqual(["joined", "fee per reviewer", "fees in total"]);
    const reviewers = within(reviewersTable).getAllByRole("cell").map((cell) => cell.textContent);
    expect(reviewers).toEqual(["3 / 3", "5 LINT", "15 LINT"]);
    expect(within(screen.getByRole("list", { name: "reviewers who joined" })).getByText(USER2)).toBeInTheDocument();

    expect(screen.getByRole("heading", { level: 2, name: "Submissions" })).toBeInTheDocument();
    expect(screen.getByText("submissions of #3 (open)")).toBeInTheDocument();

    // Every seat was filled: the open and review phases are shown.
    expect(screen.getByText("open since every seat was filled")).toBeInTheDocument();
    expect(screen.getByText("deadline Jan 11, 12:00")).toBeInTheDocument();
    expect(screen.getByText("review until Jan 14, 12:00")).toBeInTheDocument();
    expect(screen.getByText("41 days left to submit")).toBeInTheDocument();
    expect(screen.queryByText(/reviewers join/)).not.toBeInTheDocument();
  });

  it("puts the result, the share and the next step right under the title line, before the rewards", () => {
    setup("3");

    const outcome = screen.getByText(`outcome of #3 (open, now ${NOW})`);
    const meta = screen.getByText("created Oct 27, 12:00", { exact: false });
    const rewards = screen.getByRole("heading", { name: "Rewards" });
    expect(meta.compareDocumentPosition(outcome) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(outcome.compareDocumentPosition(rewards) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("marks the top box with the bounty's status, for the stripe in the status color", () => {
    setup("3");

    expect(screen.getByRole("heading", { level: 1 }).closest("section")).toHaveAttribute("data-phase", "open");
  });

  it("gives each section its own box, named after its title", () => {
    setup("3");

    expect(within(screen.getByRole("region", { name: "Rewards" })).getByRole("table")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Reviewers" })).getByRole("table")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Timeline" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Submissions" })).toBeInTheDocument();
  });

  it("shows the demo clock on the local chain, outside the section boxes, with the bounty's dates and phase", () => {
    setup("3");

    const clock = screen.getByText(`demo clock (open, deadline ${OPEN.deadline}, review end ${OPEN.reviewEnd})`);
    for (const region of screen.getAllByRole("region")) expect(region).not.toContainElement(clock);
  });

  it("has no demo clock on Sepolia, where the chain's time can't be moved", () => {
    setup("3", {}, { read: { chainId: 11155111, chainName: "Sepolia" } });

    expect(screen.queryByText(/demo clock/)).not.toBeInTheDocument();
  });

  it("renders without React warnings (e.g. two sections keyed alike)", () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    setup("3");

    expect(consoleError).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it("while reviewers join, shows both phases and the time left to join", () => {
    setup("4", { bounties: [JOINING] });

    expect(screen.getByText("reviewers join until Dec 22, 12:00")).toBeInTheDocument();
    expect(screen.getByText("deadline Feb 1, 12:00")).toBeInTheDocument();
    expect(screen.getByText("review until Feb 4, 12:00")).toBeInTheDocument();
    expect(screen.getByText("21 days left to join as a reviewer")).toBeInTheDocument();
    expect(screen.queryByText(/open since/)).not.toBeInTheDocument();
  });

  it("says when every seat is filled: the bounty opened before its registration end", () => {
    const filled: BountyView = { ...JOINING, state: 1, reviewersJoined: 3 };
    setup("4", { bounties: [filled] }, { seated: [USER2, USER3, USER1] });

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("open");
    expect(screen.getByText("open since every seat was filled")).toBeInTheDocument();
    expect(screen.queryByText(/reviewers join until/)).not.toBeInTheDocument();
  });

  it("says when no reviewer has joined yet", () => {
    setup("4", { bounties: [{ ...JOINING, reviewersJoined: 0 }] }, { seated: [] });

    expect(screen.getByText("No reviewer has joined yet.")).toBeInTheDocument();
  });

  it("marks the connected wallet among the reviewers who joined", () => {
    setup("4", { bounties: [JOINING] }, { read: { account: USER2, isConnected: true } });

    expect(screen.getByRole("list", { name: "reviewers who joined" })).toHaveTextContent(`${USER2} (you)`);
  });

  it("offers a pool reviewer a free seat while reviewers join, with no LINT to lock", async () => {
    setup("4", { bounties: [JOINING] }, { read: reviewer3 });

    expect(screen.getByText("Take one of the 2 free seats and earn the 5 LINT fee.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "About reviewer seats" }));
    expect(screen.getByText("Joining locks no LINT: you earn the fee for scoring the submissions.")).toBeInTheDocument();
    expect(screen.queryByText(/stake/)).not.toBeInTheDocument();
    expect(screen.queryByText(/approve/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "join as reviewer" }));

    expect(join).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 4n }), expect.any(Function));
  });

  it.each([
    ["no wallet is connected", "4", {}],
    ["the wallet isn't in the reviewer pool", "4", { read: reviewer3, pool: [USER1, USER2] }],
    ["the wallet created the bounty", "4", { read: { account: USER1, isConnected: true } }],
    ["the wallet already sits on it", "4", { read: reviewer3, seated: [USER2, USER3] }],
    ["registration is over", "3", { read: reviewer3 }],
  ] as const)("offers no seat when %s", (_, id, wallet) => {
    setup(id, { bounties: [OPEN, JOINING] }, wallet);

    expect(screen.queryByRole("button", { name: "join as reviewer" })).not.toBeInTheDocument();
  });

  it("lets a reviewer who holds no LINT join", () => {
    setup("4", { bounties: [JOINING] }, { read: reviewer3, balance: 0n });

    expect(screen.getByRole("button", { name: "join as reviewer" })).toBeEnabled();
    expect(screen.queryByRole("link", { name: "Buy LINT in the shop" })).not.toBeInTheDocument();
  });

  it("offers to switch networks instead of joining from the wrong one", () => {
    setup("4", { bounties: [JOINING] }, { read: { ...reviewer3, isWrongNetwork: true } });

    expect(screen.queryByRole("button", { name: "join as reviewer" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "switch to Hardhat" })).toBeInTheDocument();
  });

  it("links only to a GitHub issue, never to another address stored on-chain", () => {
    // createBounty accepts any non-empty string when called directly.
    const phishing: BountyView = { ...OPEN, id: 5n, issueUrl: "https://evil.example/login" };
    setup("5", { bounties: [phishing] });

    expect(screen.queryByRole("link", { name: /evil\.example/ })).not.toBeInTheDocument();
    expect(document.querySelector('a[href="https://evil.example/login"]')).toBeNull();
    expect(screen.getAllByText("https://evil.example/login").length).toBeGreaterThan(0);
  });

  it("links to the issue's normalized address", () => {
    const pasted: BountyView = { ...OPEN, id: 6n, issueUrl: "https://www.github.com/PO-software/decentralized-bounty-testing/issues/3/#top" };
    setup("6", { bounties: [pasted] });

    expect(screen.getByRole("link", { name: "PO-software/decentralized-bounty-testing#3 ↗" })).toHaveAttribute("href", ISSUE);
  });

  it("says an ended bounty waits to be closed", () => {
    setup("1");

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("ended");
    expect(screen.getByText("review ended Nov 22, 12:00, waiting to be closed")).toBeInTheDocument();
    expect(screen.getByText("deadline Nov 19, 12:00")).toBeInTheDocument();
    expect(screen.queryByText(/ left/)).not.toBeInTheDocument();
  });

  it("after the deadline, says the bounty is in review and how long reviewers still have", () => {
    const review: BountyView = { ...OPEN, deadline: NOW - DAY, reviewEnd: NOW + 2n * DAY };
    setup("3", { bounties: [review] });

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("in review");
    expect(screen.getByText("submissions closed · 2 days left for reviewers to score")).toBeInTheDocument();
  });

  it("says a bounty whose seats were never all taken never opened and waits to be cancelled", () => {
    const unfilled: BountyView = { ...JOINING, registrationEnd: NOW - DAY };
    setup("4", { bounties: [unfilled] });

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("ended");
    expect(screen.getByText("reviewers could join until Nov 30, 12:00")).toBeInTheDocument();
    expect(
      screen.getByText("Not every reviewer seat was taken: the bounty never opened and waits to be cancelled."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "join as reviewer" })).not.toBeInTheDocument();
  });

  it.each(["0", "abc", "1e3", "99"])("says bounty %j doesn't exist, with a way back to the list", (id) => {
    setup(id);

    expect(screen.getByText(`Bounty #${id} doesn't exist.`)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to the bounties" })).toHaveAttribute("href", "/bounties");
  });

  it("waits for the refresh instead of saying a just-created bounty doesn't exist", () => {
    // Coming from the create page: the cached list doesn't have #7 yet and is being refetched.
    setup("7", { isFetching: true });

    expect(screen.getByText("loading the bounty…")).toBeInTheDocument();
    expect(screen.queryByText("Bounty #7 doesn't exist.")).not.toBeInTheDocument();
  });

  it("says while the bounty loads", () => {
    setup("3", { bounties: undefined, isLoading: true });

    expect(screen.getByText("loading the bounty…")).toBeInTheDocument();
    expect(screen.queryByText("Bounty #3 doesn't exist.")).not.toBeInTheDocument();
  });

  it("says when the bounty can't be loaded", () => {
    setup("3", { bounties: undefined, isError: true });

    expect(screen.getByRole("alert")).toHaveTextContent("Couldn't load the bounty. Try again later.");
  });
});
