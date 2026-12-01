import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useBuyTokens, type BuyState } from "../hooks/useBuyTokens";
import { useReadChain, type ReadChain } from "../hooks/useReadChain";
import { useSalesPaused } from "../hooks/useSalesPaused";
import { useShopReads, type ShopReads } from "../hooks/useShopReads";
import { ShopPage } from "./ShopPage";

const mocks = vi.hoisted(() => ({
  openConnectModal: vi.fn(),
  switchToDefault: vi.fn(),
  buy: vi.fn(),
  reset: vi.fn(),
  refetchBalances: vi.fn(async () => {}),
}));

vi.mock("../hooks/useReadChain", () => ({ useReadChain: vi.fn() }));
vi.mock("../hooks/useShopReads", () => ({ useShopReads: vi.fn() }));
vi.mock("../hooks/useBuyTokens", () => ({ useBuyTokens: vi.fn() }));
vi.mock("../hooks/useSalesPaused", () => ({ useSalesPaused: vi.fn() }));
vi.mock("@rainbow-me/rainbowkit", () => ({
  useConnectModal: () => ({ openConnectModal: mocks.openConnectModal }),
}));

const USER1 = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";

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
  switchToDefault: mocks.switchToDefault,
};

const balances: ShopReads = {
  rate: 1000n,
  symbol: "LINT",
  tokenBalance: 250n * 10n ** 18n,
  ethBalance: 24n * 10n ** 17n,
  refetchBalances: mocks.refetchBalances,
};

const HASH = `0x${"ab".repeat(32)}` as const;

function setup(
  overrides: { read?: Partial<ReadChain>; reads?: Partial<ShopReads>; buy?: BuyState; paused?: boolean } = {},
) {
  vi.mocked(useSalesPaused).mockReturnValue("paused" in overrides ? overrides.paused : false);
  vi.mocked(useReadChain).mockReturnValue({ ...connectedOnSepolia, ...overrides.read });
  vi.mocked(useShopReads).mockReturnValue({ ...balances, ...overrides.reads });
  vi.mocked(useBuyTokens).mockReturnValue({
    state: overrides.buy ?? { status: "idle" },
    buy: mocks.buy,
    reset: mocks.reset,
  });
  render(<ShopPage />);
  return { user: userEvent.setup() };
}

/** The onConfirmed callback the page handed to useBuyTokens. */
const onConfirmedPassedToHook = () => vi.mocked(useBuyTokens).mock.calls.at(-1)![1];

const buyButton = () => screen.getByRole("button", { name: "buy" });
const amountField = () => screen.getByRole("textbox", { name: "ETH amount" });

