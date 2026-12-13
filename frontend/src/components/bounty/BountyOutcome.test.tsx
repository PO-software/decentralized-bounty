import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Address, Hex } from "viem";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useBountyReviewers } from "../../hooks/useBountyReviewers";
import { useCloseBounty } from "../../hooks/useCloseBounty";
import type { ReadChain } from "../../hooks/useReadChain";
import { type ShareResult, useShare } from "../../hooks/useShare";
import { useSubmissions } from "../../hooks/useSubmissions";
import type { TxState } from "../../hooks/useTx";
import type { BountyView } from "../../lib/bounties";
import { bountyPhase } from "../../lib/bountyPhase";
import type { Share, ShareView } from "../../lib/claims";
import { formatDate } from "../../lib/format";
import type { SubmissionView } from "../../lib/submissions";
import { BountyOutcome } from "./BountyOutcome";

vi.mock("../../hooks/useShare", () => ({ useShare: vi.fn() }));
vi.mock("../../hooks/useCloseBounty", () => ({ useCloseBounty: vi.fn() }));
vi.mock("../../hooks/useBountyReviewers", () => ({ useBountyReviewers: vi.fn() }));
vi.mock("../../hooks/useSubmissions", () => ({ useSubmissions: vi.fn() }));
// Tested on its own (ClaimButton.test.tsx): here, only what it is given.
const claimButton = vi.hoisted(() => vi.fn());
vi.mock("./ClaimButton", () => ({
  ClaimButton: (props: { label: string }) => {
    claimButton(props);
    return <button type="button">{props.label}</button>;
  },
}));

const USER1: Address = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8"; // owner
const USER2: Address = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC"; // hunter #2, the winner
const USER3: Address = "0x90F79bf6EB2c4f870365E785982E1f101E93b906"; // seated reviewer
const USER4: Address = "0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65";
const USER5: Address = "0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc";
const USER6: Address = "0x976EA74026E726554dB657fA54763abd0C3a0aa9"; // hunter #1
const USER7: Address = "0x14dC79964da2C08b23698B3D3cc7Ca32193d9955"; // hunter #3, pull request never sent
const LINT = 10n ** 18n;
const SHA: Hex = `0x${"a1".repeat(20)}`;
const CLAIM_HASH = `0x${"cd".repeat(32)}` as const;
const NOW = 1_800_500_000n;

/** Bounty 3, closed: submission #2 (USER2) won tier 2. Ladder 100/200/300/400 LINT, 3 seats, fee 5, stake 5. */
const CLOSED: BountyView = {
  id: 3n,
  state: 3,
  owner: USER1,
  rewardLadder: [100n * LINT, 200n * LINT, 300n * LINT, 400n * LINT],
  reviewerSeats: 3,
  reviewersJoined: 3,
  reviewerFee: 5n * LINT,
  hunterStake: 5n * LINT,
  issueUrl: "https://github.com/PO-software/decentralized-bounty-testing/issues/3",
  createdAt: 1_790_000_000n,
  registrationEnd: 1_792_000_000n,
  deadline: 1_798_000_000n,
  reviewEnd: 1_800_000_000n,
  winningSubmissionId: 2n,
  bestScore: 2,
  submissionCount: 1n,
};
const CANCELLED: BountyView = { ...CLOSED, state: 4, reviewersJoined: 1, winningSubmissionId: 0n, bestScore: 0 };

const SUBMISSIONS: SubmissionView[] = [
  { id: 1n, hunter: USER6, opened: { commitSha: SHA, prUrl: "https://github.com/PO-software/decentralized-bounty-testing/pull/57", scores: [] } },
  { id: 2n, hunter: USER2, opened: { commitSha: SHA, prUrl: "https://github.com/PO-software/decentralized-bounty-testing/pull/58", scores: [] } },
  { id: 3n, hunter: USER7 },
];

const hardhat: ReadChain = {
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
  switchToDefault: () => {},
};

const claimable: ShareView = { status: { status: "claimable" } };
const close = vi.fn();
const refetch = vi.fn();

type Options = {
  bounty?: BountyView;
  /** null: no wallet connected. */
  account?: Address | null;
  shares?: Partial<Record<Address, Partial<ShareResult>>>;
  closeState?: TxState<{ state: number }>;
  now?: bigint;
};

function outcome(bounty: BountyView, account: Address | undefined, now: bigint, onChanged = vi.fn()) {
  const read = { ...hardhat, account, isConnected: account !== undefined };
  return (
    <BountyOutcome bounty={bounty} phase={bountyPhase(bounty, now)} read={read} now={now} onChanged={onChanged} />
  );
}

