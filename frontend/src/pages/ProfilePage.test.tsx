import { act, render, screen, within } from "@testing-library/react";
import { useSyncExternalStore } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useBounties } from "../hooks/useBounties";
import { type MySharesResult, useMyShares } from "../hooks/useMyShares";
import { type HistoryResult, useHistory } from "../hooks/useHistory";
import { useReadChain, type ReadChain } from "../hooks/useReadChain";
import { useShopReads } from "../hooks/useShopReads";
import { useTokenBalance } from "../hooks/useTokenBalance";
import type { BountyView } from "../lib/bounties";
import type { ClaimRow } from "../lib/claims";
import { ProfilePage } from "./ProfilePage";

vi.mock("../hooks/useReadChain", () => ({ useReadChain: vi.fn() }));
vi.mock("../hooks/useShopReads", () => ({ useShopReads: vi.fn() }));
vi.mock("../hooks/useHistory", () => ({ useHistory: vi.fn() }));
vi.mock("../hooks/useTokenBalance", () => ({ useTokenBalance: vi.fn() }));
vi.mock("../hooks/useBounties", () => ({ useBounties: vi.fn() }));
vi.mock("../hooks/useMyShares", () => ({ useMyShares: vi.fn() }));
vi.mock("../components/bounty/IssueTitle", () => ({ IssueTitle: ({ url }: { url: string }) => <>{`title of ${url}`}</> }));
// Tested on its own (ClaimButton.test.tsx): here, only what each row gives it.
const claimButton = vi.hoisted(() => vi.fn());
vi.mock("../components/bounty/ClaimButton", () => ({
  ClaimButton: (props: { bountyId: bigint; label: string }) => {
    claimButton(props);
    return <button type="button">{`${props.label} #${props.bountyId}`}</button>;
  },
}));

const USER1 = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const USER2 = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC";
const HASH = `0x${"ab".repeat(32)}` as const;

const connectedOnSepolia: ReadChain = {
  chainId: 11155111,
  chainName: "Sepolia",
  account: USER1,
  isConnected: true,
  isWrongNetwork: false,
  deployment: {
    shop: "0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512",
    lintToken: "0xCafac3dD18aC6c6e92c921884f9E4176737C052c",
    bountyManager: "0x5FbDB2315678afecb367f032d93F642f64180aa3", shopDeployBlock: 2n, bountyManagerDeployBlock: 1n,
  },
  defaultChainName: "Sepolia",
  switchToDefault: () => {},
};

const LINT = 10n ** 18n;
const bountyView = (id: bigint, state: number): BountyView => ({
  id,
  state,
  owner: USER1,
  rewardLadder: [100n * LINT, 200n * LINT, 300n * LINT, 400n * LINT],
  reviewerSeats: 3,
  reviewersJoined: 3,
  reviewerFee: 5n * LINT,
  hunterStake: 5n * LINT,
  issueUrl: `https://github.com/PO-software/decentralized-bounty-testing/issues/${id}`,
  createdAt: 1_790_000_000n,
  registrationEnd: 1_792_000_000n,
  deadline: 1_798_000_000n,
  reviewEnd: 1_800_000_000n,
  winningSubmissionId: 2n,
  bestScore: 2,
  submissionCount: 1n,
});
const B6 = bountyView(6n, 3);
const B3 = bountyView(3n, 3);
const ROWS: ClaimRow[] = [
  { bounty: B6, share: { role: "hunter", submissionId: 2n }, amount: 205n * LINT },
  { bounty: B3, share: { role: "owner" }, amount: 200n * LINT },
];

function setup(
  overrides: {
    read?: Partial<ReadChain>;
    history?: Partial<HistoryResult>;
    balance?: bigint;
    shares?: Partial<MySharesResult>;
    bountiesError?: boolean;
  } = {},
) {
  // A tiny store, so a wallet switch re-renders the page like wagmi's store does.
  let current: ReadChain = { ...connectedOnSepolia, ...overrides.read };
  const listeners = new Set<() => void>();
  vi.mocked(useReadChain).mockImplementation(() =>
    useSyncExternalStore(
      (listener) => (listeners.add(listener), () => listeners.delete(listener)),
      () => current,
    ),
  );
  vi.mocked(useTokenBalance).mockReturnValue("balance" in overrides ? overrides.balance : 750n * 10n ** 18n);
  vi.mocked(useShopReads).mockReturnValue({ rate: 1000n, symbol: "LINT", refetchBalances: async () => {} });
  vi.mocked(useHistory).mockReturnValue({ rows: [], isLoading: false, isError: false, ...overrides.history });
  vi.mocked(useBounties).mockReturnValue({
    bounties: overrides.bountiesError ? undefined : [B6, B3],
    isLoading: false,
    isFetching: false,
    isError: overrides.bountiesError ?? false,
    refetch: () => {},
  });
  vi.mocked(useMyShares).mockReturnValue({ rows: [], isLoading: false, isError: false, refetch: () => {}, ...overrides.shares });
  const router = createMemoryRouter(
    [
      { path: "/profile", element: <ProfilePage /> },
      { path: "/shop", element: <p>shop page</p> },
    ],
    { initialEntries: ["/profile"] },
  );
  render(<RouterProvider router={router} />);
  /** Simulates the wallet switching account. */
  const switchAccount = (account: string) => {
    current = { ...current, account: account as `0x${string}` };
    act(() => listeners.forEach((listener) => listener()));
  };
  return Object.assign(router, { switchAccount });
}

