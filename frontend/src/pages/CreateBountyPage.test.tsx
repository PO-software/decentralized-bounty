import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { useSyncExternalStore } from "react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import type { Address } from "viem";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { type BountiesResult, useBounties } from "../hooks/useBounties";
import { useBountyRules } from "../hooks/useBountyRules";
import { useChainNow } from "../hooks/useChainNow";
import { useCreateBounty } from "../hooks/useCreateBounty";
import { useIssue } from "../hooks/useIssue";
import { type ReadChain, useReadChain } from "../hooks/useReadChain";
import { useTokenBalance } from "../hooks/useTokenBalance";
import type { TxState } from "../hooks/useTx";
import type { BountyView } from "../lib/bounties";
import type { IssueCheck } from "../lib/github";
import { parseIssueUrl } from "../lib/issueUrl";
import { CreateBountyPage } from "./CreateBountyPage";

const mocks = vi.hoisted(() => ({ create: vi.fn(), reset: vi.fn(), switchToDefault: vi.fn() }));

vi.mock("../hooks/useReadChain", () => ({ useReadChain: vi.fn() }));
vi.mock("../hooks/useIssue", () => ({ useIssue: vi.fn() }));
vi.mock("../hooks/useBountyRules", () => ({ useBountyRules: vi.fn() }));
vi.mock("../hooks/useBounties", () => ({ useBounties: vi.fn() }));
vi.mock("../hooks/useChainNow", () => ({ useChainNow: vi.fn() }));
vi.mock("../hooks/useCreateBounty", () => ({ useCreateBounty: vi.fn() }));
vi.mock("../hooks/useTokenBalance", () => ({ useTokenBalance: vi.fn() }));

const USER1: Address = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const WEEK = 7n * 86400n;
const NOW = BigInt(Date.UTC(2026, 11, 1, 12) / 1000); // Dec 1, 2026 12:00 UTC (tests run in UTC)
const LINT = 10n ** 18n;
const TYPED_URL = "https://www.github.com/acme/vault/issues/12/";
const ISSUE = "https://github.com/acme/vault/issues/12";
// Feb 1, 2027 12:00 is 62 days after now; the earliest allowed is Jan 26, 2027 12:10.
const DEADLINE = "2027-02-01T12:00";
const DELAY = 62n * 86400n;

const connected: ReadChain = {
  chainId: 31337,
  chainName: "Hardhat",
  account: USER1,
  isConnected: true,
  isWrongNetwork: false,
  deployment: {
    shop: "0xCf7Ed3AccA5a467e9e704C703E8D87F634fB0Fc9",
    lintToken: "0xd8058efe0198ae9dD7D563e1b4938Dcbc86A1F81",
    bountyManager: "0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0",
    shopDeployBlock: 3n,
    bountyManagerDeployBlock: 2n,
  },
  defaultChainName: "Hardhat",
  switchToDefault: mocks.switchToDefault,
};

/** The chain's "now", which the real useChainNow re-renders on; tests move it with `clock.set`. */
const clock = {
  now: NOW,
  listeners: new Set<() => void>(),
  set(value: bigint) {
    clock.now = value;
    clock.listeners.forEach((listener) => listener());
  },
};
const subscribe = (listener: () => void) => {
  clock.listeners.add(listener);
  return () => clock.listeners.delete(listener);
};

type Overrides = {
  read?: Partial<ReadChain>;
  github?: IssueCheck | "checking";
  balance?: bigint;
  maxReviewers?: number;
  approval?: TxState<{ amount: bigint }>;
  tx?: TxState<{ id: bigint }>;
  bounties?: Partial<BountiesResult>;
};