describe("ShopPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("not connected: shows the rate, no balance, and a connect button", async () => {
    const { user } = setup({
      read: { isConnected: false, account: undefined },
      reads: { tokenBalance: undefined, ethBalance: undefined },
    });

    expect(screen.getByText("your balance")).toBeInTheDocument();
    expect(screen.getByText("—")).toBeInTheDocument();
    expect(screen.getByText(/1 ETH = 1,000 LINT/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "connect wallet" }));
    expect(mocks.openConnectModal).toHaveBeenCalledOnce();
  });

  it("wrong network: warns and offers to switch to the default network", async () => {
    const { user } = setup({ read: { isWrongNetwork: true } });

    expect(screen.getByRole("alert")).toHaveTextContent("Sepolia");
    expect(screen.getByText("—")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "switch to Sepolia" }));
    expect(mocks.switchToDefault).toHaveBeenCalledOnce();
  });

  it("not deployed: says so and shows no form", () => {
    setup({ read: { deployment: undefined }, reads: { rate: undefined } });

    expect(screen.getByText("The shop isn't deployed on Sepolia yet.")).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("ready: shows balances and previews the tokens for the typed amount", async () => {
    const { user } = setup();

    expect(screen.getByText("250 LINT")).toBeInTheDocument();
    expect(screen.getByText(/you have 2\.4 ETH/)).toBeInTheDocument();

    await user.type(amountField(), "0.5");

    expect(screen.getByText("0.5 ETH → 500 LINT")).toBeInTheDocument();
    expect(buyButton()).toBeEnabled();
  });

  it("paused: says sales are paused and keeps the form disabled, balances still shown", async () => {
    const { user } = setup({ paused: true });

    expect(screen.getByText("Sales are paused: LINT can't be bought right now.")).toBeInTheDocument();
    expect(screen.getByText("250 LINT")).toBeInTheDocument();
    expect(amountField()).toBeDisabled();
    expect(buyButton()).toBeDisabled();
    await user.type(amountField(), "1{Enter}");
    expect(mocks.buy).not.toHaveBeenCalled();
  });

  it("unknown pause state (still loading, or a shop deployed before the pause): sells as usual", async () => {
    const { user } = setup({ paused: undefined });

    expect(screen.queryByText(/Sales are paused/)).not.toBeInTheDocument();
    await user.type(amountField(), "0.5");
    await user.click(buyButton());

    expect(mocks.buy).toHaveBeenCalledExactlyOnceWith(5n * 10n ** 17n);
  });

  it("names the token with the symbol read from the contract", async () => {
    const { user } = setup({ reads: { symbol: "PATCH" } });

    expect(screen.getByText("250 PATCH")).toBeInTheDocument();
    expect(screen.getByText(/1 ETH = 1,000 PATCH/)).toBeInTheDocument();
    await user.type(amountField(), "0.5");
    expect(screen.getByText("0.5 ETH → 500 PATCH")).toBeInTheDocument();
  });

  it.each([
    ["abc", "Enter a number, like 0.5"],
    ["0", "Enter an amount above 0"],
    ["3", "Not enough ETH (you have 2.4)"],
    ["0." + "0".repeat(18) + "1", "ETH has at most 18 decimals"],
  ])("validation: %j shows %j and disables buy", async (input, message) => {
    const { user } = setup();

    await user.type(amountField(), input);

    expect(screen.getByText(message)).toBeInTheDocument();
    expect(buyButton()).toBeDisabled();
  });

  it("validation: an empty field shows no message and disables buy", () => {
    setup();

    expect(screen.queryByText(/^Enter /)).not.toBeInTheDocument();
    expect(buyButton()).toBeDisabled();
  });

  describe("buying", () => {
    it("buys the typed amount", async () => {
      const { user } = setup();

      await user.type(amountField(), "0.5");
      await user.click(buyButton());

      expect(mocks.buy).toHaveBeenCalledWith(500000000000000000n);
    });

    it("waiting for the wallet: says so and disables buy", () => {
      setup({ buy: { status: "wallet" } });

      expect(screen.getByRole("status")).toHaveTextContent("confirm in your wallet…");
      expect(buyButton()).toBeDisabled();
    });

    it("waiting for the block on Sepolia: links to the transaction", () => {
      setup({ buy: { status: "mining", hash: HASH } });

      expect(screen.getByRole("status")).toHaveTextContent("transaction sent, waiting for the block");
      expect(screen.getByRole("link", { name: /etherscan/i })).toHaveAttribute(
        "href",
        `https://sepolia.etherscan.io/tx/${HASH}`,
      );
      expect(buyButton()).toBeDisabled();
    });

    it("success on Sepolia: says what was bought, with the Etherscan proof", () => {
      setup({ buy: { status: "success", hash: HASH, minted: 500n * 10n ** 18n, paid: 5n * 10n ** 17n } });

      expect(screen.getByRole("status")).toHaveTextContent("You bought 500 LINT for 0.5 ETH");
      expect(screen.getByRole("link", { name: "See the proof on Etherscan ↗" })).toHaveAttribute(
        "href",
        `https://sepolia.etherscan.io/tx/${HASH}`,
      );
    });

    it("success on the local chain: shows the hash without a link", () => {
      setup({
        read: { chainId: 31337, chainName: "Hardhat" },
        buy: { status: "success", hash: HASH, minted: 500n * 10n ** 18n, paid: 5n * 10n ** 17n },
      });

      expect(screen.getByRole("status")).toHaveTextContent(HASH);
      expect(screen.queryByRole("link")).not.toBeInTheDocument();
    });

    it("error: shows the message as an alert", () => {
      setup({ buy: { status: "error", message: "You rejected the transaction in your wallet. Nothing was spent." } });

      expect(screen.getByRole("alert")).toHaveTextContent("You rejected the transaction in your wallet.");
      expect(buyButton()).toBeDisabled(); // field is empty
    });

    it("after a confirmed purchase: clears the field and re-reads the balances", async () => {
      const { user } = setup();
      await user.type(amountField(), "0.5");

      act(() => onConfirmedPassedToHook()());

      expect(amountField()).toHaveValue("");
      expect(mocks.refetchBalances).toHaveBeenCalledOnce();
    });

    it("can't buy before the rate is known: no preview, no purchase", async () => {
      const { user } = setup({ reads: { rate: undefined } });

      await user.type(amountField(), "0.5{Enter}");

      expect(buyButton()).toBeDisabled();
      expect(mocks.buy).not.toHaveBeenCalled();
    });

    it("on the wrong network, pressing Enter doesn't buy", async () => {
      const { user } = setup({ read: { isWrongNetwork: true } });

      await user.type(amountField(), "0.5{Enter}");

      expect(mocks.buy).not.toHaveBeenCalled();
    });

    it("typing again clears an old result", async () => {
      const { user } = setup({ buy: { status: "error", message: "boom" } });

      await user.type(amountField(), "1");

      expect(mocks.reset).toHaveBeenCalled();
    });
  });
});
