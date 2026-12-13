import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import type { Address } from "viem";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { type BountiesResult, useBounties } from "../hooks/useBounties";
import { useChainNow } from "../hooks/useChainNow";
import { useIssue } from "../hooks/useIssue";
import { usePrivileged } from "../hooks/usePrivileged";
import { type ReadChain, useReadChain } from "../hooks/useReadChain";
import type { BountyView } from "../lib/bounties";
import type { IssueCheck } from "../lib/github";
import { parseIssueUrl } from "../lib/issueUrl";
import { BountyListPage } from "./BountyListPage";

vi.mock("../hooks/useReadChain", () => ({ useReadChain: vi.fn() }));
vi.mock("../hooks/useBounties", () => ({ useBounties: vi.fn() }));
vi.mock("../hooks/useChainNow", () => ({ useChainNow: vi.fn() }));
vi.mock("../hooks/useIssue", () => ({ useIssue: vi.fn() }));
vi.mock("../hooks/usePrivileged", () => ({ usePrivileged: vi.fn() }));

const USER1: Address = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const DAY = 86400n;
const WEEK = 7n * DAY;
const at = (year: number, month: number, day: number) => BigInt(Date.UTC(year, month - 1, day, 12) / 1000);
const NOW = at(2026, 12, 1); // tests run in UTC
const LINT = 10n ** 18n;
const LADDER = [100n * LINT, 200n * LINT, 300n * LINT, 400n * LINT] as const;
const issue = (n: number) => `https://github.com/PO-software/decentralized-bounty-testing/issues/${n}`;
const TITLES: Record<string, string> = {
  [issue(1)]: "Speed up the parser",
  [issue(2)]: "Fix the reentrancy warning",
  [issue(3)]: "Reduce the gas cost of buy",
};

const bounty = (id: bigint, createdAt: bigint, deadline: bigint, p: Partial<BountyView> = {}): BountyView => ({
  id,
  state: 0,
  owner: USER1,
  rewardLadder: LADDER,
  reviewerSeats: id === 2n ? 5 : 3,
  reviewersJoined: 0,
  reviewerFee: 5n * 10n ** 18n,
  hunterStake: 5n * 10n ** 18n,
  issueUrl: issue(Number(id)),
  createdAt,
  registrationEnd: createdAt + 4n * WEEK,
  deadline,
  reviewEnd: deadline + 3n * DAY,
  winningSubmissionId: 0n,
  bestScore: 0,
  submissionCount: 1n,
  ...p,
});

// Newest first, as useBounties returns them. Reviewers join for 4 weeks after creation.
// Open and ended: their 3 seats were filled, which opened them.
const OPEN = bounty(3n, NOW - 5n * WEEK, NOW + 41n * DAY + 5n, { state: 1, reviewersJoined: 3 });
const JOINING = bounty(2n, at(2026, 12, 8) - 4n * WEEK, at(2027, 2, 1));
const ENDED = bounty(1n, at(2026, 9, 1), at(2026, 11, 19), { state: 1, reviewersJoined: 3 });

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

function setup(
  path = "/bounties",
  overrides: {
    read?: Partial<ReadChain>;
    bounties?: Partial<BountiesResult>;
    github?: IssueCheck["status"];
    privileged?: "admin" | "reviewer";
  } = {},
) {
  vi.mocked(useReadChain).mockReturnValue({ ...hardhat, ...overrides.read });
  vi.mocked(usePrivileged).mockReturnValue({ role: overrides.privileged, isLoading: false });
  vi.mocked(useBounties).mockReturnValue({
    bounties: [OPEN, JOINING, ENDED],
    isLoading: false,
    isFetching: false,
    isError: false,
    refetch: () => {},
    ...overrides.bounties,
  });
  vi.mocked(useChainNow).mockReturnValue(NOW);
  vi.mocked(useIssue).mockImplementation((url?: string) => {
    const ref = url === undefined ? undefined : parseIssueUrl(url);
    const check: IssueCheck =
      overrides.github === "unreachable" ? { status: "unreachable" } : { status: "open", title: TITLES[url ?? ""] };
    return { ref, check, isChecking: false };
  });
  const router = createMemoryRouter([{ path: "/bounties", element: <BountyListPage /> }], { initialEntries: [path] });
  render(<RouterProvider router={router} />);
  return { router, user: userEvent.setup() };
}

const rows = () => screen.getAllByRole("listitem");
const rowOf = (id: number) => rows().find((row) => within(row).queryByText(`#${id}`))!;

