import { render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import type { Address } from "viem";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { type BountiesResult, useBounties } from "../hooks/useBounties";
import { useBountyDelays } from "../hooks/useBountyDelays";
import { useChainNow } from "../hooks/useChainNow";
import { useIssue } from "../hooks/useIssue";
import { type ReadChain, useReadChain } from "../hooks/useReadChain";
import type { BountyView } from "../lib/bounties";
import { parseIssueUrl } from "../lib/issueUrl";
import { BountyPage } from "./BountyPage";

vi.mock("../hooks/useReadChain", () => ({ useReadChain: vi.fn() }));
vi.mock("../hooks/useBounties", () => ({ useBounties: vi.fn() }));
vi.mock("../hooks/useBountyDelays", () => ({ useBountyDelays: vi.fn() }));
vi.mock("../hooks/useChainNow", () => ({ useChainNow: vi.fn() }));
vi.mock("../hooks/useIssue", () => ({ useIssue: vi.fn() }));

const USER1: Address = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const DAY = 86400n;
const WEEK = 7n * DAY;
const at = (year: number, month: number, day: number) => BigInt(Date.UTC(year, month - 1, day, 12) / 1000);
const NOW = at(2026, 12, 1); // tests run in UTC
const LINT = 10n ** 18n;
const ISSUE = "https://github.com/acme/vault/issues/3";

const OPEN: BountyView = {
  id: 3n,
  state: 0,
  owner: USER1,
  rewardLadder: [100n * LINT, 200n * LINT, 300n * LINT, 400n * LINT],
  deadline: NOW + 41n * DAY + 5n,
  issueUrl: ISSUE,
  createdAt: NOW - 5n * WEEK,
};
const ENDED: BountyView = { ...OPEN, id: 1n, createdAt: at(2026, 9, 1), deadline: at(2026, 11, 19) };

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

function setup(id: string, bounties: Partial<BountiesResult> = {}) {
  vi.mocked(useReadChain).mockReturnValue(hardhat);
  vi.mocked(useBounties).mockReturnValue({
    bounties: [OPEN, ENDED],
    isLoading: false,
    isFetching: false,
    isError: false,
    refetch: () => {},
    ...bounties,
  });
  vi.mocked(useBountyDelays).mockReturnValue({ registrationDelay: 4n * WEEK, openDelay: 4n * WEEK });
  vi.mocked(useChainNow).mockReturnValue(NOW);
  vi.mocked(useIssue).mockImplementation((url?: string) => ({
    ref: url === undefined ? undefined : parseIssueUrl(url),
    check: { status: "open", title: "Reduce the gas cost of buy" },
    isChecking: false,
  }));
  const router = createMemoryRouter(
    [
      { path: "/", element: <p>bounty list</p> },
      { path: "/bounties/:id", element: <BountyPage /> },
    ],
    { initialEntries: [`/bounties/${id}`] },
  );
  render(<RouterProvider router={router} />);
}

describe("BountyPage", () => {
  beforeEach(() => vi.clearAllMocks());

  it("shows everything about the bounty", () => {
    setup("3");

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("#3 Reduce the gas cost of buy open");
    expect(screen.getByRole("link", { name: "acme/vault#3 ↗" })).toHaveAttribute("href", ISSUE);
    expect(screen.getByText(USER1)).toBeInTheDocument();
    expect(screen.getByText("created Oct 27, 12:00", { exact: false })).toBeInTheDocument();

    const tiers = screen.getAllByRole("columnheader").map((cell) => cell.textContent);
    expect(tiers).toEqual(["tier 1", "tier 2", "tier 3", "tier 4 · max"]);
    const rewards = screen.getAllByRole("cell").map((cell) => cell.textContent);
    expect(rewards).toEqual(["100 LINT", "200 LINT", "300 LINT", "400 LINT"]);

    expect(screen.getByText("reviewers join until Nov 24, 12:00")).toBeInTheDocument();
    expect(screen.getByText("deadline Jan 11, 12:00")).toBeInTheDocument();
    expect(screen.getByText("41 days left")).toBeInTheDocument();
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
    const pasted: BountyView = { ...OPEN, id: 6n, issueUrl: "https://www.github.com/acme/vault/issues/3/#top" };
    setup("6", { bounties: [pasted] });

    expect(screen.getByRole("link", { name: "acme/vault#3 ↗" })).toHaveAttribute("href", ISSUE);
  });

  it("says an ended bounty waits to be closed", () => {
    setup("1");

    expect(screen.getByText("ended Nov 19, 12:00, waiting to be closed")).toBeInTheDocument();
    expect(screen.queryByText(/left$/)).not.toBeInTheDocument();
  });

  it.each(["0", "abc", "1e3", "99"])("says bounty %j doesn't exist, with a way back to the list", (id) => {
    setup(id);

    expect(screen.getByText(`Bounty #${id} doesn't exist.`)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "back to the bounties" })).toHaveAttribute("href", "/");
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
