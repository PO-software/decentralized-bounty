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
import { usePrivileged } from "../hooks/usePrivileged";
import { type ReadChain, useReadChain } from "../hooks/useReadChain";
import { useTokenBalance } from "../hooks/useTokenBalance";
import type { TxState } from "../hooks/useTx";
import type { BountyRules } from "../hooks/useBountyRules";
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
vi.mock("../hooks/usePrivileged", () => ({ usePrivileged: vi.fn() }));

const USER1: Address = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const WEEK = 7n * 86400n;
const NOW = BigInt(Date.UTC(2026, 11, 1, 12) / 1000); // Dec 1, 2026 12:00 UTC (tests run in UTC)
const LINT = 10n ** 18n;
const TYPED_URL = "https://www.github.com/PO-software/decentralized-bounty-testing/issues/1/";
const ISSUE = "https://github.com/PO-software/decentralized-bounty-testing/issues/1";
const DAY = 86400n;
// The admin's rules: reviewers join for 4 weeks (until Tue Dec 29, 2026), then at least 4 weeks of
// submissions (deadline Tue Jan 26, 2027) and 3 days of review (until Fri Jan 29, 2027).
const MIN_SUBMISSION = 4n * WEEK;
const MIN_REVIEW = 3n * DAY;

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
  rules?: Partial<BountyRules>;
  /** The connected wallet's role that bars it from creating: the admin, or a reviewer in the pool. */
  privileged?: "admin" | "reviewer";
};

/** An existing bounty on the issue the tests type (stored in another form of its URL), open at NOW. */
const existingBounty = (p: Partial<BountyView> = {}): BountyView => ({
  id: 3n,
  state: 1,
  owner: USER1,
  rewardLadder: [100n * LINT, 200n * LINT, 300n * LINT, 400n * LINT],
  reviewerSeats: 3,
  reviewersJoined: 0,
  hunterStake: 5n * LINT,
  reviewerFee: 5n * LINT,
  issueUrl: "https://github.com/PO-SOFTWARE/Decentralized-Bounty-Testing/issues/1",
  createdAt: NOW - 5n * WEEK,
  registrationEnd: NOW - 1n * WEEK,
  deadline: NOW + 4n * WEEK,
  reviewEnd: NOW + 5n * WEEK,
  winningSubmissionId: 0n,
  bestScore: 0,
  submissionCount: 1n,
  ...p,
});

