import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import type { Address, Hex } from "viem";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useBountyReviewers } from "../hooks/useBountyReviewers";
import { usePull } from "../hooks/usePull";
import type { ReadChain } from "../hooks/useReadChain";
import { useSubmissions } from "../hooks/useSubmissions";
import { useSubmitFix } from "../hooks/useSubmitFix";
import { useTokenBalance } from "../hooks/useTokenBalance";
import type { BountyView } from "../lib/bounties";
import type { BountyPhase } from "../lib/bountyPhase";
import type { PullCheck } from "../lib/github";
import { parsePullUrl } from "../lib/pullUrl";
import type { SubmissionView } from "../lib/submissions";
import { Submissions } from "./Submissions";

vi.mock("../hooks/useSubmissions", () => ({ useSubmissions: vi.fn() }));
vi.mock("../hooks/useBountyReviewers", () => ({ useBountyReviewers: vi.fn() }));
vi.mock("../hooks/useTokenBalance", () => ({ useTokenBalance: vi.fn() }));
vi.mock("../hooks/useSubmitFix", () => ({ useSubmitFix: vi.fn() }));
vi.mock("../hooks/usePull", () => ({ usePull: vi.fn() }));

const USER1: Address = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8"; // bounty owner
const USER2: Address = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC"; // seated reviewer
const USER3: Address = "0x90F79bf6EB2c4f870365E785982E1f101E93b906"; // hunter, connected
const USER4: Address = "0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65"; // hunter who submitted
const LINT = 10n ** 18n;
const SHA_A: Hex = `0x${"a1".repeat(20)}`;
const SHA_B: Hex = `0x${"b2".repeat(20)}`;
const HEAD = "c3".repeat(20);
const MY_PR = "https://github.com/acme/vault/pull/60";

const BOUNTY: BountyView = {
  id: 3n,
  state: 1,
  owner: USER1,
  rewardLadder: [100n * LINT, 200n * LINT, 300n * LINT, 400n * LINT],
  reviewerSeats: 3,
  reviewersJoined: 3,
  reviewerFee: 5n * LINT,
  reviewerStake: 20n * LINT,
  hunterStake: 5n * LINT,
  issueUrl: "https://github.com/acme/vault/issues/42",
  createdAt: 1_790_000_000n,
  registrationEnd: 1_792_000_000n,
  deadline: 1_800_000_000n,
  reviewEnd: 1_800_300_000n,
};

const SUBMITTED: SubmissionView = { hunter: USER4, prUrl: "https://github.com/acme/vault/pull/57", commitSha: SHA_A };

