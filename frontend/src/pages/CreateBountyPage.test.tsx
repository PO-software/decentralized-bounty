import { act, fireEvent, render, screen } from "@testing-library/react";
import { useSyncExternalStore } from "react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import type { Address } from "viem";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useBountyDelays } from "../hooks/useBountyDelays";
import { useChainNow } from "../hooks/useChainNow";
import { useCreateBounty } from "../hooks/useCreateBounty";
import { useIssue } from "../hooks/useIssue";
import { type ReadChain, useReadChain } from "../hooks/useReadChain";
import { useTokenBalance } from "../hooks/useTokenBalance";
import type { TxState } from "../hooks/useTx";
import type { IssueCheck } from "../lib/github";
import { parseIssueUrl } from "../lib/issueUrl";
import { CreateBountyPage } from "./CreateBountyPage";

const mocks = vi.hoisted(() => ({ create: vi.fn(), reset: vi.fn(), switchToDefault: vi.fn() }));

vi.mock("../hooks/useReadChain", () => ({ useReadChain: vi.fn() }));
vi.mock("../hooks/useIssue", () => ({ useIssue: vi.fn() }));
vi.mock("../hooks/useBountyDelays", () => ({ useBountyDelays: vi.fn() }));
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
  tx?: TxState<{ id: bigint }>;
};

function setup(overrides: Overrides = {}) {
  vi.mocked(useReadChain).mockReturnValue({ ...connected, ...overrides.read });
  vi.mocked(useBountyDelays).mockReturnValue({ registrationDelay: 4n * WEEK, openDelay: 4n * WEEK });
  clock.now = NOW;
  vi.mocked(useChainNow).mockImplementation(() => useSyncExternalStore(subscribe, () => clock.now));
  vi.mocked(useTokenBalance).mockReturnValue(overrides.balance ?? 1000n * LINT);
  vi.mocked(useCreateBounty).mockReturnValue({ state: overrides.tx ?? { status: "idle" }, create: mocks.create, reset: mocks.reset });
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
const createButton = () => screen.getByRole("button", { name: "create bounty" });

async function fillIn(
  user: ReturnType<typeof userEvent.setup>,
  { tiers = ["100", "200", "300", "400"], deadline = DEADLINE } = {},
) {
  await user.type(urlField(), TYPED_URL);
  for (const [i, value] of tiers.entries()) await user.type(tierField(i + 1), value);
  fireEvent.change(deadlineField(), { target: { value: deadline } });
}

describe("CreateBountyPage", () => {
  beforeEach(() => vi.clearAllMocks());

  it("creates the bounty with the issue, the four tiers and the delay to the chosen deadline", async () => {
    const { user } = setup();
    await fillIn(user);

    await user.click(createButton());

    expect(mocks.create).toHaveBeenCalledWith(
      { issueUrl: ISSUE, tiers: [100n * LINT, 200n * LINT, 300n * LINT, 400n * LINT], delay: DELAY },
      expect.any(Function),
    );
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

  it("shows the LINT balance for information only", async () => {
    const { user } = setup({ balance: 0n });
    await fillIn(user);

    expect(screen.getByText("you have 0 LINT")).toBeInTheDocument();
    expect(createButton()).toBeEnabled();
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

    expect(screen.getByRole("status")).toHaveTextContent("confirm in your wallet…");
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
});
