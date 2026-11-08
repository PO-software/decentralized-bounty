import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useReadChain, type ReadChain } from "../hooks/useReadChain";
import { useShopReads, type ShopReads } from "../hooks/useShopReads";
import { ShopPage } from "./ShopPage";

const mocks = vi.hoisted(() => ({ openConnectModal: vi.fn(), switchToDefault: vi.fn() }));

vi.mock("../hooks/useReadChain", () => ({ useReadChain: vi.fn() }));
vi.mock("../hooks/useShopReads", () => ({ useShopReads: vi.fn() }));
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
    chbToken: "0xCafac3dD18aC6c6e92c921884f9E4176737C052c",
    shopDeployBlock: 2n,
  },
  defaultChainName: "Sepolia",
  switchToDefault: mocks.switchToDefault,
};

const balances: ShopReads = {
  rate: 1000n,
  chbtBalance: 250n * 10n ** 18n,
  ethBalance: 24n * 10n ** 17n,
  refetchBalances: async () => {},
};

function setup(overrides: { read?: Partial<ReadChain>; reads?: Partial<ShopReads> } = {}) {
  vi.mocked(useReadChain).mockReturnValue({ ...connectedOnSepolia, ...overrides.read });
  vi.mocked(useShopReads).mockReturnValue({ ...balances, ...overrides.reads });
  render(<ShopPage />);
  return { user: userEvent.setup() };
}

const buyButton = () => screen.getByRole("button", { name: "buy" });
const amountField = () => screen.getByRole("textbox", { name: "ETH amount" });

describe("ShopPage", () => {
  beforeEach(() => {
    mocks.openConnectModal.mockClear();
    mocks.switchToDefault.mockClear();
  });

  it("not connected: shows the rate, no balance, and a connect button", async () => {
    const { user } = setup({
      read: { isConnected: false, account: undefined },
      reads: { chbtBalance: undefined, ethBalance: undefined },
    });

    expect(screen.getByText("your balance")).toBeInTheDocument();
    expect(screen.getByText("—")).toBeInTheDocument();
    expect(screen.getByText(/1 ETH = 1,000 CHBT/)).toBeInTheDocument();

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

  it("ready: shows balances and previews the CHBT for the typed amount", async () => {
    const { user } = setup();

    expect(screen.getByText("250 CHBT")).toBeInTheDocument();
    expect(screen.getByText(/you have 2\.4 ETH/)).toBeInTheDocument();

    await user.type(amountField(), "0.5");

    expect(screen.getByText("0.5 ETH → 500 CHBT")).toBeInTheDocument();
    expect(buyButton()).toBeEnabled();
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
});