describe("BountyListPage", () => {
  beforeEach(() => vi.clearAllMocks());

  it("lists the bounties newest first, each linking to its page", () => {
    setup();

    expect(screen.getByRole("heading", { name: "Bounties · 3" })).toBeInTheDocument();
    expect(rows().map((row) => within(row).getByRole("link").getAttribute("href"))).toEqual([
      "/bounties/3",
      "/bounties/2",
      "/bounties/1",
    ]);
  });

  it("shows the title, state badge, repo, max reward, reviewer seats and fee, and timing of each bounty", () => {
    setup();

    expect(rowOf(3)).toHaveTextContent("Reduce the gas cost of buy");
    expect(rowOf(3)).toHaveTextContent("open");
    expect(rowOf(3)).toHaveTextContent("PO-software/decentralized-bounty-testing#3 · 3/3 reviewers · fee 5 LINT each · 41 days left");
    expect(rowOf(2)).toHaveTextContent("reviewers join");
    expect(rowOf(2)).toHaveTextContent("PO-software/decentralized-bounty-testing#2 · 0/5 reviewers · fee 5 LINT each · reviewers join until Dec 8");
    expect(rowOf(1)).toHaveTextContent("PO-software/decentralized-bounty-testing#1 · 3/3 reviewers · fee 5 LINT each · ended Nov 22");
    // The max reward has its own column.
    for (const id of [3, 2, 1]) expect(rowOf(id)).toHaveTextContent("up to 400 LINT");
  });

  it("marks each row with its bounty's status, for the stripe in the status color", () => {
    setup();

    expect(within(rowOf(3)).getByRole("link")).toHaveAttribute("data-phase", "open");
    expect(within(rowOf(2)).getByRole("link")).toHaveAttribute("data-phase", "reviewers-join");
  });

  it("puts each bounty's status above its max reward, out of the title line", () => {
    setup();

    expect(rowOf(3)).toHaveTextContent(/41 days left\s*open\s*up to 400 LINT/);
    expect(rowOf(2)).toHaveTextContent(/until Dec 8\s*reviewers join\s*up to 400 LINT/);
    expect(rowOf(3)).not.toHaveTextContent(/buy\s*open/);
  });

  it("shows until when a bounty in review is scored, and a bounty that never got its reviewers", () => {
    const review = bounty(3n, NOW - 9n * WEEK, NOW - DAY, { state: 1, reviewersJoined: 3 });
    const unfilled = bounty(2n, NOW - 5n * WEEK, NOW + 3n * WEEK, { reviewersJoined: 2 });
    setup("/bounties", { bounties: { bounties: [review, unfilled] } });

    expect(rowOf(3)).toHaveTextContent("in review");
    expect(rowOf(3)).toHaveTextContent("· in review until Dec 3");
    expect(rowOf(2)).toHaveTextContent("ended");
    expect(rowOf(2)).toHaveTextContent("· not enough reviewers by Nov 24");
  });

  it("shows a bounty nobody submitted to as ended at its deadline: it is cancelled, not reviewed", () => {
    const empty = bounty(3n, NOW - 9n * WEEK, NOW - DAY, { state: 1, reviewersJoined: 3, submissionCount: 0n });
    setup("/bounties", { bounties: { bounties: [empty] } });

    expect(rowOf(3)).toHaveTextContent("ended");
    expect(rowOf(3)).toHaveTextContent("· no submission by Nov 30");
    expect(rowOf(3)).not.toHaveTextContent("in review");
  });

  it("falls back to owner/repo#n when GitHub can't be reached", () => {
    setup("/bounties", { github: "unreachable" });

    expect(within(rowOf(3)).getAllByText(/PO-software\/decentralized-bounty-testing#3/).length).toBeGreaterThan(0);
    expect(screen.queryByText("Reduce the gas cost of buy")).not.toBeInTheDocument();
  });

  it("filters by state from the URL and counts each state", async () => {
    const { router, user } = setup("/bounties?state=open");

    expect(rows()).toHaveLength(1);
    expect(rowOf(3)).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "open (1)" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "reviewers join (1)" })).not.toBeChecked();
    expect(screen.getByRole("radio", { name: "cancelled (0)" })).toBeInTheDocument();

    await user.click(screen.getByRole("radio", { name: "all (3)" }));

    expect(rows()).toHaveLength(3);
    expect(router.state.location.search).toBe("");
  });

  it("puts the chosen state in the URL", async () => {
    const { router, user } = setup();

    await user.click(screen.getByRole("radio", { name: "ended (1)" }));

    expect(router.state.location.search).toBe("?state=ended");
    expect(rows().map((row) => within(row).getByRole("link").getAttribute("href"))).toEqual(["/bounties/1"]);
  });

  it("treats an unknown state filter as all", () => {
    setup("/bounties?state=foo");

    expect(rows()).toHaveLength(3);
    expect(screen.getByRole("radio", { name: "all (3)" })).toBeChecked();
  });

  it("says when there are no bounties yet, with a link to create the first one", () => {
    setup("/bounties", { bounties: { bounties: [] } });

    expect(screen.getByText("no bounties yet")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "create the first one" })).toHaveAttribute("href", "/bounties/new");
  });

  it.each(["admin", "reviewer"] as const)("offers the %s no link to create a bounty: the contract refuses it one", (privileged) => {
    setup("/bounties", { privileged });
    expect(screen.queryByRole("link", { name: "create a bounty" })).not.toBeInTheDocument();

    cleanup();
    setup("/bounties", { privileged, bounties: { bounties: [] } });
    expect(screen.getByText("no bounties yet")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "create the first one" })).not.toBeInTheDocument();
  });

  it("says when no bounty matches the filter, with a way to show all", async () => {
    const { user } = setup("/bounties?state=cancelled");

    expect(screen.getByText("no cancelled bounties")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "show all" }));

    expect(rows()).toHaveLength(3);
  });

  it("says while the bounties load", () => {
    setup("/bounties", { bounties: { bounties: undefined, isLoading: true } });

    expect(screen.getByText("loading bounties…")).toBeInTheDocument();
  });

  it("says when the bounties can't be loaded", () => {
    setup("/bounties", { bounties: { bounties: undefined, isError: true } });

    expect(screen.getByRole("alert")).toHaveTextContent("Couldn't load the bounties. Try again later.");
  });

  it("says when the contracts aren't deployed", () => {
    setup("/bounties", { read: { deployment: undefined } });

    expect(screen.getByText("The contracts aren't deployed on Hardhat yet.")).toBeInTheDocument();
  });

  it("always offers to create a bounty", () => {
    setup();

    expect(screen.getByRole("link", { name: "create a bounty" })).toHaveAttribute("href", "/bounties/new");
  });
});