describe("ProfilePage", () => {
  beforeEach(() => vi.clearAllMocks());

  it("shows the connected wallet's history, without the address in the URL", () => {
    const router = setup();

    expect(screen.getByRole("heading", { name: "Your profile" })).toBeInTheDocument();
    expect(screen.getByText(USER1)).toBeInTheDocument();
    expect(useHistory).toHaveBeenCalledWith(expect.objectContaining({ account: USER1 }), [B6, B3], 1000n);
    expect(router.state.location.pathname).toBe("/profile");
  });

  it("titles the page Your profile, with To claim above History", () => {
    setup();

    const headings = screen.getAllByRole("heading").map((heading) => heading.textContent);
    expect(headings).toEqual(["Your profile", "To claim", "History"]);
  });

  it("gives To claim and History their own boxes", () => {
    setup({ shares: { rows: ROWS } });

    expect(within(screen.getByRole("region", { name: "To claim" })).getByRole("table", { name: "To claim" })).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "History" })).getByText("no transactions yet")).toBeInTheDocument();
  });

  it("lists each share left to claim, newest bounty first: bounty, role, amount, Claim", () => {
    setup({ shares: { rows: ROWS } });

    const table = screen.getByRole("table", { name: "To claim" });
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows.map((row) => row.textContent)).toEqual([
      "#6 title of https://github.com/PO-software/decentralized-bounty-testing/issues/6hunter205 LINTClaim #6",
      "#3 title of https://github.com/PO-software/decentralized-bounty-testing/issues/3owner200 LINTClaim #3",
    ]);
    expect(within(rows[0]).getByRole("link", { name: /#6/ })).toHaveAttribute("href", "/bounties/6");
    expect(useMyShares).toHaveBeenCalledWith(expect.objectContaining({ account: USER1 }), [B6, B3]);
  });

  it("gives each row its own Claim button, for its own bounty and share", () => {
    setup({ shares: { rows: ROWS } });

    expect(claimButton.mock.calls.map(([props]) => [props.bountyId, props.share, props.label])).toEqual([
      [6n, { role: "hunter", submissionId: 2n }, "Claim"],
      [3n, { role: "owner" }, "Claim"],
    ]);
  });

  it("says nothing to claim when nothing is left", () => {
    setup();

    expect(screen.getByText("nothing to claim")).toBeInTheDocument();
    expect(claimButton).not.toHaveBeenCalled();
  });

  it("says while the shares load", () => {
    setup({ shares: { rows: undefined, isLoading: true } });
    expect(screen.getByText("loading your shares…")).toBeInTheDocument();
  });

  it("says it couldn't load what can be claimed when the bounties themselves can't be read", () => {
    setup({ bountiesError: true, shares: { rows: undefined } });

    const alerts = screen.getAllByRole("alert").map((alert) => alert.textContent);
    expect(alerts).toContain("Couldn't load what you can claim. Try again later.");
    expect(alerts).toContain("Couldn't load the history. Try again later."); // its amounts come from the bounties
    expect(screen.queryByText("loading your shares…")).not.toBeInTheDocument();
  });

  it("says it couldn't load what can be claimed", () => {
    setup({ shares: { rows: undefined, isError: true } });

    expect(screen.getByRole("alert")).toHaveTextContent("Couldn't load what you can claim. Try again later.");
  });

  it("follows the wallet when it switches (or reconnects with another) account", () => {
    const router = setup();

    router.switchAccount(USER2);

    expect(screen.getByText(USER2)).toBeInTheDocument();
    expect(screen.queryByText(USER1)).not.toBeInTheDocument();
    expect(useHistory).toHaveBeenLastCalledWith(expect.objectContaining({ account: USER2 }), [B6, B3], 1000n);
    expect(useTokenBalance).toHaveBeenLastCalledWith(expect.anything(), USER2);
  });

  it("shows loading", () => {
    setup({ history: { rows: undefined, isLoading: true } });

    expect(screen.getByText("loading the history…")).toBeInTheDocument();
  });

  it("shows an error", () => {
    setup({ history: { rows: undefined, isError: true } });

    expect(screen.getByRole("alert")).toHaveTextContent("Couldn't load the history. Try again later.");
  });

  it("shows an empty history with a link to the shop", () => {
    setup();

    expect(screen.getByText("no transactions yet")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "buy LINT in the shop" })).toHaveAttribute("href", "/shop");
  });

  it("lists every kind of row with its sentence, signed amount and proof", () => {
    const at = (block: bigint, logIndex = 0) => ({
      txHash: `0x${block.toString(16).padStart(64, "0")}` as const,
      blockNumber: block,
      logIndex,
      timestamp: 1_794_149_520n + block * 60n,
    });
    setup({
      history: {
        rows: [
          { ...at(9n), kind: "claimed", bountyId: 1n, what: "reward + stake", delta: 2550n * LINT },
          { ...at(8n), kind: "claimed", bountyId: 2n, what: "reviewer fee", delta: 100n * LINT },
          { ...at(7n), kind: "claimed", bountyId: 3n, what: "owner refund", delta: 10000n * LINT },
          { ...at(6n), kind: "claimed", bountyId: 1n, what: "stake back", delta: 50n * LINT },
          { ...at(5n), kind: "stake", bountyId: 1n, submissionId: 3n, delta: -50n * LINT, burned: true },
          { ...at(4n), kind: "stake", bountyId: 4n, submissionId: 1n, delta: -50n * LINT, burned: false },
          { ...at(3n), kind: "created", bountyId: 3n, creationFee: 10n * LINT, delta: -10310n * LINT },
          { ...at(2n), kind: "created", bountyId: 5n, creationFee: 0n, delta: -415n * LINT },
          { ...at(0n), kind: "bought", eth: 5n * 10n ** 17n, delta: 500n * LINT },
        ],
      },
    });

    const table = screen.getByRole("table", { name: "History" });
    const rows = within(table).getAllByRole("row").slice(1);
    const cells = rows.map((row) => within(row).getAllByRole("cell").map((cell) => cell.textContent));
    expect(cells.map(([, what, lint]) => [what, lint])).toEqual([
      ["claimed · bounty #1, reward + stake", "+2,550 LINT"],
      ["claimed · bounty #2, reviewer fee", "+100 LINT"],
      ["claimed · bounty #3, owner refund", "+10,000 LINT"],
      ["claimed · bounty #1, stake back", "+50 LINT"],
      ["stake · bounty #1, submission #3 · burned", "−50 LINT"],
      ["stake · bounty #4, submission #1", "−50 LINT"],
      ["created bounty #3 · reward + fees locked · creation fee burned", "−10,310 LINT"],
      ["created bounty #5 · reward + fees locked", "−415 LINT"],
      ["bought · paid 0.5 ETH", "+500 LINT"],
    ]);
    expect(cells[8][0]).toBe("Nov 8, 14:52");
    expect(within(rows[8]).getByRole("link", { name: /etherscan/i })).toHaveAttribute(
      "href",
      `https://sepolia.etherscan.io/tx/${at(0n).txHash}`,
    );
  });

  it("links each bounty number to its page", () => {
    setup({
      history: {
        rows: [
          {
            txHash: HASH,
            blockNumber: 3n,
            logIndex: 0,
            timestamp: 1_794_149_520n,
            kind: "created",
            bountyId: 3n,
            creationFee: 10n * LINT,
            delta: -10310n * LINT,
          },
        ],
      },
    });

    const table = screen.getByRole("table", { name: "History" });
    expect(within(table).getByRole("link", { name: "bounty #3" })).toHaveAttribute("href", "/bounties/3");
  });

  it("shows the connected wallet's token balance", () => {
    setup();

    expect(screen.getByText("balance")).toBeInTheDocument();
    expect(screen.getByText("750 LINT")).toBeInTheDocument();
    expect(useTokenBalance).toHaveBeenCalledWith(expect.anything(), USER1);
  });

  it("shows — while the balance is unknown", () => {
    setup({ balance: undefined });

    expect(screen.getByText("—")).toBeInTheDocument();
  });

  it("says when the shop isn't deployed on the chain", () => {
    setup({ read: { deployment: undefined } });

    expect(screen.getByText("The shop isn't deployed on Sepolia yet.")).toBeInTheDocument();
  });
});
