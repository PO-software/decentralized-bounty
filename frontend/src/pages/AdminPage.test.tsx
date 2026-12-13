import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Address, Hash } from "viem";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { type AdminRights, useAdmin } from "../hooks/useAdmin";
import { type RuleKey, useAdminActions } from "../hooks/useAdminActions";
import { useBountyRules } from "../hooks/useBountyRules";
import { useSalesPaused } from "../hooks/useSalesPaused";
import { useShopEth } from "../hooks/useShopEth";
import { type ReadChain, useReadChain } from "../hooks/useReadChain";
import { type ReviewersResult, useReviewers } from "../hooks/useReviewers";
import type { TxState } from "../hooks/useTx";
import { AdminPage } from "./AdminPage";

const mocks = vi.hoisted(() => ({
  addReviewer: vi.fn(),
  removeReviewer: vi.fn(),
  resetReviewerTx: vi.fn(),
  withdraw: vi.fn(),
  resetWithdrawTx: vi.fn(),
  refetchReviewers: vi.fn(),
  refetchBalance: vi.fn(),
  switchToDefault: vi.fn(),
  setRule: vi.fn(),
  resetRuleTx: vi.fn(),
  refetchRules: vi.fn(),
  setSalesPaused: vi.fn(),
  resetPauseTx: vi.fn(),
}));

vi.mock("../hooks/useShopEth", () => ({ useShopEth: vi.fn() }));
vi.mock("../hooks/useReadChain", () => ({ useReadChain: vi.fn() }));
vi.mock("../hooks/useAdmin", () => ({ useAdmin: vi.fn() }));
vi.mock("../hooks/useReviewers", () => ({ useReviewers: vi.fn() }));
vi.mock("../hooks/useAdminActions", () => ({ useAdminActions: vi.fn() }));
vi.mock("../hooks/useBountyRules", () => ({ useBountyRules: vi.fn() }));
vi.mock("../hooks/useSalesPaused", () => ({ useSalesPaused: vi.fn() }));

const ADMIN: Address = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const USER2: Address = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC";
const USER3: Address = "0x90F79bf6EB2c4f870365E785982E1f101E93b906";
const HASH: Hash = `0x${"ab".repeat(32)}`;
const ONE_AND_A_HALF_ETH = 15n * 10n ** 17n;
const LINT = 10n ** 18n;
const FOUR_WEEKS = 28n * 86400n;

const adminOnHardhat: ReadChain = {
  chainId: 31337,
  chainName: "Hardhat",
  account: ADMIN,
  isConnected: true,
  isWrongNetwork: false,
  deployment: {
    shop: "0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512",
    lintToken: "0xCafac3dD18aC6c6e92c921884f9E4176737C052c",
    bountyManager: "0x5FbDB2315678afecb367f032d93F642f64180aa3",
    shopDeployBlock: 2n,
    bountyManagerDeployBlock: 1n,
  },
  defaultChainName: "Hardhat",
  switchToDefault: mocks.switchToDefault,
};

const fullRights: AdminRights = { isLoading: false, isAdmin: true, ownsShop: true, ownsBountyManager: true };

type Overrides = {
  read?: Partial<ReadChain>;
  rights?: Partial<AdminRights>;
  reviewers?: Partial<ReviewersResult>;
  shopEth?: bigint;
  reviewerTx?: TxState<{ reviewer: Address; added: boolean }>;
  withdrawTx?: TxState<{ amount: bigint }>;
  ruleTx?: TxState<{ rule: RuleKey; value: bigint }>;
  pauseTx?: TxState<{ paused: boolean }>;
  /** What Shop.paused() answers: undefined while unknown, or on a shop deployed without the pause. */
  paused?: boolean;
};