function setup(overrides: Overrides = {}) {
  vi.mocked(useReadChain).mockReturnValue({ ...connected, ...overrides.read });
  vi.mocked(useBountyRules).mockReturnValue({
    registrationDelay: 4n * WEEK,
    openDelay: MIN_SUBMISSION,
    reviewDelay: MIN_REVIEW,
    minReviewers: 3,
    maxReviewers: overrides.maxReviewers ?? 5,
    minFee: 5n * LINT,
    creationFee: 10n * LINT,
    refetch: () => {},
    ...overrides.rules,
  });
  clock.now = NOW;
  vi.mocked(useChainNow).mockImplementation(() => useSyncExternalStore(subscribe, () => clock.now));
  vi.mocked(useTokenBalance).mockReturnValue(overrides.balance ?? 1000n * LINT);
  vi.mocked(usePrivileged).mockReturnValue({ role: overrides.privileged, isLoading: false });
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
const deadlinePicker = () => screen.getByLabelText("deadline");
const reviewPicker = () => screen.getByLabelText("review ends");
const submissionButton = (name: string) =>
  within(screen.getByRole("group", { name: "submission length" })).getByRole("button", { name });
const reviewButton = (name: string) =>
  within(screen.getByRole("group", { name: "review length" })).getByRole("button", { name });
const pressed = (group: string) =>
  within(screen.getByRole("group", { name: group }))
    .queryAllByRole("button", { pressed: true })
    .map((button) => button.textContent);
const reviewersField = () => screen.getByRole("combobox", { name: "reviewers · an odd number" });
const feeField = () => screen.getByRole("textbox", { name: "fee per reviewer (LINT)" });
const createButton = () => screen.getByRole("button", { name: "create bounty" });

async function fillIn(
  user: ReturnType<typeof userEvent.setup>,
  { tiers = ["100", "200", "300", "400"], fee = "5" } = {},
) {
  await user.type(urlField(), TYPED_URL);
  for (const [i, value] of tiers.entries()) await user.type(tierField(i + 1), value);
  if (fee !== "") await user.type(feeField(), fee);
}

describe("CreateBountyPage", () => {
  beforeEach(() => vi.clearAllMocks());

  it("creates the bounty with the issue, the four tiers, the minimum submission and review lengths, the reviewers and their fee", async () => {
    const { user } = setup();
    await fillIn(user);

    await user.click(createButton());

    expect(mocks.create).toHaveBeenCalledWith(
      {
        issueUrl: ISSUE,
        tiers: [100n * LINT, 200n * LINT, 300n * LINT, 400n * LINT],
        openDelay: MIN_SUBMISSION,
        reviewDelay: MIN_REVIEW,
        reviewers: 3,
        fee: 5n * LINT,
        creationFee: 10n * LINT,
      },
      expect.any(Function),
    );
  });

  it.each([
    ["admin", "The admin wallet can't create bounties."],
    ["reviewer", "Wallets in the reviewer pool can't create bounties."],
  ] as const)("turns the %s away with the reason, instead of the form", (privileged, reason) => {
    setup({ privileged });

    expect(screen.getByRole("heading", { level: 1, name: "Create a bounty" })).toBeInTheDocument();
    expect(screen.getByText(reason)).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "GitHub issue URL" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "create bounty" })).not.toBeInTheDocument();
  });

  it("splits the form into boxes: Issue, Rewards, Reviewers, Schedule", () => {
    setup();

    expect(within(screen.getByRole("region", { name: "Issue" })).getByRole("textbox", { name: "GitHub issue URL" })).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Rewards" })).getAllByRole("textbox")).toHaveLength(4);
    const reviewers = screen.getByRole("region", { name: "Reviewers" });
    expect(within(reviewers).getByRole("combobox", { name: "reviewers · an odd number" })).toBeInTheDocument();
    expect(within(reviewers).getByRole("textbox", { name: "fee per reviewer (LINT)" })).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Schedule" })).getByRole("group", { name: "submission length" })).toBeInTheDocument();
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

  it("shows what creating the bounty takes: the max reward, one fee per reviewer and the creation fee, never refunded", async () => {
    const { user } = setup();
    await fillIn(user, { fee: "10" });
    await user.selectOptions(reviewersField(), "5");

    expect(screen.getByText("to pay")).toBeInTheDocument();
    expect(screen.getByText("460 LINT")).toBeInTheDocument();
    expect(
      screen.getByText("400 max reward + 5 × 10 reviewer fee + 10 creation fee (burned, never refunded)"),
    ).toBeInTheDocument();
  });

  it("leaves the creation fee out when the admin set it to 0", async () => {
    const { user } = setup({ rules: { creationFee: 0n } });
    await fillIn(user);

    expect(screen.getByText("415 LINT")).toBeInTheDocument();
    expect(screen.getByText("400 max reward + 3 × 5 reviewer fee")).toBeInTheDocument();
  });

  it("waits for the creation fee before allowing creation", async () => {
    const { user } = setup({ rules: { creationFee: undefined } });
    await fillIn(user);

    expect(screen.queryByText("to pay")).not.toBeInTheDocument();
    expect(createButton()).toBeDisabled();
  });

  it("blocks creating when the wallet holds less LINT than creating the bounty takes, and points to the shop", async () => {
    const { user } = setup({ balance: 424n * LINT });
    await fillIn(user);

    expect(screen.getByText(/You have only 424 LINT\./)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Buy LINT in the shop" })).toHaveAttribute("href", "/shop");
    expect(createButton()).toBeDisabled();
  });

  it("allows creating with exactly the LINT creating the bounty takes, creation fee included", async () => {
    const { user } = setup({ balance: 425n * LINT });
    await fillIn(user);

    expect(screen.queryByText(/You have only/)).not.toBeInTheDocument();
    expect(createButton()).toBeEnabled();
  });

  it("keeps in a bubble that the wallet asks for an approval first", async () => {
    const { user } = setup();
    await fillIn(user);

    expect(screen.queryByText(/approve the 425 LINT/)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "About the wallet prompts" }));
    expect(
      screen.getByText(
        /^Your wallet asks you to approve the 425 LINT first \(unless you already did\), then to create the bounty\./,
      ),
    ).toBeInTheDocument();
    expect(screen.getByText(/The creation fee is burned at once, even if the bounty is cancelled\.$/)).toBeInTheDocument();
  });

  it("disables creating while the approval is pending", async () => {
    const { user } = setup({ approval: { status: "wallet" } });
    await fillIn(user);

    expect(screen.getAllByRole("status")[0]).toHaveTextContent("confirm in your wallet…");
    expect(createButton()).toBeDisabled();
  });

  it("shows the approval done while the creation waits for the wallet", () => {
    setup({
      approval: { status: "success", hash: `0x${"ab".repeat(32)}`, result: { amount: 425n * LINT } },
      tx: { status: "wallet" },
    });

    const [approvalStatus, creationStatus] = screen.getAllByRole("status");
    expect(approvalStatus).toHaveTextContent("✓ 425 LINT approved for the bounty.");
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

    await user.type(urlField(), "https://github.com/PO-software/decentralized-bounty-testing/pull/2");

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

  describe("schedule", () => {
    it("shows the default schedule before anything is typed: the admin's minimums, dates with their year", () => {
      setup();

      expect(screen.getByText("until Tue, Dec 29, 2026 · earlier if every seat fills")).toBeInTheDocument();
      expect(pressed("submission length")).toEqual(["4 weeks · min"]);
      expect(pressed("review length")).toEqual(["3 days · min"]);
      expect(deadlinePicker()).toHaveValue("2027-01-26");
      expect(reviewPicker()).toHaveValue("2027-01-29");
      expect(screen.getByText(/Hunters submit until/)).toHaveTextContent(
        "Hunters submit until Tue, Jan 26, 2027 · reviewers score until Fri, Jan 29, 2027",
      );
      expect(screen.getByText("Jan 26, 2027")).toBeInTheDocument(); // under the bar
    });

    it("offers the usual lengths above the minimum", () => {
      setup();

      const lengths = (group: string) =>
        within(screen.getByRole("group", { name: group }))
          .getAllByRole("button")
          .map((button) => button.textContent);
      expect(lengths("submission length")).toEqual(["4 weeks · min", "6 weeks", "8 weeks", "12 weeks"]);
      expect(lengths("review length")).toEqual(["3 days · min", "1 week", "2 weeks", "4 weeks"]);
    });

    it("sets the submission length with a button: the deadline moves, the review keeps its length", async () => {
      const { user } = setup();
      await fillIn(user);

      await user.click(submissionButton("8 weeks"));

      expect(pressed("submission length")).toEqual(["8 weeks"]);
      expect(deadlinePicker()).toHaveValue("2027-02-23");
      expect(reviewPicker()).toHaveValue("2027-02-26");
      await user.click(createButton());
      expect(mocks.create).toHaveBeenCalledWith(
        expect.objectContaining({ openDelay: 8n * WEEK, reviewDelay: MIN_REVIEW }),
        expect.any(Function),
      );
    });

    it("sets the submission length from a picked deadline, lighting the matching button", async () => {
      const { user } = setup();
      await fillIn(user);

      fireEvent.change(deadlinePicker(), { target: { value: "2027-02-09" } });

      expect(pressed("submission length")).toEqual(["6 weeks"]);
      expect(deadlinePicker()).toHaveAccessibleDescription("6 weeks after the reviewers join · at least 4 weeks");
      await user.click(createButton());
      expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ openDelay: 6n * WEEK }), expect.any(Function));
    });

    it("accepts a deadline no button matches", async () => {
      const { user } = setup();
      await fillIn(user);

      fireEvent.change(deadlinePicker(), { target: { value: "2027-02-01" } });

      expect(pressed("submission length")).toEqual([]);
      expect(deadlinePicker()).toHaveAccessibleDescription("34 days after the reviewers join · at least 4 weeks");
      expect(createButton()).toBeEnabled();
    });

    it("refuses a deadline before the minimum, and offers the earliest date in the picker", async () => {
      const { user } = setup();
      await fillIn(user);
      expect(deadlinePicker()).toHaveAttribute("min", "2027-01-26");

      fireEvent.change(deadlinePicker(), { target: { value: "2027-01-20" } });

      expect(deadlinePicker()).toHaveAccessibleDescription(
        "The deadline must be on or after Tue, Jan 26, 2027 (at least 4 weeks of submissions).",
      );
      expect(deadlinePicker()).toHaveAttribute("aria-invalid", "true");
      expect(createButton()).toBeDisabled();
    });

    it("sets the review length with a button or a picked end date", async () => {
      const { user } = setup();
      await fillIn(user);

      await user.click(reviewButton("1 week"));
      expect(reviewPicker()).toHaveValue("2027-02-02");

      fireEvent.change(reviewPicker(), { target: { value: "2027-02-05" } });
      expect(pressed("review length")).toEqual([]);
      expect(reviewPicker()).toHaveAccessibleDescription("10 days after the deadline · at least 3 days");
      await user.click(createButton());
      expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ reviewDelay: 10n * DAY }), expect.any(Function));
    });

    it("refuses a review that ends before the minimum", async () => {
      const { user } = setup();
      await fillIn(user);

      fireEvent.change(reviewPicker(), { target: { value: "2027-01-27" } });

      expect(reviewPicker()).toHaveAccessibleDescription(
        "The review must end on or after Fri, Jan 29, 2027 (at least 3 days).",
      );
      expect(createButton()).toBeDisabled();
    });

    it("keeps a valid schedule valid as time passes: it holds lengths, not dates", async () => {
      const { user } = setup();
      await fillIn(user);

      act(() => clock.set(NOW + 2n * DAY));

      expect(deadlinePicker()).toHaveValue("2027-01-28");
      expect(createButton()).toBeEnabled();
    });

    it("starts with the admin's minimum, and only offers the usual lengths above it", () => {
      setup({ rules: { openDelay: 10n * WEEK } });

      expect(
        within(screen.getByRole("group", { name: "submission length" }))
          .getAllByRole("button")
          .map((button) => button.textContent),
      ).toEqual(["10 weeks · min", "12 weeks"]);
    });

    it("shows a demo deployment's short minimum", () => {
      setup({ rules: { reviewDelay: 300n } });

      expect(reviewButton("5 minutes · min")).toHaveAttribute("aria-pressed", "true");
    });

    it("waits for the bounty rules", () => {
      setup({ rules: { registrationDelay: undefined, openDelay: undefined, reviewDelay: undefined } });

      expect(screen.getByText("loading the bounty rules…")).toBeInTheDocument();
      expect(createButton()).toBeDisabled();
    });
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
      const joining = existingBounty({ id: 4n, state: 0, registrationEnd: NOW + WEEK });
      const ended = existingBounty({ id: 5n, deadline: NOW - WEEK, reviewEnd: NOW - 1n });
      const { user } = setup({ bounties: { bounties: [joining, ended] } });
      await fillIn(user);

      expect(screen.getByText(/This issue already has an active bounty:/)).toHaveTextContent("#4 (reviewers join)");
      expect(createButton()).toBeDisabled();
    });

    it("allows a new bounty once the earlier ones are closed or cancelled", async () => {
      const closed = existingBounty({ state: 3 });
      const cancelled = existingBounty({ id: 4n, state: 4 });
      const { user } = setup({ bounties: { bounties: [cancelled, closed] } });
      await fillIn(user);

      expect(screen.queryByText(/already has an active bounty/)).not.toBeInTheDocument();
      expect(createButton()).toBeEnabled();
    });

    it("isn't blocked by a bounty on another issue", async () => {
      const other = existingBounty({ issueUrl: "https://github.com/PO-software/decentralized-bounty-testing/issues/13" });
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

      expect(screen.getByText("Couldn't check whether this issue already has a bounty.").closest("[role=note]")).not.toBeNull();
      expect(screen.getByText("Couldn't check whether this issue already has a bounty.")).toBeInTheDocument();
      expect(createButton()).toBeEnabled();
    });
  });
});