const hardhat: ReadChain = {
  chainId: 31337,
  chainName: "Hardhat",
  account: USER3,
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

const found = (body: string, title = "Cut gas", headSha = HEAD): PullCheck => ({ status: "found", title, body, headSha });

const submit = vi.fn();
const recheck = vi.fn();

function setup(
  p: {
    bounty?: Partial<BountyView>;
    phase?: BountyPhase;
    read?: Partial<ReadChain>;
    submissions?: SubmissionView[];
    seated?: Address[];
    balance?: bigint;
    /** What GitHub answers, by normalized pull request URL. */
    pulls?: Record<string, PullCheck>;
  } = {},
) {
  const pulls: Record<string, PullCheck> = {
    [SUBMITTED.prUrl]: found(`Fixes #42\n\nwallet ${USER4}`),
    [MY_PR]: found(`Fixes #42\n\nwallet ${USER3}`),
    ...p.pulls,
  };
  vi.mocked(useSubmissions).mockReturnValue({ submissions: p.submissions ?? [SUBMITTED], isError: false, refetch: () => {} });
  vi.mocked(useBountyReviewers).mockReturnValue({
    reviewers: p.seated ?? [USER2],
    isLoading: false,
    isError: false,
    refetch: () => {},
  });
  vi.mocked(useTokenBalance).mockReturnValue(p.balance ?? 100n * LINT);
  vi.mocked(useSubmitFix).mockReturnValue({
    approval: { status: "idle" },
    state: { status: "idle" },
    submit,
    reset: () => {},
  });
  vi.mocked(usePull).mockImplementation((url?: string) => {
    const ref = url === undefined ? undefined : parsePullUrl(url);
    return { ref, check: ref ? pulls[ref.url] : undefined, isChecking: false, recheck };
  });
  render(
    <MemoryRouter>
      <Submissions bounty={{ ...BOUNTY, ...p.bounty }} phase={p.phase ?? "open"} read={{ ...hardhat, ...p.read }} />
    </MemoryRouter>,
  );
  return { user: userEvent.setup() };
}

const list = () => screen.getByRole("list", { name: "submissions" });
const prField = () => screen.getByRole("textbox", { name: "pull request URL" });
const submitButton = () => screen.getByRole("button", { name: "submit fix" });

describe("Submissions", () => {
  beforeEach(() => vi.clearAllMocks());

  describe("list", () => {
    it("shows each submission's hunter, pull request, commit and check result", () => {
      setup();

      const row = within(list()).getByRole("listitem");
      expect(row).toHaveTextContent(USER4);
      expect(within(row).getByRole("link", { name: "acme/vault#57 ↗" })).toHaveAttribute("href", SUBMITTED.prUrl);
      expect(within(row).getByRole("link", { name: "a1a1a1a" })).toHaveAttribute(
        "href",
        `https://github.com/acme/vault/commit/${"a1".repeat(20)}`,
      );
      expect(row).toHaveTextContent("verified");
      expect(row).not.toHaveTextContent("unverified");
    });

    it("never links to an address that isn't a pull request on the bounty's repository", () => {
      // submit accepts any string when called directly.
      setup({ submissions: [{ hunter: USER4, prUrl: "https://evil.example/login", commitSha: SHA_B }] });

      const row = within(list()).getByRole("listitem");
      expect(within(row).queryByRole("link", { name: /evil/ })).not.toBeInTheDocument();
      expect(row).toHaveTextContent("https://evil.example/login");
      expect(row).toHaveTextContent("unverified · not a pull request on acme/vault");
    });

    it.each([
      ["the hunter's wallet isn't in the description", found("Fixes #42"), "unverified · hunter's wallet not in the description"],
      ["it doesn't reference the issue", found(`wallet ${USER4}`), "unverified · doesn't reference #42"],
      ["it doesn't exist", { status: "not-found" } as PullCheck, "unverified · pull request not found"],
      ["GitHub can't be reached", { status: "unreachable" } as PullCheck, "not checked · GitHub unreachable"],
    ])("says why a submission isn't verified when %s", (_, pull, text) => {
      setup({ pulls: { [SUBMITTED.prUrl]: pull } });

      expect(within(list()).getByRole("listitem")).toHaveTextContent(text);
    });

    it("marks the connected wallet's submission", () => {
      setup({ read: { account: USER4 } });

      expect(within(list()).getByRole("listitem")).toHaveTextContent(`${USER4} (you)`);
    });

    it("says when no fix is submitted yet", () => {
      setup({ submissions: [] });

      expect(screen.getByText("No submission yet.")).toBeInTheDocument();
    });

    it("says hunters can submit once every reviewer seat is taken", () => {
      setup({ bounty: { state: 0, reviewersJoined: 1 }, phase: "reviewers-join", submissions: [] });

      expect(screen.getByText("Hunters can submit once every reviewer seat is taken.")).toBeInTheDocument();
      expect(screen.queryByRole("textbox", { name: "pull request URL" })).not.toBeInTheDocument();
    });
  });

  describe("submit form", () => {
    it("checks the pull request on GitHub, then submits it with its latest commit", async () => {
      const { user } = setup();

      expect(screen.getByText(/Lock 5 LINT as your stake/)).toBeInTheDocument();
      await user.type(prField(), `${MY_PR}/files`);

      expect(screen.getByText("✓ references #42")).toBeInTheDocument();
      expect(screen.getByText("✓ your wallet is in its description")).toBeInTheDocument();
      expect(screen.getByText(/commit to judge: c3c3c3c/)).toBeInTheDocument();
      await user.click(submitButton());

      expect(submit).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ id: 3n, hunterStake: 5n * LINT }),
        { prUrl: MY_PR, commitSha: `0x${HEAD}` },
        expect.any(Function),
      );
    });

    it("asks GitHub again on request, e.g. after a new commit", async () => {
      const { user } = setup();
      await user.type(prField(), MY_PR);

      await user.click(screen.getByRole("button", { name: "check again" }));

      expect(recheck).toHaveBeenCalledOnce();
    });

    it("blocks a pull request whose description lacks the wallet, and says what to add", async () => {
      const { user } = setup({ pulls: { [MY_PR]: found("Fixes #42") } });

      await user.type(prField(), MY_PR);

      expect(screen.getByText(`✗ Its description must hold your wallet address, ${USER3}.`)).toBeInTheDocument();
      expect(submitButton()).toBeDisabled();
    });

    it("blocks a pull request that doesn't reference the issue", async () => {
      const { user } = setup({ pulls: { [MY_PR]: found(`wallet ${USER3}`) } });

      await user.type(prField(), MY_PR);

      expect(screen.getByText("✗ Its title or description must reference #42.")).toBeInTheDocument();
      expect(submitButton()).toBeDisabled();
    });

    it("blocks a pull request on another repository, without asking GitHub", async () => {
      const { user } = setup();

      await user.type(prField(), "https://github.com/someone/vault/pull/3");

      expect(screen.getByText("✗ This pull request is on someone/vault, not on acme/vault.")).toBeInTheDocument();
      expect(submitButton()).toBeDisabled();
      expect(usePull).not.toHaveBeenCalledWith("https://github.com/someone/vault/pull/3");
    });

    it("blocks a commit already submitted", async () => {
      const { user } = setup({ pulls: { [MY_PR]: found(`Fixes #42 ${USER3}`, "Cut gas", "a1".repeat(20)) } });

      await user.type(prField(), MY_PR);

      expect(screen.getByText("✗ This commit was already submitted.")).toBeInTheDocument();
      expect(submitButton()).toBeDisabled();
    });

    it("explains the address shape when it isn't a pull request URL", async () => {
      const { user } = setup();

      await user.type(prField(), "https://github.com/acme/vault/issues/42");

      expect(screen.getByText(/Enter a GitHub pull request address/)).toBeInTheDocument();
      expect(submitButton()).toBeDisabled();
    });

    it("when GitHub can't be reached, lets the hunter type the commit, and says it will show as unverified", async () => {
      const { user } = setup({ pulls: { [MY_PR]: { status: "unreachable" } } });
      await user.type(prField(), MY_PR);
      expect(screen.getByText(/Couldn't check the pull request on GitHub/)).toBeInTheDocument();
      expect(submitButton()).toBeDisabled();

      await user.type(screen.getByRole("textbox", { name: "commit to judge" }), "D4".repeat(20));
      await user.click(submitButton());

      expect(submit).toHaveBeenCalledWith(expect.anything(), { prUrl: MY_PR, commitSha: `0x${"d4".repeat(20)}` }, expect.any(Function));
    });

    it("asks for LINT first when the wallet holds less than the stake", async () => {
      const { user } = setup({ balance: 1n * LINT });

      await user.type(prField(), MY_PR);

      expect(submitButton()).toBeDisabled();
      expect(screen.getByText("You have only 1 LINT.", { exact: false })).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Buy LINT in the shop" })).toHaveAttribute("href", "/shop");
    });

    it.each([
      ["no wallet is connected", { read: { account: undefined, isConnected: false } }],
      ["the wallet created the bounty", { read: { account: USER1 } }],
      ["the wallet reviews the bounty", { read: { account: USER2 } }],
      ["the wallet already submitted", { read: { account: USER4 } }],
      ["the deadline has passed", { phase: "review" as const }],
      ["the review is over", { phase: "ended" as const }],
    ])("isn't offered when %s", (_, p) => {
      setup(p);

      expect(screen.queryByRole("textbox", { name: "pull request URL" })).not.toBeInTheDocument();
    });
  });
});