function setup(overrides: Overrides = {}) {
  vi.mocked(useReadChain).mockReturnValue({ ...adminOnHardhat, ...overrides.read });
  vi.mocked(useAdmin).mockReturnValue({ ...fullRights, ...overrides.rights });
  vi.mocked(useReviewers).mockReturnValue({
    reviewers: [USER2],
    isLoading: false,
    isError: false,
    refetch: mocks.refetchReviewers,
    ...overrides.reviewers,
  });
  vi.mocked(useShopEth).mockReturnValue({
    balance: overrides.shopEth ?? ONE_AND_A_HALF_ETH,
    refetch: mocks.refetchBalance,
  });
  vi.mocked(useAdminActions).mockReturnValue({
    reviewerTx: overrides.reviewerTx ?? { status: "idle" },
    addReviewer: mocks.addReviewer,
    removeReviewer: mocks.removeReviewer,
    resetReviewerTx: mocks.resetReviewerTx,
    withdrawTx: overrides.withdrawTx ?? { status: "idle" },
    withdraw: mocks.withdraw,
    resetWithdrawTx: mocks.resetWithdrawTx,
    ruleTx: overrides.ruleTx ?? { status: "idle" },
    setRule: mocks.setRule,
    resetRuleTx: mocks.resetRuleTx,
    pauseTx: overrides.pauseTx ?? { status: "idle" },
    setSalesPaused: mocks.setSalesPaused,
    resetPauseTx: mocks.resetPauseTx,
  });
  vi.mocked(useSalesPaused).mockReturnValue("paused" in overrides ? overrides.paused : false);
  vi.mocked(useBountyRules).mockReturnValue({
    registrationDelay: FOUR_WEEKS,
    openDelay: FOUR_WEEKS,
    reviewDelay: 3n * 86400n,
    minReviewers: 3,
    maxReviewers: 5,
    maxSubmissions: 2000n,
    minFee: 5n * LINT,
    hunterStake: 5n * LINT,
    creationFee: 10n * LINT,
    refetch: mocks.refetchRules,
  });
  render(<AdminPage />);
  return { user: userEvent.setup() };
}

const reviewersCard = () => screen.getByRole("region", { name: "Reviewers" });
const rulesCard = () => screen.getByRole("region", { name: "Bounty rules" });
const ruleRow = (name: string) => within(rulesCard()).getByRole("form", { name });
const shopCard = () => screen.getByRole("region", { name: "Shop" });
const addressField = () => screen.getByRole("textbox", { name: "reviewer address" });
const addButton = () => screen.getByRole("button", { name: "add reviewer" });
const withdrawButton = () => screen.getByRole("button", { name: "withdraw to the admin wallet" });
/** The callbacks the page handed to useAdminActions. */
const callbacksPassedToActions = () => vi.mocked(useAdminActions).mock.calls.at(-1)![1];

