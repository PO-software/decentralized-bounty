import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useClaim } from "../../hooks/useClaim";
import type { ReadChain } from "../../hooks/useReadChain";
import type { TxState } from "../../hooks/useTx";
import type { Share } from "../../lib/claims";
import { ClaimButton } from "./ClaimButton";

vi.mock("../../hooks/useClaim", () => ({ useClaim: vi.fn() }));

const USER2 = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC";
const HASH = `0x${"56".repeat(32)}` as const;
const SHARE: Share = { role: "hunter", submissionId: 2n };

const read: ReadChain = {
  chainId: 31337,
  chainName: "Hardhat",
  account: USER2,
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
  switchToDefault: vi.fn(),
};

const claim = vi.fn();

function setup(state: TxState<{ amount: bigint }> = { status: "idle" }, readOverride: Partial<ReadChain> = {}) {
  vi.mocked(useClaim).mockReturnValue({ state, claim, reset: () => {} });
  const onClaimed = vi.fn();
  render(<ClaimButton read={{ ...read, ...readOverride }} bountyId={7n} share={SHARE} label="Claim 205 LINT" onClaimed={onClaimed} />);
  return { onClaimed };
}

describe("ClaimButton", () => {
  beforeEach(() => vi.clearAllMocks());

  it("claims this share", async () => {
    const { onClaimed } = setup();

    await userEvent.click(screen.getByRole("button", { name: "Claim 205 LINT" }));

    expect(claim).toHaveBeenCalledExactlyOnceWith(7n, SHARE, onClaimed);
  });

  it("is disabled while its transaction is in the wallet or mining, so it can't be sent twice", () => {
    setup({ status: "wallet" });
    expect(screen.getByRole("button", { name: "Claim 205 LINT" })).toBeDisabled();
  });

  it("stays disabled while the transaction is mining", () => {
    setup({ status: "mining", hash: HASH });
    expect(screen.getByRole("button", { name: "Claim 205 LINT" })).toBeDisabled();
  });

  it("stays disabled after a confirmed claim: the contract would refuse a second one", () => {
    setup({ status: "success", hash: HASH, result: { amount: 205n * 10n ** 18n } });
    expect(screen.getByRole("button", { name: "Claim 205 LINT" })).toBeDisabled();
  });

  it("says what was claimed once confirmed", () => {
    setup({ status: "success", hash: HASH, result: { amount: 205n * 10n ** 18n } });
    expect(screen.getByRole("status")).toHaveTextContent("You claimed 205 LINT.");
  });

  it("offers to switch network on the wrong network", async () => {
    setup({ status: "idle" }, { isWrongNetwork: true });

    await userEvent.click(screen.getByRole("button", { name: "switch to Hardhat" }));

    expect(read.switchToDefault).toHaveBeenCalledOnce();
    expect(screen.queryByRole("button", { name: "Claim 205 LINT" })).not.toBeInTheDocument();
  });
});