/** An existing bounty on the issue the tests type (stored in another form of its URL), open at NOW. */
const existingBounty = (p: Partial<BountyView> = {}): BountyView => ({
  id: 3n,
  state: 0,
  owner: USER1,
  rewardLadder: [100n * LINT, 200n * LINT, 300n * LINT, 400n * LINT],
  reviewerSeats: 3,
  reviewersJoined: 0,
  reviewerStake: 20n * LINT,
  hunterStake: 5n * LINT,
  reviewerFee: 5n * LINT,
  issueUrl: "https://github.com/ACME/Vault/issues/12",
  createdAt: NOW - 5n * WEEK,
  registrationEnd: NOW - 1n * WEEK,
  deadline: NOW + 4n * WEEK,
  ...p,
});

function setup(overrides: Overrides = {}) {
  vi.mocked(useReadChain).mockReturnValue({ ...connected, ...overrides.read });
  vi.mocked(useBountyRules).mockReturnValue({
    registrationDelay: 4n * WEEK,
    openDelay: 4n * WEEK,
    minReviewers: 3,
    maxReviewers: overrides.maxReviewers ?? 5,
    minFee: 5n * LINT,
    refetch: () => {},
  });
  clock.now = NOW;
  vi.mocked(useChainNow).mockImplementation(() => useSyncExternalStore(subscribe, () => clock.now));
  vi.mocked(useTokenBalance).mockReturnValue(overrides.balance ?? 1000n * LINT);
  vi.mocked(useBounties).mockReturnValue({
    bounties: [],
    isLoading: false,
    isFetching: false,
    isError: false,
    refetch: () => {},
    ...overrides.bounties,
  });
  vi.mocked(useCreateBounty).mockReturnValue({
    approval: overrides.approval ?? { status: "idle" },
    state: overrides.tx ?? { status: "idle" },
    create: mocks.create,
    reset: mocks.reset,
  });
  const github = overrides.github ?? { status: "open", title: "Reduce the gas cost of buy" };
  vi.mocked(useIssue).mockImplementation((url?: string) => {
    const ref = url === undefined ? undefined : parseIssueUrl(url);
    if (!ref) return { ref, check: undefined, isChecking: false };
    return github === "checking" ? { ref, check: undefined, isChecking: true } : { ref, check: github, isChecking: false };
  });
  const router = createMemoryRouter(
    [
      { path: "/bounties/new", element: <CreateBountyPage /> },
      { path: "/bounties/:id", element: <p>bounty page</p> },
    ],
    { initialEntries: ["/bounties/new"] },
  );
  render(<RouterProvider router={router} />);
  return { router, user: userEvent.setup() };
}

const urlField = () => screen.getByRole("textbox", { name: "GitHub issue URL" });
const tierField = (n: number) => screen.getByRole("textbox", { name: n === 4 ? "tier 4 · max" : `tier ${n}` });
const deadlineField = () => screen.getByLabelText("deadline");
const reviewersField = () => screen.getByRole("combobox", { name: "reviewers · odd, so the median is a real score" });
const feeField = () => screen.getByRole("textbox", { name: "fee per reviewer (LINT)" });
const createButton = () => screen.getByRole("button", { name: "create bounty" });

async function fillIn(
  user: ReturnType<typeof userEvent.setup>,
  { tiers = ["100", "200", "300", "400"], fee = "5", deadline = DEADLINE } = {},
) {
  await user.type(urlField(), TYPED_URL);
  for (const [i, value] of tiers.entries()) await user.type(tierField(i + 1), value);
  if (fee !== "") await user.type(feeField(), fee);
  fireEvent.change(deadlineField(), { target: { value: deadline } });
}