describe("AdminPage", () => {
  beforeEach(() => vi.clearAllMocks());

  describe("access", () => {
    it("tells a wallet without admin rights that the page is for the admin wallet", () => {
      setup({ rights: { isAdmin: false, ownsShop: false, ownsBountyManager: false } });

      expect(screen.getByText("This page is for the admin wallet only.")).toBeInTheDocument();
      expect(screen.queryByRole("region", { name: "Reviewers" })).not.toBeInTheDocument();
      expect(screen.queryByRole("region", { name: "Shop" })).not.toBeInTheDocument();
    });

    it("waits for the admin rights before showing anything", () => {
      setup({ rights: { isLoading: true, isAdmin: false, ownsShop: false, ownsBountyManager: false } });

      expect(screen.getByText("checking admin rights…")).toBeInTheDocument();
      expect(screen.queryByText("This page is for the admin wallet only.")).not.toBeInTheDocument();
    });

    it("shows only the cards of the contracts the wallet owns", () => {
      setup({ rights: { ownsShop: false } });

      expect(reviewersCard()).toBeInTheDocument();
      expect(rulesCard()).toBeInTheDocument();
      expect(screen.queryByRole("region", { name: "Shop" })).not.toBeInTheDocument();
    });

    it("shows the bounty rules only to the bounty manager's owner", () => {
      setup({ rights: { ownsBountyManager: false } });

      expect(shopCard()).toBeInTheDocument();
      expect(screen.queryByRole("region", { name: "Bounty rules" })).not.toBeInTheDocument();
    });

    it("says when the contracts aren't deployed on the network", () => {
      setup({ read: { deployment: undefined } });

      expect(screen.getByText("The contracts aren't deployed on Hardhat yet.")).toBeInTheDocument();
    });

    it("on another network, offers to switch and disables every action", async () => {
      const { user } = setup({ read: { isWrongNetwork: true } });

      await user.click(screen.getByRole("button", { name: "switch to Hardhat" }));

      expect(mocks.switchToDefault).toHaveBeenCalledOnce();
      expect(within(reviewersCard()).getByRole("button", { name: "remove" })).toBeDisabled();
      expect(addButton()).toBeDisabled();
      expect(withdrawButton()).toBeDisabled();
    });
  });

  describe("reviewers", () => {
    it("lists the reviewers and removes the one clicked", async () => {
      const { user } = setup({ reviewers: { reviewers: [USER2, USER3] } });

      const rows = within(reviewersCard()).getAllByRole("listitem");
      expect(rows.map((row) => within(row).getByText(/^0x/).textContent)).toEqual([USER2, USER3]);
      await user.click(within(rows[1]).getByRole("button", { name: "remove" }));

      expect(mocks.removeReviewer).toHaveBeenCalledWith(USER3);
    });

    it("keeps what a reviewer is in a bubble", async () => {
      const { user } = setup({ reviewers: { reviewers: [] } });

      expect(within(reviewersCard()).queryByText(/Wallets allowed/)).not.toBeInTheDocument();
      await user.click(within(reviewersCard()).getByRole("button", { name: "About reviewers" }));

      expect(within(reviewersCard()).getByText("Wallets allowed to take a reviewer seat on a bounty.")).toBeInTheDocument();
    });

    it("says when there are no reviewers yet", () => {
      setup({ reviewers: { reviewers: [] } });

      expect(within(reviewersCard()).getByText("no reviewers yet")).toBeInTheDocument();
    });

    it("says while the reviewers load", () => {
      setup({ reviewers: { reviewers: undefined, isLoading: true } });

      expect(within(reviewersCard()).getByText("loading reviewers…")).toBeInTheDocument();
    });

    it("says when the reviewers can't be loaded", () => {
      setup({ reviewers: { reviewers: undefined, isError: true } });

      expect(within(reviewersCard()).getByRole("alert")).toHaveTextContent("Couldn't load the reviewers. Try again later.");
    });

    it("adds a pasted lowercase address in its checksum form", async () => {
      const { user } = setup();

      await user.type(addressField(), USER3.toLowerCase());
      await user.click(addButton());

      expect(mocks.addReviewer).toHaveBeenCalledWith(USER3);
    });

    it("refuses an input that isn't an address", async () => {
      const { user } = setup();

      await user.type(addressField(), "0x1234");

      expect(screen.getByText("Enter a wallet address: 0x followed by 40 hex characters.")).toBeInTheDocument();
      expect(addButton()).toBeDisabled();
    });

    it("refuses the admin's own wallet: the contract keeps the admin out of the pool", async () => {
      const { user } = setup();

      await user.type(addressField(), ADMIN.toLowerCase());

      expect(addButton()).toBeDisabled();
      expect(screen.getByText("The admin wallet can't be a reviewer.")).toBeInTheDocument();
    });

    it("refuses someone who is already a reviewer", async () => {
      const { user } = setup({ reviewers: { reviewers: [USER2] } });

      await user.type(addressField(), USER2.toLowerCase());

      expect(screen.getByText("Already a reviewer.")).toBeInTheDocument();
      expect(addButton()).toBeDisabled();
    });

    it("clears the field and reloads the list once a change is confirmed", async () => {
      const { user } = setup();
      await user.type(addressField(), USER3);

      act(() => callbacksPassedToActions().onReviewersChanged());

      expect(addressField()).toHaveValue("");
      expect(mocks.refetchReviewers).toHaveBeenCalledOnce();
    });

    it("confirms an added reviewer", () => {
      setup({ reviewerTx: { status: "success", hash: HASH, result: { reviewer: USER3, added: true } } });

      expect(within(reviewersCard()).getByRole("status")).toHaveTextContent("✓ 0x90F…906 is now a reviewer.");
    });

    it("confirms a removed reviewer", () => {
      setup({ reviewerTx: { status: "success", hash: HASH, result: { reviewer: USER2, added: false } } });

      expect(within(reviewersCard()).getByRole("status")).toHaveTextContent("✓ 0x3C4…3BC is no longer a reviewer.");
    });

    it("disables the reviewer actions while a change is pending", () => {
      setup({ reviewerTx: { status: "mining", hash: HASH } });

      expect(within(reviewersCard()).getByRole("status")).toHaveTextContent("transaction sent, waiting for the block");
      expect(within(reviewersCard()).getByRole("button", { name: "remove" })).toBeDisabled();
      expect(addButton()).toBeDisabled();
    });

    it("shows why a reviewer change failed", () => {
      setup({ reviewerTx: { status: "error", message: "Only the admin wallet can do this." } });

      expect(within(reviewersCard()).getByRole("alert")).toHaveTextContent("Only the admin wallet can do this.");
    });
  });

  describe("shop", () => {
    it("shows the ETH the shop holds and withdraws all of it", async () => {
      const { user } = setup({ shopEth: ONE_AND_A_HALF_ETH });

      expect(within(shopCard()).getByText("1.5 ETH")).toBeInTheDocument();
      await user.click(withdrawButton());

      expect(mocks.withdraw).toHaveBeenCalledWith(ONE_AND_A_HALF_ETH);
    });

    it("can't withdraw from an empty shop", () => {
      setup({ shopEth: 0n });

      expect(withdrawButton()).toBeDisabled();
      expect(within(shopCard()).getByText("Nothing to withdraw yet.")).toBeInTheDocument();
    });

    it("reloads the shop's balance once the withdrawal is confirmed", () => {
      setup();

      act(() => callbacksPassedToActions().onWithdrawn());

      expect(mocks.refetchBalance).toHaveBeenCalledOnce();
    });

    it("confirms the withdrawal with the amount sent", () => {
      setup({ withdrawTx: { status: "success", hash: HASH, result: { amount: ONE_AND_A_HALF_ETH } } });

      expect(within(shopCard()).getByText("✓ Withdrew 1.5 ETH to the admin wallet.")).toBeInTheDocument();
    });

    it("asks to confirm in the wallet while the withdrawal waits for it", () => {
      setup({ withdrawTx: { status: "wallet" } });

      expect(within(shopCard()).getByText("confirm in your wallet…")).toBeInTheDocument();
      expect(withdrawButton()).toBeDisabled();
    });
  });

  describe("sales", () => {
    it("says sales are open and pauses them", async () => {
      const { user } = setup({ paused: false });

      expect(within(shopCard()).getByText("open")).toBeInTheDocument();
      await user.click(within(shopCard()).getByRole("button", { name: "pause sales" }));

      expect(mocks.setSalesPaused).toHaveBeenCalledExactlyOnceWith(true);
    });

    it("says sales are paused and resumes them", async () => {
      const { user } = setup({ paused: true });

      expect(within(shopCard()).getByText("paused")).toBeInTheDocument();
      await user.click(within(shopCard()).getByRole("button", { name: "resume sales" }));

      expect(mocks.setSalesPaused).toHaveBeenCalledExactlyOnceWith(false);
    });

    it("offers neither while the state is unknown", () => {
      setup({ paused: undefined });

      expect(within(shopCard()).queryByRole("button", { name: "pause sales" })).not.toBeInTheDocument();
      expect(within(shopCard()).queryByRole("button", { name: "resume sales" })).not.toBeInTheDocument();
    });

    it("keeps what a pause stops in a bubble", async () => {
      const { user } = setup();

      await user.click(within(shopCard()).getByRole("button", { name: "About pausing sales" }));

      expect(within(shopCard()).getByText(/Pausing stops LINT purchases only/)).toBeInTheDocument();
    });

    it("confirms the change and disables the button while it's pending", () => {
      setup({ pauseTx: { status: "success", hash: HASH, result: { paused: true } }, paused: true });
      expect(within(shopCard()).getByText("✓ Sales are paused.")).toBeInTheDocument();

      cleanup();
      setup({ pauseTx: { status: "wallet" } });
      expect(within(shopCard()).getByRole("button", { name: "pause sales" })).toBeDisabled();
    });
  });

  describe("bounty rules", () => {
    it.each([
      ["max seats", "5"],
      ["max submissions", "2,000"],
      ["reviewers registration", "28 days"],
      ["minimum open time", "28 days"],
      ["minimum review time", "3 days"],
      ["min fee per reviewer", "5 LINT"],
      ["hunter stake", "5 LINT"],
      ["creation fee", "10 LINT"],
    ])("shows the current %s: %s", (rule, current) => {
      setup();

      expect(within(ruleRow(rule)).getByText(current, { exact: true })).toBeInTheDocument();
    });

    it("has no reviewer stake any more: a seat is free", () => {
      setup();

      expect(within(rulesCard()).queryByText("reviewer stake")).not.toBeInTheDocument();
      expect(within(rulesCard()).queryByRole("textbox", { name: "new reviewer stake" })).not.toBeInTheDocument();
    });

    it("keeps in a bubble that the minimum seat count is fixed and that only new bounties follow a change", async () => {
      const { user } = setup();

      expect(within(rulesCard()).queryByText(/Only bounties created after a change follow it/)).not.toBeInTheDocument();
      await user.click(within(rulesCard()).getByRole("button", { name: "About the bounty rules" }));

      expect(within(rulesCard()).getByText(/Seats start at 3, fixed in the contract\./)).toBeInTheDocument();
      expect(within(rulesCard()).getByText(/Only bounties created after a change follow it/)).toBeInTheDocument();
    });

    it("warns, on its row, that the creation fee is burned and never refunded", () => {
      setup();

      expect(within(rulesCard()).getByRole("form", { name: "creation fee" })).toHaveTextContent(
        "burned when a bounty is created, never refunded",
      );
    });

    it("warns, on its row, that the submission cap applies to open bounties too", () => {
      setup();

      expect(within(rulesCard()).getByRole("form", { name: "max submissions" })).toHaveTextContent(
        "most submissions a bounty takes · open bounties too",
      );
    });

    it("explains a submission cap of 0 and doesn't send it", async () => {
      const { user } = setup();

      await user.type(within(ruleRow("max submissions")).getByRole("textbox", { name: "new max submissions" }), "0");

      expect(within(ruleRow("max submissions")).getByText("A whole number, at least 1")).toBeInTheDocument();
      expect(within(ruleRow("max submissions")).getByRole("button", { name: "save" })).toBeDisabled();
    });

    it.each([
      ["max seats", "7", "maxReviewers", 7n],
      ["max submissions", "3000", "maxSubmissions", 3000n],
      ["reviewers registration", "0.5", "registrationDelay", 43200n],
      ["minimum open time", "14", "openDelay", 14n * 86400n],
      ["minimum review time", "7", "reviewDelay", 7n * 86400n],
      ["min fee per reviewer", "2.5", "minFee", 25n * 10n ** 17n],
      ["hunter stake", "0", "hunterStake", 0n],
      ["creation fee", "20", "creationFee", 20n * LINT],
    ] as const)("saves a new %s (%s) with its setter", async (rule, typed, key, value) => {
      const { user } = setup();

      await user.type(within(ruleRow(rule)).getByRole("textbox", { name: `new ${rule}` }), typed);
      await user.click(within(ruleRow(rule)).getByRole("button", { name: "save" }));

      expect(mocks.setRule).toHaveBeenCalledExactlyOnceWith(key, value);
    });

    it("explains an invalid value and doesn't send it", async () => {
      const { user } = setup();

      await user.type(within(ruleRow("max seats")).getByRole("textbox", { name: "new max seats" }), "4");

      expect(within(ruleRow("max seats")).getByText("An odd number from 3 to 255")).toBeInTheDocument();
      expect(within(ruleRow("max seats")).getByRole("button", { name: "save" })).toBeDisabled();
    });

    it("clears the saved field and reads the rules again once the change is confirmed", async () => {
      const { user } = setup();
      const field = within(ruleRow("hunter stake")).getByRole("textbox", { name: "new hunter stake" });
      await user.type(field, "25");

      act(() => callbacksPassedToActions().onRuleChanged("hunterStake"));

      expect(field).toHaveValue("");
      expect(mocks.refetchRules).toHaveBeenCalledOnce();
    });

    it("says what the rule is now once the change is confirmed", () => {
      setup({ ruleTx: { status: "success", hash: HASH, result: { rule: "hunterStake", value: 25n * LINT } } });

      expect(within(rulesCard()).getByText(/Hunter stake is now 25 LINT\./)).toBeInTheDocument();
    });

    it("blocks every save while a rule change is pending", () => {
      setup({ ruleTx: { status: "mining", hash: HASH } });

      for (const button of within(rulesCard()).getAllByRole("button", { name: "save" })) expect(button).toBeDisabled();
    });
  });
});
