import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Address, Hash } from "viem";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useBalance } from "wagmi";

import { type AdminRights, useAdmin } from "../hooks/useAdmin";
import { useAdminActions } from "../hooks/useAdminActions";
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
}));

vi.mock("wagmi", () => ({ useBalance: vi.fn() }));
vi.mock("../hooks/useReadChain", () => ({ useReadChain: vi.fn() }));
vi.mock("../hooks/useAdmin", () => ({ useAdmin: vi.fn() }));
vi.mock("../hooks/useReviewers", () => ({ useReviewers: vi.fn() }));
vi.mock("../hooks/useAdminActions", () => ({ useAdminActions: vi.fn() }));

const ADMIN: Address = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const USER2: Address = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC";
const USER3: Address = "0x90F79bf6EB2c4f870365E785982E1f101E93b906";
const HASH: Hash = `0x${"ab".repeat(32)}`;
const ONE_AND_A_HALF_ETH = 15n * 10n ** 17n;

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
  vi.mocked(useBalance).mockReturnValue({
    data: { value: overrides.shopEth ?? ONE_AND_A_HALF_ETH },
    refetch: mocks.refetchBalance,
  } as unknown as ReturnType<typeof useBalance>);
  vi.mocked(useAdminActions).mockReturnValue({
    reviewerTx: overrides.reviewerTx ?? { status: "idle" },
    addReviewer: mocks.addReviewer,
    removeReviewer: mocks.removeReviewer,
    resetReviewerTx: mocks.resetReviewerTx,
    withdrawTx: overrides.withdrawTx ?? { status: "idle" },
    withdraw: mocks.withdraw,
    resetWithdrawTx: mocks.resetWithdrawTx,
  });
  render(<AdminPage />);
  return { user: userEvent.setup() };
}

const reviewersCard = () => screen.getByRole("region", { name: "reviewers" });
const shopCard = () => screen.getByRole("region", { name: "shop" });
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
      expect(screen.queryByRole("region", { name: "reviewers" })).not.toBeInTheDocument();
      expect(screen.queryByRole("region", { name: "shop" })).not.toBeInTheDocument();
    });

    it("waits for the admin rights before showing anything", () => {
      setup({ rights: { isLoading: true, isAdmin: false, ownsShop: false, ownsBountyManager: false } });

      expect(screen.getByText("checking admin rights…")).toBeInTheDocument();
      expect(screen.queryByText("This page is for the admin wallet only.")).not.toBeInTheDocument();
    });

    it("shows only the cards of the contracts the wallet owns", () => {
      setup({ rights: { ownsShop: false } });

      expect(reviewersCard()).toBeInTheDocument();
      expect(screen.queryByRole("region", { name: "shop" })).not.toBeInTheDocument();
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

      expect(within(shopCard()).getByRole("status")).toHaveTextContent("✓ Withdrew 1.5 ETH to the admin wallet.");
    });

    it("asks to confirm in the wallet while the withdrawal waits for it", () => {
      setup({ withdrawTx: { status: "wallet" } });

      expect(within(shopCard()).getByRole("status")).toHaveTextContent("confirm in your wallet…");
      expect(withdrawButton()).toBeDisabled();
    });
  });
});