function setup({ bounty = CLOSED, account = USER2, shares = {}, closeState = { status: "idle" }, now = NOW }: Options = {}) {
  vi.mocked(useBountyReviewers).mockReturnValue({
    reviewers: [USER3, USER4, USER5],
    isLoading: false,
    isError: false,
    refetch: () => {},
  });
  vi.mocked(useSubmissions).mockReturnValue({ submissions: SUBMISSIONS, isError: false, refetch: () => {} });
  vi.mocked(useShare).mockImplementation((read) => ({
    view: claimable,
    isLoading: false,
    isError: false,
    refetch,
    ...(read.account ? shares[read.account] : {}),
  }));
  vi.mocked(useCloseBounty).mockReturnValue({ state: closeState, close, reset: () => {} });
  const onChanged = vi.fn();
  const view = render(outcome(bounty, account ?? undefined, now, onChanged));
  return { ...view, onChanged };
}

const lastClaimButton = () => claimButton.mock.calls.at(-1)?.[0] as { bountyId: bigint; share: Share; label: string };

describe("BountyOutcome", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    close.mockResolvedValue(undefined);
  });

  it("shows the winner and the winner's share: reward + stake back, with its Claim button", () => {
    setup();

    expect(screen.getByText("#2 by 0x3C4…3BC won tier 2 · 200 LINT")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Your share · hunter, submission #2" })).toBeInTheDocument();
    expect(screen.getByText("reward 200 LINT + stake back 5 LINT = 205 LINT")).toBeInTheDocument();
    expect(lastClaimButton()).toMatchObject({ bountyId: 3n, share: { role: "hunter", submissionId: 2n }, label: "Claim 205 LINT" });
    expect(vi.mocked(useShare)).toHaveBeenLastCalledWith(
      expect.objectContaining({ account: USER2 }),
      CLOSED,
      { role: "hunter", submissionId: 2n },
    );
  });

  it("gives another hunter who reached tier 1 their stake back", () => {
    setup({ account: USER6 });

    expect(screen.getByText("stake back: 5 LINT")).toBeInTheDocument();
    expect(lastClaimButton()).toMatchObject({ label: "Claim 5 LINT" });
  });

  it("shows a reviewer the full fee, and the owner what comes back", () => {
    const { unmount } = setup({ account: USER3 });
    expect(screen.getByText("the full fee: 5 LINT")).toBeInTheDocument();
    expect(lastClaimButton()).toMatchObject({ share: { role: "reviewer" }, label: "Claim 5 LINT" });
    unmount();

    setup({ account: USER1 });
    expect(screen.getByText("back from the max reward: 200 LINT")).toBeInTheDocument();
    expect(lastClaimButton()).toMatchObject({ share: { role: "owner" }, label: "Claim 200 LINT" });
  });

  it("gives the owner no button after a top-tier win", () => {
    setup({ bounty: { ...CLOSED, bestScore: 4 }, account: USER1 });

    expect(screen.getByText("nothing comes back: the top tier was won")).toBeInTheDocument();
    expect(claimButton).not.toHaveBeenCalled();
  });

  it("says no winner, and gives the owner the whole max reward back", async () => {
    setup({ bounty: { ...CLOSED, winningSubmissionId: 0n, bestScore: 0 }, account: USER1 });

    expect(screen.getByText("No winner: the owner gets the whole max reward back.")).toBeInTheDocument();
    expect(screen.getByText("back from the max reward: 400 LINT")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Why no winner" }));
    expect(screen.getByText("No pull request had more than half of the seats score it 1 or more.")).toBeInTheDocument();
  });

  it("shows a claimed share with its date and proof", () => {
    setup({
      shares: {
        [USER2]: { view: { status: { status: "claimed" }, claim: { amount: 205n * LINT, txHash: CLAIM_HASH, timestamp: NOW } } },
      },
    });

    expect(screen.getByText(`✓ you claimed 205 LINT on ${formatDate(NOW)}`, { exact: false })).toBeInTheDocument();
    expect(screen.getByText(`tx ${CLAIM_HASH}`, { exact: false })).toBeInTheDocument(); // a local chain has no explorer
    expect(claimButton).not.toHaveBeenCalled();
  });

  it("explains a burned stake: scored 0 by a majority, or the pull request never sent", () => {
    const burned = { view: { status: { status: "burned" as const } } };
    const { unmount } = setup({ shares: { [USER2]: burned } });
    expect(screen.getByText("Your 5 LINT stake was burned: more than half of the seats scored your pull request 0.")).toBeInTheDocument();
    unmount();

    setup({ account: USER7, shares: { [USER7]: burned } });
    expect(
      screen.getByText("Your 5 LINT stake was burned: you didn't send your pull request before the deadline."),
    ).toBeInTheDocument();
    expect(claimButton).not.toHaveBeenCalled();
  });

  it("on a cancelled bounty, gives the owner everything back and a seated reviewer no fee", () => {
    const { unmount } = setup({ bounty: CANCELLED, account: USER1 });
    expect(screen.getByText("Cancelled: its seats were never all taken. The owner gets everything back.")).toBeInTheDocument();
    expect(screen.getByText("everything comes back: 415 LINT")).toBeInTheDocument();
    expect(lastClaimButton()).toMatchObject({ label: "Claim 415 LINT" });
    unmount();

    setup({ bounty: CANCELLED, account: USER3, shares: { [USER3]: { view: { status: { status: "no-fee" } } } } });
    expect(screen.getByText("cancelled before it opened: no fee")).toBeInTheDocument();
  });

  it("on a bounty cancelled because nobody submitted, says so, and gives a seated reviewer no fee", () => {
    const empty: BountyView = { ...CANCELLED, reviewersJoined: 3, submissionCount: 0n };
    const { unmount } = setup({ bounty: empty, account: USER1 });
    expect(
      screen.getByText(
        "Cancelled: nobody submitted before the deadline. The owner gets everything back, the reviewers' fees included.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("everything comes back: 415 LINT")).toBeInTheDocument();
    unmount();

    setup({ bounty: empty, account: USER3, shares: { [USER3]: { view: { status: { status: "no-fee" } } } } });
    expect(screen.getByText("cancelled, nobody submitted: no fee")).toBeInTheDocument();
  });

  it("shows the contract's own refusal in plain words", () => {
    setup({ shares: { [USER2]: { view: { status: { status: "refused", message: "This submission doesn't exist." } } } } });

    expect(screen.getByRole("alert")).toHaveTextContent("This submission doesn't exist.");
  });

  it("gives the result and the share their own boxes", () => {
    setup();

    expect(within(screen.getByRole("region", { name: "Result" })).getByText("#2 by 0x3C4…3BC won tier 2 · 200 LINT")).toBeInTheDocument();
    expect(
      within(screen.getByRole("region", { name: "Your share · hunter, submission #2" })).getByText(
        "reward 200 LINT + stake back 5 LINT = 205 LINT",
      ),
    ).toBeInTheDocument();
  });

  it("asks a visitor without a wallet to connect, in the result's box", () => {
    setup({ account: null });

    expect(within(screen.getByRole("region", { name: "Result" })).getByText("Connect your wallet to see your share.")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: /Your share/ })).not.toBeInTheDocument();
  });

  it("asks a visitor without a wallet to connect, with the result above", () => {
    setup({ account: null });

    expect(screen.getByText("#2 by 0x3C4…3BC won tier 2 · 200 LINT")).toBeInTheDocument();
    expect(screen.getByText("Connect your wallet to see your share.")).toBeInTheDocument();
    expect(claimButton).not.toHaveBeenCalled();
  });

  it("shows no share to a wallet that took no part", () => {
    setup({ account: "0xa0Ee7A142d267C1f36714E4a8F75612F20a79720" });

    expect(screen.queryByRole("heading", { name: /Your share/ })).not.toBeInTheDocument();
  });

  it("says it couldn't check the share, offers to check again, shows no Claim button", async () => {
    setup({ shares: { [USER2]: { view: undefined, isError: true } } });

    expect(screen.getByText("Couldn't check your share. Try again later.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "check again" }));
    expect(refetch).toHaveBeenCalledOnce();
    expect(claimButton).not.toHaveBeenCalled();
  });

  it("says while the share is being checked", () => {
    setup({ shares: { [USER2]: { view: undefined, isLoading: true } } });

    expect(screen.getByText("checking your share…")).toBeInTheDocument();
  });

  it("follows a wallet switch to the new wallet's share", () => {
    const { rerender } = setup();
    expect(lastClaimButton()).toMatchObject({ label: "Claim 205 LINT" });

    rerender(outcome(CLOSED, USER3, NOW));

    expect(screen.queryByText("reward 200 LINT + stake back 5 LINT = 205 LINT")).not.toBeInTheDocument();
    expect(screen.getByText("the full fee: 5 LINT")).toBeInTheDocument();
    expect(lastClaimButton()).toMatchObject({ share: { role: "reviewer" }, label: "Claim 5 LINT" });
  });

  describe("the next step of a due bounty", () => {
    const OPEN: BountyView = { ...CLOSED, state: 1, winningSubmissionId: 0n, bestScore: 0 };
    const IN_REVIEW: BountyView = { ...OPEN, state: 2 };

    it("gives the next step its own box", () => {
      setup({ bounty: OPEN, account: USER6, now: OPEN.deadline + 1n });

      const step = screen.getByRole("region", { name: "Next step" });
      expect(within(step).getByText(`Submissions closed on ${formatDate(OPEN.deadline)}.`)).toBeInTheDocument();
      expect(within(step).getByRole("button", { name: "End submissions" })).toBeInTheDocument();
    });

    it("ends the submissions of an open bounty past its deadline, then reads the bounties again", async () => {
      const { onChanged } = setup({ bounty: OPEN, account: USER6, now: OPEN.deadline + 1n });

      expect(screen.getByText(`Submissions closed on ${formatDate(OPEN.deadline)}.`)).toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: "End submissions" }));

      expect(close).toHaveBeenCalledExactlyOnceWith(3n, "openReview");
      expect(onChanged).toHaveBeenCalledOnce();
    });

    it("says the review is over too when an open bounty is past its review end: end the submissions, then close", async () => {
      setup({ bounty: OPEN, account: USER6, now: OPEN.reviewEnd + 1n });

      await userEvent.click(screen.getByRole("button", { name: "About this step" }));
      expect(
        screen.getByText(
          `The review period ended too, on ${formatDate(OPEN.reviewEnd)}: end the submissions, then close the bounty. KeeperHub does both automatically too.`,
        ),
      ).toBeInTheDocument();
      expect(screen.queryByText(/reviewers finish scoring/)).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "End submissions" })).toBeInTheDocument();
    });

    it("closes a bounty past its review end", async () => {
      setup({ bounty: IN_REVIEW, account: USER6, now: IN_REVIEW.reviewEnd + 1n });

      expect(screen.getByText(`The review ended on ${formatDate(IN_REVIEW.reviewEnd)}.`)).toBeInTheDocument();
      expect(screen.queryByText(/Closing makes the result final/)).not.toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: "About this step" }));
      expect(
        screen.getByText("Closing makes the result final and burns the lost stakes. KeeperHub does it automatically too."),
      ).toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: "Close this bounty" }));

      expect(close).toHaveBeenCalledExactlyOnceWith(3n, "finalize");
    });

    it("closes (cancels) a bounty whose seats never filled", () => {
      const joining: BountyView = { ...OPEN, state: 0, reviewersJoined: 1 };
      setup({ bounty: joining, account: USER6, now: joining.registrationEnd + 1n });

      expect(
        screen.getByText(`Registration ended on ${formatDate(joining.registrationEnd)} with free seats: closing cancels it.`),
      ).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Close this bounty" })).toBeInTheDocument();
    });

    it("closes (cancels) an open bounty nobody submitted to: there is nothing to review", async () => {
      const empty: BountyView = { ...OPEN, submissionCount: 0n };
      setup({ bounty: empty, account: USER6, now: empty.deadline + 1n });

      expect(
        screen.getByText(`Submissions closed on ${formatDate(empty.deadline)} with no submission: closing cancels it.`),
      ).toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: "About this step" }));
      expect(
        screen.getByText("The owner then gets everything back, the reviewers' fees included. KeeperHub does it automatically too."),
      ).toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: "Close this bounty" }));

      expect(close).toHaveBeenCalledExactlyOnceWith(3n, "openReview");
    });

    it("reads the bounties again even when the contract refuses: someone may have closed it already", async () => {
      close.mockImplementation(async () => {});
      const { onChanged } = setup({
        bounty: IN_REVIEW,
        account: USER6,
        now: IN_REVIEW.reviewEnd + 1n,
        closeState: {
          status: "error",
          message: "This bounty isn't due for that step, or someone already did it: reload the page.",
        },
      });

      expect(screen.getByRole("alert")).toHaveTextContent("someone already did it");
      await userEvent.click(screen.getByRole("button", { name: "Close this bounty" }));
      expect(onChanged).toHaveBeenCalledOnce();
    });

    it("offers nothing before the review end, and no button without a wallet", () => {
      const { unmount } = setup({ bounty: IN_REVIEW, account: USER6, now: IN_REVIEW.reviewEnd });
      expect(screen.queryByRole("button")).not.toBeInTheDocument();
      unmount();

      setup({ bounty: IN_REVIEW, account: null, now: IN_REVIEW.reviewEnd + 1n });
      expect(screen.getByText(`The review ended on ${formatDate(IN_REVIEW.reviewEnd)}.`)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Close this bounty" })).not.toBeInTheDocument();
    });
  });
});