describe("CreateBountyPage", () => {
  beforeEach(() => vi.clearAllMocks());

  it("creates the bounty with the issue, the four tiers, the delay to the chosen deadline, the reviewers and their fee", async () => {
    const { user } = setup();
    await fillIn(user);

    await user.click(createButton());

    expect(mocks.create).toHaveBeenCalledWith(
      {
        issueUrl: ISSUE,
        tiers: [100n * LINT, 200n * LINT, 300n * LINT, 400n * LINT],
        delay: DELAY,
        reviewers: 3,
        fee: 5n * LINT,
      },
      expect.any(Function),
    );
  });

  it("offers the odd reviewer counts the contract allows, the smallest first", async () => {
    setup({ maxReviewers: 9 });

    expect(reviewersField()).toHaveValue("3");
    expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual(["3", "5", "7", "9"]);
  });

  it("creates the bounty with the chosen number of reviewers", async () => {
    const { user } = setup();
    await fillIn(user);

    await user.selectOptions(reviewersField(), "5");
    await user.click(createButton());

    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ reviewers: 5 }), expect.any(Function));
  });

  it("tells the minimum fee before it's typed", () => {
    setup();

    expect(feeField()).toHaveAccessibleDescription("at least 5 LINT, paid whatever the outcome");
  });

  it("refuses a fee below the minimum and keeps the button disabled", async () => {
    const { user } = setup();
    await fillIn(user, { fee: "4.5" });

    expect(feeField()).toHaveAttribute("aria-invalid", "true");
    expect(feeField()).toHaveAccessibleDescription("At least 5 LINT per reviewer");
    expect(createButton()).toBeDisabled();
  });

  it("waits for the fee before allowing creation", async () => {
    const { user } = setup();
    await fillIn(user, { fee: "" });

    expect(createButton()).toBeDisabled();
  });

  it("shows what the bounty locks: the max reward plus one fee per reviewer", async () => {
    const { user } = setup();
    await fillIn(user, { fee: "10" });
    await user.selectOptions(reviewersField(), "5");

    expect(screen.getByText("to lock")).toBeInTheDocument();
    expect(screen.getByText("450 LINT")).toBeInTheDocument();
    expect(screen.getByText("400 max reward + 5 × 10 reviewer fee")).toBeInTheDocument();
  });

  it("blocks creating when the wallet holds less LINT than the bounty locks, and points to the shop", async () => {
    const { user } = setup({ balance: 414n * LINT });
    await fillIn(user);

    expect(screen.getByText(/You have only 414 LINT\./)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Buy LINT in the shop" })).toHaveAttribute("href", "/shop");
    expect(createButton()).toBeDisabled();
  });

  it("allows creating with exactly the LINT the bounty locks", async () => {
    const { user } = setup({ balance: 415n * LINT });
    await fillIn(user);

    expect(screen.queryByText(/You have only/)).not.toBeInTheDocument();
    expect(createButton()).toBeEnabled();
  });

  it("says the wallet asks for an approval first", async () => {
    const { user } = setup();
    await fillIn(user);

    expect(
      screen.getByText(
        "Your wallet asks you to approve the 415 LINT first (unless you already did), then to create the bounty.",
      ),
    ).toBeInTheDocument();
  });

  it("disables creating while the approval is pending", async () => {
    const { user } = setup({ approval: { status: "wallet" } });
    await fillIn(user);

    expect(screen.getAllByRole("status")[0]).toHaveTextContent("confirm in your wallet…");
    expect(createButton()).toBeDisabled();
  });

  it("shows the approval done while the creation waits for the wallet", () => {
    setup({
      approval: { status: "success", hash: `0x${"ab".repeat(32)}`, result: { amount: 415n * LINT } },
      tx: { status: "wallet" },
    });

    const [approvalStatus, creationStatus] = screen.getAllByRole("status");
    expect(approvalStatus).toHaveTextContent("✓ 415 LINT approved for the bounty.");
    expect(creationStatus).toHaveTextContent("confirm in your wallet…");
  });

  it("shows why the approval failed", () => {
    setup({ approval: { status: "error", message: "You rejected the transaction in your wallet. Nothing was spent." } });

    expect(screen.getByRole("alert")).toHaveTextContent("You rejected the transaction in your wallet. Nothing was spent.");
  });

  it("shows the issue title once GitHub finds it open", async () => {
    const { user } = setup();

    await user.type(urlField(), TYPED_URL);

    expect(screen.getByText("✓ Reduce the gas cost of buy · open issue")).toBeInTheDocument();
  });

  it("explains an address that isn't a GitHub issue", async () => {
    const { user } = setup();

    await user.type(urlField(), "https://github.com/acme/vault/pull/3");

    expect(screen.getByText("Enter a GitHub issue URL, like https://github.com/owner/repo/issues/12")).toBeInTheDocument();
  });

  it("blocks an issue that doesn't exist", async () => {
    const { user } = setup({ github: { status: "not-found" } });
    await fillIn(user);

    expect(screen.getByText("No issue at this address.")).toBeInTheDocument();
    expect(createButton()).toBeDisabled();
  });

  it("blocks a closed issue", async () => {
    const { user } = setup({ github: { status: "closed", title: "Old" } });
    await fillIn(user);

    expect(screen.getByText("This issue is closed.")).toBeInTheDocument();
    expect(createButton()).toBeDisabled();
  });

  it("waits for GitHub's answer before allowing creation", async () => {
    const { user } = setup({ github: "checking" });
    await fillIn(user);

    expect(screen.getByText("checking the issue on GitHub…")).toBeInTheDocument();
    expect(createButton()).toBeDisabled();
  });

  it("warns but allows when GitHub can't be reached", async () => {
    const { user } = setup({ github: { status: "unreachable" } });
    await fillIn(user);

    expect(
      screen.getByText(
        "Couldn't check the issue on GitHub (limit of 60 checks per hour). You can still create the bounty.",
      ),
    ).toBeInTheDocument();
    expect(createButton()).toBeEnabled();
  });

  it("shows the field's message for a bad tier and keeps the button disabled", async () => {
    const { user } = setup();
    await fillIn(user, { tiers: ["100", "200", "150", "400"] });

    expect(screen.getByText("Tier 3 must be above tier 2")).toBeInTheDocument();
    expect(createButton()).toBeDisabled();
  });

  it("shows what each tier will be, so a thousands separator can't go unnoticed", async () => {
    const { user } = setup();

    await user.type(tierField(1), "1,000");
    await user.type(tierField(2), "1000");

    // The comma is a decimal separator (French keyboards): "1,000" is 1 LINT.
    expect(screen.getByText("= 1 LINT")).toBeInTheDocument();
    expect(screen.getByText("= 1,000 LINT")).toBeInTheDocument();
  });

  it("keeps a tier's name when it shows an error, and marks it invalid", async () => {
    const { user } = setup();
    await fillIn(user, { tiers: ["100", "200", "150", "400"] });

    expect(tierField(3)).toHaveAttribute("aria-invalid", "true");
    expect(tierField(3)).toHaveAccessibleDescription("Tier 3 must be above tier 2");
    expect(tierField(2)).toHaveAttribute("aria-invalid", "false");
  });

  it("refuses a deadline before the minimum, and offers the minimum in the picker", async () => {
    const { user } = setup();
    await fillIn(user, { deadline: "2027-01-20T12:00" });

    expect(screen.getByText("The deadline must be after Jan 26, 12:10 (at least 8 weeks from now).")).toBeInTheDocument();
    expect(deadlineField()).toHaveAttribute("min", "2027-01-26T12:10");
    expect(createButton()).toBeDisabled();
  });

  it("blocks the create button once the chosen deadline falls below the minimum", async () => {
    const { user } = setup();
    await fillIn(user, { deadline: "2027-01-26T12:30" });
    expect(createButton()).toBeEnabled();

    act(() => clock.set(NOW + 3600n));

    expect(createButton()).toBeDisabled();
    expect(screen.getByText("The deadline must be after Jan 26, 13:10 (at least 8 weeks from now).")).toBeInTheDocument();
  });

  it("shows the timeline preview for a valid deadline", async () => {
    const { user } = setup();
    await fillIn(user);

    expect(screen.getByText("reviewers join until Dec 29, 12:00")).toBeInTheDocument();
    expect(screen.getByText("deadline Feb 1, 12:00")).toBeInTheDocument();
  });

  it("shows the LINT balance next to the rewards", () => {
    setup({ balance: 1000n * LINT });

    expect(screen.getByText("you have 1,000 LINT")).toBeInTheDocument();
  });

  it("goes to the new bounty's page once created", async () => {
    const { user, router } = setup();
    await fillIn(user);
    await user.click(createButton());

    const onCreated = mocks.create.mock.calls[0][1] as (id: bigint) => void;
    await act(async () => onCreated(7n));

    expect(router.state.location.pathname).toBe("/bounties/7");
  });

  it("disables creating while the transaction is pending", async () => {
    const { user } = setup({ tx: { status: "wallet" } });
    await fillIn(user);

    expect(screen.getAllByRole("status")[1]).toHaveTextContent("confirm in your wallet…");
    expect(createButton()).toBeDisabled();
  });

  it("shows why the creation failed", () => {
    setup({ tx: { status: "error", message: "The deadline is too close: pick a later date." } });

    expect(screen.getByRole("alert")).toHaveTextContent("The deadline is too close: pick a later date.");
  });

  it("on another network, offers to switch instead of creating", async () => {
    const { user } = setup({ read: { isWrongNetwork: true } });

    await user.click(screen.getByRole("button", { name: "switch to Hardhat" }));

    expect(mocks.switchToDefault).toHaveBeenCalledOnce();
    expect(screen.queryByRole("button", { name: "create bounty" })).not.toBeInTheDocument();
  });
  describe("one active bounty per issue", () => {
    it("blocks an issue that an open bounty already covers, linking to it", async () => {
      const { user } = setup({ bounties: { bounties: [existingBounty()] } });
      await fillIn(user);

      const hint = screen.getByText(/This issue already has an active bounty:/);
      expect(hint).toHaveTextContent(
        "This issue already has an active bounty: #3 (open). A new one can be created once it is closed or cancelled.",
      );
      expect(within(hint).getByRole("link", { name: "#3" })).toHaveAttribute("href", "/bounties/3");
      expect(createButton()).toBeDisabled();
    });

    it("also blocks while that bounty waits for reviewers, or has ended but isn't closed yet", async () => {
      const joining = existingBounty({ id: 4n, registrationEnd: NOW + WEEK });
      const ended = existingBounty({ id: 5n, deadline: NOW - 1n });
      const { user } = setup({ bounties: { bounties: [joining, ended] } });
      await fillIn(user);

      expect(screen.getByText(/This issue already has an active bounty:/)).toHaveTextContent("#4 (reviewers join)");
      expect(createButton()).toBeDisabled();
    });

    it("allows a new bounty once the earlier ones are closed or cancelled", async () => {
      const closed = existingBounty({ state: 2 });
      const cancelled = existingBounty({ id: 4n, state: 3 });
      const { user } = setup({ bounties: { bounties: [cancelled, closed] } });
      await fillIn(user);

      expect(screen.queryByText(/already has an active bounty/)).not.toBeInTheDocument();
      expect(createButton()).toBeEnabled();
    });

    it("isn't blocked by a bounty on another issue", async () => {
      const other = existingBounty({ issueUrl: "https://github.com/acme/vault/issues/13" });
      const { user } = setup({ bounties: { bounties: [other] } });
      await fillIn(user);

      expect(createButton()).toBeEnabled();
    });

    it("waits for the existing bounties before allowing creation", async () => {
      const { user } = setup({ bounties: { bounties: undefined, isLoading: true } });
      await fillIn(user);

      expect(screen.getByText("checking for an existing bounty on this issue…")).toBeInTheDocument();
      expect(createButton()).toBeDisabled();
    });

    it("warns but allows creation when the existing bounties can't be read", async () => {
      const { user } = setup({ bounties: { bounties: undefined, isError: true } });
      await fillIn(user);

      expect(screen.getByText("Couldn't check whether this issue already has a bounty.")).toBeInTheDocument();
      expect(createButton()).toBeEnabled();
    });
  });
});
