import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import type { Address, Hash, Hex } from "viem";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useBountyReviewers } from "../../hooks/useBountyReviewers";
import { usePrivileged } from "../../hooks/usePrivileged";
import { useCommitCheck } from "../../hooks/useCommitCheck";
import { usePull } from "../../hooks/usePull";
import type { ReadChain } from "../../hooks/useReadChain";
import { useScore } from "../../hooks/useScore";
import { useSubmissions } from "../../hooks/useSubmissions";
import { useSubmitFix } from "../../hooks/useSubmitFix";
import { useTokenBalance } from "../../hooks/useTokenBalance";
import type { TxState } from "../../hooks/useTx";
import type { BountyView } from "../../lib/bounties";
import type { BountyPhase } from "../../lib/bountyPhase";
import type { CommitCheck } from "../../lib/commitCheck";
import type { PullCheck } from "../../lib/github";
import { rememberLockedCommit } from "../../lib/lockedCommit";
import { parsePullUrl } from "../../lib/pullUrl";
import type { SubmissionView } from "../../lib/submissions";
import { shortAddress } from "../../lib/format";
import { Submissions } from "./Submissions";

vi.mock("../../hooks/useSubmissions", () => ({ useSubmissions: vi.fn() }));
vi.mock("../../hooks/useBountyReviewers", () => ({ useBountyReviewers: vi.fn() }));
vi.mock("../../hooks/useTokenBalance", () => ({ useTokenBalance: vi.fn() }));
vi.mock("../../hooks/useSubmitFix", () => ({ useSubmitFix: vi.fn() }));
vi.mock("../../hooks/usePull", () => ({ usePull: vi.fn() }));
vi.mock("../../hooks/useCommitCheck", () => ({ useCommitCheck: vi.fn() }));
vi.mock("../../hooks/useScore", () => ({ useScore: vi.fn() }));
vi.mock("../../hooks/usePrivileged", () => ({ usePrivileged: vi.fn() }));

const USER1: Address = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8"; // bounty owner
const USER2: Address = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC"; // seated reviewer
const USER3: Address = "0x90F79bf6EB2c4f870365E785982E1f101E93b906"; // hunter, connected
const USER4: Address = "0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65"; // hunter who submitted
const USER5: Address = "0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc"; // another hunter
const USER6: Address = "0x976EA74026E726554dB657fA54763abd0C3a0aa9"; // another seated reviewer
const LINT = 10n ** 18n;
const SHA_A: Hex = `0x${"a1".repeat(20)}`;
const SHA_B: Hex = `0x${"b2".repeat(20)}`;
const SHA_D: Hex = `0x${"d4".repeat(20)}`;
const HEAD = "c3".repeat(20);
const MY_PR = "https://github.com/PO-software/decentralized-bounty-testing/pull/14";

const BOUNTY: BountyView = {
  id: 3n,
  state: 1,
  owner: USER1,
  rewardLadder: [100n * LINT, 200n * LINT, 300n * LINT, 400n * LINT],
  reviewerSeats: 3,
  reviewersJoined: 3,
  reviewerFee: 5n * LINT,
  hunterStake: 5n * LINT,
  issueUrl: "https://github.com/PO-software/decentralized-bounty-testing/issues/1",
  createdAt: 1_790_000_000n,
  registrationEnd: 1_792_000_000n,
  deadline: 1_800_000_000n,
  reviewEnd: 1_800_300_000n,
  winningSubmissionId: 0n,
  bestScore: 0,
  submissionCount: 1n,
};

const PR2 = "https://github.com/PO-software/decentralized-bounty-testing/pull/2";
const SUBMITTED: SubmissionView = { id: 1n, hunter: USER4, opened: { commitSha: SHA_A, prUrl: PR2, scores: [] } };
/** The connected hunter's commit, locked as submission #2, its pull request not sent yet. */
const MINE_LOCKED: SubmissionView = { id: 2n, hunter: USER3 };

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

const lock = vi.fn();
const send = vi.fn();
const recheck = vi.fn();
const sendScore = vi.fn();
/** What useScore returns from now on (the review transaction's state). */
const scoreState = (state: TxState<{ submissionId: bigint; score: number }>) =>
  vi.mocked(useScore).mockReturnValue({ state, send: sendScore, reset: () => {} });
const onScored = vi.fn();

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
    /** What the simulated submit says, once there is a commit to check. */
    commitCheck?: CommitCheck | { status: "checking" } | { status: "unreachable"; retry: () => void };
    /** The commit this browser remembers the connected wallet locked. */
    locked?: Hex;
    /** The seated reviewers' list is still loading. */
    seatedLoading?: boolean;
    /** The review transaction's state. */
    score?: TxState<{ submissionId: bigint; score: number }>;
    /** The connected wallet's role that bars it from submitting: the admin, or a reviewer in the pool. */
    privileged?: "admin" | "reviewer" | "loading";
  } = {},
) {
  const pulls: Record<string, PullCheck> = {
    [PR2]: found(`Fixes #1\n\nwallet ${USER4}`),
    [MY_PR]: found(`Fixes #1\n\nwallet ${USER3}`),
    ...p.pulls,
  };
  const read = { ...hardhat, ...p.read };
  if (p.locked && read.account && read.deployment) {
    const key = { chainId: read.chainId, bountyManager: read.deployment.bountyManager, bountyId: BOUNTY.id, account: read.account };
    rememberLockedCommit(key, p.locked);
  }
  vi.mocked(useSubmissions).mockReturnValue({ submissions: p.submissions ?? [SUBMITTED], isError: false, refetch: () => {} });
  vi.mocked(useBountyReviewers).mockReturnValue({
    reviewers: p.seatedLoading ? undefined : (p.seated ?? [USER2]),
    isLoading: false,
    isError: false,
    refetch: () => {},
  });
  vi.mocked(useTokenBalance).mockReturnValue(p.balance ?? 100n * LINT);
  vi.mocked(usePrivileged).mockReturnValue(
    p.privileged === "loading" ? { isLoading: true } : { role: p.privileged, isLoading: false },
  );
  vi.mocked(useSubmitFix).mockReturnValue({
    approval: { status: "idle" },
    lockState: { status: "idle" },
    sendState: { status: "idle" },
    lock,
    send,
    reset: () => {},
  });
  vi.mocked(usePull).mockImplementation((url?: string) => {
    const ref = url === undefined ? undefined : parsePullUrl(url);
    return { ref, check: ref ? pulls[ref.url] : undefined, isChecking: false, recheck };
  });
  scoreState(p.score ?? { status: "idle" });
  vi.mocked(useCommitCheck).mockImplementation((_, check) => (check === undefined ? undefined : (p.commitCheck ?? { status: "ok" })));
  const ui = (r: ReadChain) => (
    <MemoryRouter>
      <Submissions bounty={{ ...BOUNTY, ...p.bounty }} phase={p.phase ?? "open"} read={r} onScored={onScored} />
    </MemoryRouter>
  );
  const view = render(ui(read));
  return {
    user: userEvent.setup(),
    /** Renders again, e.g. after scoreState() or with another account. */
    rerender: (more: Partial<ReadChain> = {}) => view.rerender(ui({ ...read, ...more })),
  };
}

const list = () => screen.getByRole("list", { name: "submissions" });
/** The submissions themselves, not the score boxes listed inside each. */
const rows = () => within(list()).getAllByRole("listitem").filter((item) => item.parentElement === list());
/** What a row's scoring block says under a label ("Reviewer scores", "Tier"). */
const stat = (row: HTMLElement, term: string) => within(row).getByText(term, { selector: "dt" }).nextElementSibling?.textContent;
/** A row's score boxes, one per seat in the order the scores came, "" for a seat yet to score. */
const boxes = (row: HTMLElement) =>
  within(within(row).getByRole("list", { name: /^scores/ }))
    .getAllByRole("listitem")
    .map((box) => box.textContent);
const hashField = () => screen.getByRole("textbox", { name: "commit hash" });
const lockButton = () => screen.getByRole("button", { name: "lock my commit" });
const prField = () => screen.getByRole("textbox", { name: "pull request URL" });
const sendButton = () => screen.getByRole("button", { name: "send pull request" });
const NOT_OPEN =
  "This bounty doesn't take submissions now: it's still waiting for reviewers, its deadline has passed, or it's closed.";

describe("Submissions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  describe("list", () => {
    it("shows each submission's id, pull request title, hunter, links and check result", () => {
      setup();

      const [row] = rows();
      expect(row).toHaveTextContent("#1");
      expect(within(row!).getByText("Cut gas")).toBeInTheDocument();
      expect(within(row!).getByTitle(USER4)).toHaveTextContent(shortAddress(USER4));
      expect(within(row!).getByRole("link", { name: "PO-software/decentralized-bounty-testing#2 ↗" })).toHaveAttribute("href", PR2);
      expect(within(row!).getByRole("link", { name: "a1a1a1a" })).toHaveAttribute(
        "href",
        `https://github.com/PO-software/decentralized-bounty-testing/commit/${"a1".repeat(20)}`,
      );
      expect(row).toHaveTextContent("verified");
      expect(row).not.toHaveTextContent("unverified");
    });

    it("never links to an address that isn't a pull request on the bounty's repository", () => {
      // submit accepts any string when called directly.
      setup({ submissions: [{ id: 1n, hunter: USER4, opened: { commitSha: SHA_B, prUrl: "https://evil.example/login", scores: [] } }] });

      const [row] = rows();
      expect(within(row!).queryByRole("link", { name: /evil/ })).not.toBeInTheDocument();
      expect(row).toHaveTextContent("https://evil.example/login");
      expect(row).toHaveTextContent("unverified · not a pull request on PO-software/decentralized-bounty-testing");
    });

    it.each([
      ["the hunter's wallet isn't in the description", found("Fixes #1"), "unverified · hunter's wallet not in the description"],
      ["it doesn't reference the issue", found(`wallet ${USER4}`), "unverified · doesn't reference #1"],
      ["it doesn't exist", { status: "not-found" } as PullCheck, "unverified · pull request not found"],
      ["GitHub can't be reached", { status: "unreachable" } as PullCheck, "not checked · GitHub unreachable"],
    ])("says why a submission isn't verified when %s", (_, pull, text) => {
      setup({ pulls: { [PR2]: pull } });

      expect(rows()[0]).toHaveTextContent(text);
    });

    it("says a locked submission's pull request isn't sent yet", () => {
      setup({ submissions: [SUBMITTED, { id: 2n, hunter: USER5 }] });

      expect(rows()[1]).toHaveTextContent("#2");
      expect(within(rows()[1]!).getByText("locked")).toBeInTheDocument();
      expect(rows()[1]).toHaveTextContent("pull request not sent yet");
    });

    it("marks a later submission of the same commit as a copy of the earliest, instead of a verdict", () => {
      const pr13 = "https://github.com/PO-software/decentralized-bounty-testing/pull/13";
      setup({
        submissions: [SUBMITTED, { id: 2n, hunter: USER5, opened: { commitSha: SHA_A, prUrl: pr13, scores: [] } }],
        pulls: { [pr13]: found(`Fixes #1\n\nwallet ${USER5}`) },
      });

      expect(rows()[1]).toHaveTextContent("copy of #1");
      expect(rows()[1]).not.toHaveTextContent("verified");
      expect(rows()[0]).not.toHaveTextContent("copy");
    });

    it("marks the connected wallet's submission", () => {
      setup({ read: { account: USER4 } });

      expect(rows()[0]).toHaveTextContent(`${shortAddress(USER4)} (you)`);
    });

    it("says when no fix is submitted yet", () => {
      setup({ submissions: [] });

      expect(screen.getByText("No submission yet.")).toBeInTheDocument();
    });

    it("says hunters can submit once every reviewer seat is taken", () => {
      setup({ bounty: { state: 0, reviewersJoined: 1 }, phase: "reviewers-join", submissions: [] });

      expect(screen.getByText("Hunters can submit once every reviewer seat is taken.")).toBeInTheDocument();
      expect(screen.queryByRole("textbox", { name: "commit hash" })).not.toBeInTheDocument();
    });
  });

  describe("step 1: lock the commit", () => {
    it.each([
      ["admin", "The admin wallet can't submit fixes."],
      ["reviewer", "Wallets in the reviewer pool can't submit fixes, even on bounties they don't review."],
    ] as const)("offers no lock to the %s, and says why", (privileged, reason) => {
      setup({ privileged });

      expect(screen.queryByRole("textbox", { name: "commit hash" })).not.toBeInTheDocument();
      expect(screen.getByText(reason)).toBeInTheDocument();
    });

    it("waits for the wallet's roles before offering the lock", () => {
      setup({ privileged: "loading" });

      expect(screen.queryByRole("textbox", { name: "commit hash" })).not.toBeInTheDocument();
    });

    it("locks the pasted commit, whatever its case, prefix or spaces", async () => {
      const { user } = setup();

      expect(screen.getByText("step 1 of 2")).toBeInTheDocument();
      expect(screen.getByText(/Lock 5 LINT as your stake/)).toBeInTheDocument();
      await user.type(hashField(), `  0x${"A1".repeat(20)}  `);
      await user.click(lockButton());

      expect(lock).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ id: 3n, hunterStake: 5n * LINT }),
        `0x${"a1".repeat(20)}`,
        expect.any(Function),
      );
    });

    it("warns, before anything is locked, that the commit is final, and keeps the stake's rule in a bubble", async () => {
      const { user } = setup();

      expect(screen.getByRole("note")).toHaveTextContent(
        "This commit is final: your pull request's latest commit must be this one. If it's already public, make a new commit first.",
      );
      expect(screen.getByText(/^Lock 5 LINT as your stake/)).toBeInTheDocument();
      expect(screen.queryByText(/unless reviewers score your fix 0/)).not.toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: "About the stake" }));

      expect(
        screen.getByText(
          "You get it back when the bounty closes, once your pull request is sent, unless reviewers score your fix 0.",
        ),
      ).toBeInTheDocument();
    });

    it("keeps how to lock a commit, and the wallet's two prompts, in bubbles", async () => {
      const { user } = setup();

      expect(screen.queryByText(/git rev-parse HEAD/)).not.toBeInTheDocument();
      expect(screen.queryByText(/approve the 5 LINT/)).not.toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: "How to lock your commit" }));
      expect(screen.getByText(/Commit your fix but don't push it yet\. Paste the commit's hash/)).toHaveTextContent(
        "Commit your fix but don't push it yet. Paste the commit's hash (git rev-parse HEAD). Only a fingerprint of it and your wallet goes on-chain: nobody can take your fix once it's locked.",
      );

      await user.click(screen.getByRole("button", { name: "About the wallet prompts" }));
      expect(
        screen.getByText("Your wallet asks you to approve the 5 LINT first (unless you already did), then to lock your commit."),
      ).toBeInTheDocument();
    });

    it("refuses a hash that isn't 40 hex characters", async () => {
      const { user } = setup();

      await user.type(hashField(), "abc123");

      expect(screen.getByText("Paste the full commit hash: 40 characters, 0-9 and a-f.")).toBeInTheDocument();
      expect(lockButton()).toBeDisabled();
    });

    it("asks for LINT first when the wallet holds less than the stake", async () => {
      const { user } = setup({ balance: 1n * LINT });

      await user.type(hashField(), "a1".repeat(20));

      expect(lockButton()).toBeDisabled();
      expect(screen.getByText("You have only 1 LINT.", { exact: false })).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Buy LINT in the shop" })).toHaveAttribute("href", "/shop");
    });

    it.each([
      ["no wallet is connected", { read: { account: undefined, isConnected: false } }],
      ["the wallet created the bounty", { read: { account: USER1 } }],
      ["the wallet reviews the bounty", { read: { account: USER2 } }],
      ["the wallet already sent its pull request", { read: { account: USER4 } }],
      ["the deadline has passed", { phase: "review" as const }],
      ["the review is over", { phase: "ended" as const }],
    ])("offers no step when %s", (_, p) => {
      setup(p);

      expect(screen.queryByRole("textbox", { name: "commit hash" })).not.toBeInTheDocument();
      expect(screen.queryByRole("textbox", { name: "pull request URL" })).not.toBeInTheDocument();
    });
  });

  describe("step 2: send the pull request", () => {
    const withMine = { submissions: [SUBMITTED, MINE_LOCKED] };

    it("still offers step 2 to a hunter added to the reviewer pool after locking, as the contract does", () => {
      setup({ ...withMine, privileged: "reviewer" });

      expect(screen.getByText("step 2 of 2")).toBeInTheDocument();
      expect(screen.queryByText(/can't submit fixes/)).not.toBeInTheDocument();
    });

    it("offers step 2 from the events alone, with nothing remembered", () => {
      setup(withMine);

      expect(screen.getByRole("note")).toHaveTextContent("Send it here before pushing anything else to it.");

      expect(screen.getByText("step 2 of 2")).toBeInTheDocument();
      expect(screen.getByText("Your commit is locked as submission #2.")).toBeInTheDocument();
      expect(screen.queryByRole("textbox", { name: "commit hash" })).not.toBeInTheDocument();
    });

    it("keeps the cost of sending in a bubble", async () => {
      const { user } = setup(withMine);

      expect(screen.queryByText(/One transaction, no stake/)).not.toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "About sending" }));

      expect(screen.getByText("One transaction, no stake: you locked it in step 1.")).toBeInTheDocument();
    });

    it("checks the pull request and the commit, then sends it", async () => {
      const { user } = setup({ ...withMine, locked: `0x${HEAD}` });

      expect(screen.getByText("Commit c3c3c3c locked as submission #2.")).toBeInTheDocument();
      await user.type(prField(), `${MY_PR}/files`);

      expect(screen.getByText("✓ references #1")).toBeInTheDocument();
      expect(screen.getByText("✓ your wallet is in its description")).toBeInTheDocument();
      expect(screen.getByText("✓ its latest commit is the one you locked")).toBeInTheDocument();
      expect(useCommitCheck).toHaveBeenLastCalledWith(expect.anything(), {
        bountyId: 3n,
        submissionId: 2n,
        commitSha: `0x${HEAD}`,
        prUrl: MY_PR,
      });
      await user.click(sendButton());

      expect(send).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ id: 3n }),
        2n,
        { prUrl: MY_PR, commitSha: `0x${HEAD}` },
        expect.any(Function),
      );
    });

    it("blocks a pull request whose latest commit isn't the locked one", async () => {
      const { user } = setup({ ...withMine, locked: SHA_D, commitCheck: { status: "mismatch" } });

      await user.type(prField(), MY_PR);

      expect(screen.getByText("✗ Its latest commit (c3c3c3c) isn't the one you locked (d4d4d4d).")).toBeInTheDocument();
      expect(sendButton()).toBeDisabled();
    });

    it("says the latest commit isn't the locked one without naming it when nothing is remembered", async () => {
      const { user } = setup({ ...withMine, commitCheck: { status: "mismatch" } });

      await user.type(prField(), MY_PR);

      expect(screen.getByText("✗ Its latest commit (c3c3c3c) isn't the commit you locked.")).toBeInTheDocument();
      expect(sendButton()).toBeDisabled();
    });

    it("blocks the send when the contract refuses it, with its reason", async () => {
      const { user } = setup({ ...withMine, commitCheck: { status: "refused", message: NOT_OPEN } });

      await user.type(prField(), MY_PR);

      expect(screen.getByText(`✗ ${NOT_OPEN}`)).toBeInTheDocument();
      expect(sendButton()).toBeDisabled();
    });

    it("offers to ask the contract again when the node couldn't be reached", async () => {
      const retry = vi.fn();
      const { user } = setup({ ...withMine, commitCheck: { status: "unreachable", retry } });
      await user.type(prField(), MY_PR);
      expect(screen.getByText(/Couldn't ask the contract about this commit/).closest("[role=note]")).not.toBeNull();
      expect(sendButton()).toBeDisabled();

      await user.click(screen.getByRole("button", { name: "try again" }));

      expect(retry).toHaveBeenCalledOnce();
    });

    it("waits for the contract's answer before offering the send", async () => {
      const { user } = setup({ ...withMine, commitCheck: { status: "checking" } });

      await user.type(prField(), MY_PR);

      expect(screen.getByText("checking the commit with the contract…")).toBeInTheDocument();
      expect(sendButton()).toBeDisabled();
    });

    it("when GitHub can't be reached, sends the remembered commit and says it will show as not checked", async () => {
      const { user } = setup({ ...withMine, locked: SHA_D, pulls: { [MY_PR]: { status: "unreachable" } } });

      await user.type(prField(), MY_PR);

      expect(screen.getByText(/Couldn't check the pull request on GitHub/).closest("[role=note]")).not.toBeNull();
      expect(screen.queryByRole("textbox", { name: "commit to judge" })).not.toBeInTheDocument();
      expect(useCommitCheck).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ commitSha: SHA_D }));
      await user.click(sendButton());

      expect(send).toHaveBeenCalledWith(expect.anything(), 2n, { prUrl: MY_PR, commitSha: SHA_D }, expect.any(Function));
    });

    it("when GitHub can't be reached and nothing is remembered, asks for the commit", async () => {
      const { user } = setup({ ...withMine, pulls: { [MY_PR]: { status: "unreachable" } } });
      await user.type(prField(), MY_PR);
      expect(sendButton()).toBeDisabled();

      await user.type(screen.getByRole("textbox", { name: "commit to judge" }), "D4".repeat(20));
      await user.click(sendButton());

      expect(send).toHaveBeenCalledWith(expect.anything(), 2n, { prUrl: MY_PR, commitSha: SHA_D }, expect.any(Function));
    });

    it("asks GitHub again on request, e.g. after a new commit", async () => {
      const { user } = setup(withMine);
      await user.type(prField(), MY_PR);

      await user.click(screen.getByRole("button", { name: "check again" }));

      expect(recheck).toHaveBeenCalledOnce();
    });

    it("blocks a pull request whose description lacks the wallet, and says what to add", async () => {
      const { user } = setup({ ...withMine, pulls: { [MY_PR]: found("Fixes #1") } });

      await user.type(prField(), MY_PR);

      expect(screen.getByText(`✗ Its description must hold your wallet address, ${USER3}.`)).toBeInTheDocument();
      expect(sendButton()).toBeDisabled();
    });

    it("blocks a pull request that doesn't reference the issue", async () => {
      const { user } = setup({ ...withMine, pulls: { [MY_PR]: found(`wallet ${USER3}`) } });

      await user.type(prField(), MY_PR);

      expect(screen.getByText("✗ Its title or description must reference #1.")).toBeInTheDocument();
      expect(sendButton()).toBeDisabled();
    });

    it("blocks a pull request on another repository, without asking GitHub", async () => {
      const { user } = setup(withMine);

      await user.type(prField(), "https://github.com/someone/decentralized-bounty-testing/pull/13");

      expect(screen.getByText("✗ This pull request is on someone/decentralized-bounty-testing, not on PO-software/decentralized-bounty-testing.")).toBeInTheDocument();
      expect(sendButton()).toBeDisabled();
      expect(usePull).not.toHaveBeenCalledWith("https://github.com/someone/decentralized-bounty-testing/pull/13");
    });

    it("explains the address shape when it isn't a pull request URL", async () => {
      const { user } = setup(withMine);

      await user.type(prField(), "https://github.com/PO-software/decentralized-bounty-testing/issues/1");

      expect(screen.getByText(/Enter a GitHub pull request address/)).toBeInTheDocument();
      expect(sendButton()).toBeDisabled();
    });

    it("says a locked commit wasn't sent before the deadline, with no form", () => {
      setup({ ...withMine, phase: "review" });

      expect(
        screen.getByText("Your commit is locked as submission #2, but its pull request wasn't sent before the deadline."),
      ).toBeInTheDocument();
      expect(screen.queryByRole("textbox", { name: "pull request URL" })).not.toBeInTheDocument();
    });
  });

  describe("scoring", () => {
    const SCORE_HASH: Hash = `0x${"56".repeat(32)}`;
    const scored = (...scores: [Address, number][]): SubmissionView => ({
      ...SUBMITTED,
      opened: { ...SUBMITTED.opened!, scores: scores.map(([reviewer, score]) => ({ reviewer, score })) },
    });
    const asReviewer = { read: { account: USER2 }, seated: [USER2, USER6] };
    const SECOND: SubmissionView = { id: 2n, hunter: USER5, opened: { commitSha: SHA_B, prUrl: MY_PR, scores: [] } };
    /** Picks a score on a row and sends it: the score's transaction starts. */
    const scoreRow = async (user: ReturnType<typeof userEvent.setup>, id: number, label: string, score: number) => {
      await user.selectOptions(scoreSelect(id), label);
      await user.click(scoreButton(id, `Score: ${score}`));
    };
    /** The n-th send's confirmation, as useTx calls it once the receipt holds the score. */
    const confirm = (n: number) => act(() => (sendScore.mock.calls[n]![3] as () => void)());
    const picker = (id: number) => screen.queryByRole("group", { name: `Your score for #${id}` });
    const scoreSelect = (id: number) => within(picker(id)!).getByRole("combobox", { name: `Your score for #${id}` });
    /** A row's send button, named after the score picked: "Score", then "Score: 3". */
    const scoreButton = (id: number, name: string) => within(picker(id)!).getByRole("button", { name });

    it("shows each sent pull request's scores, live: a box per seat, its tier, and the leader with its reward", () => {
      setup({
        submissions: [scored([USER2, 4], [USER6, 3]), { ...SECOND, opened: { ...SECOND.opened!, scores: [{ reviewer: USER2, score: 1 }] } }],
        bounty: { winningSubmissionId: 1n, bestScore: 3 },
      });

      expect(within(rows()[0]!).getByRole("list", { name: "scores: 2 of 3 seats" })).toBeInTheDocument();
      expect(boxes(rows()[0]!)).toEqual(["4", "3", ""]);
      expect(stat(rows()[0]!, "Reviewer scores")).toContain("2 of 3 scored");
      expect(stat(rows()[0]!, "Tier")).toBe("3");
      expect(rows()[0]).toHaveTextContent("leading · 300 LINT");
      expect(boxes(rows()[1]!)).toEqual(["1", "", ""]);
      expect(stat(rows()[1]!, "Tier")).toBe("none yet");
      expect(rows()[1]).not.toHaveTextContent("leading");
    });

    it("puts the lead under the submission's status, above its scores", () => {
      setup({ submissions: [scored([USER2, 4], [USER6, 3])], bounty: { winningSubmissionId: 1n, bestScore: 3 } });

      const row = rows()[0]!;
      const status = within(row).getByText("verified");
      const lead = within(row).getByText("leading · 300 LINT");
      const scores = within(row).getByText("Reviewer scores", { selector: "dt" });
      expect(status.compareDocumentPosition(lead) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(lead.compareDocumentPosition(scores) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it("explains tiers in a bubble", async () => {
      const { user } = setup({ submissions: [scored([USER2, 4])] });

      await user.click(within(rows()[0]!).getByRole("button", { name: "How tiers work" }));

      expect(rows()[0]).toHaveTextContent("more than half of the reviewer seats");
    });

    it("says winner once the bounty is closed", () => {
      setup({
        submissions: [scored([USER2, 4], [USER6, 3])],
        bounty: { state: 3, winningSubmissionId: 1n, bestScore: 3 },
        phase: "closed",
      });

      expect(rows()[0]).toHaveTextContent("winner · 300 LINT");
      expect(rows()[0]).not.toHaveTextContent("leading");
    });

    it("says no tier yet, nobody scored yet, and the burned stake", () => {
      setup({ submissions: [scored([USER2, 4]), { ...scored(), id: 2n }, { ...scored([USER2, 0], [USER6, 0]), id: 3n }] });

      expect(stat(rows()[0]!, "Tier")).toBe("none yet");
      expect(boxes(rows()[1]!)).toEqual(["", "", ""]);
      expect(stat(rows()[1]!, "Reviewer scores")).toContain("0 of 3 scored");
      expect(boxes(rows()[2]!)).toEqual(["0", "0", ""]);
      expect(stat(rows()[2]!, "Tier")).toBe("stake burned");
    });

    it("shows no scores for a locked submission", () => {
      setup({ submissions: [MINE_LOCKED] });

      expect(within(rows()[0]!).queryByRole("list", { name: /^scores/ })).not.toBeInTheDocument();
      expect(rows()[0]).not.toHaveTextContent("scored");
    });

    it.each(["open", "review"] as const)("offers the picker to a seated reviewer while the bounty is %s", (phase) => {
      setup({ ...asReviewer, phase });

      expect(picker(1)).toBeInTheDocument();
    });

    it.each([
      ["after the review end", { ...asReviewer, phase: "ended" as const }],
      ["once closed", { ...asReviewer, bounty: { state: 3 }, phase: "closed" as const }],
      ["to the owner", { read: { account: USER1 }, phase: "review" as const }],
      ["to a hunter", { read: { account: USER4 }, phase: "review" as const }],
    ])("offers no picker %s", (_, p) => {
      setup(p);

      expect(stat(rows()[0]!, "Reviewer scores")).toContain("0 of 3 scored");
      expect(picker(1)).not.toBeInTheDocument();
    });

    it("shows what the reviewer gave instead of the picker", () => {
      setup({ ...asReviewer, submissions: [scored([USER2, 4])] });

      expect(picker(1)).not.toBeInTheDocument();
      expect(boxes(rows()[0]!)).toEqual(["4", "", ""]);
      expect(stat(rows()[0]!, "Reviewer scores")).toContain("1 of 3 scored · you gave 4");
    });

    it("offers the five scores in a select, labelled with the ladder, none picked", () => {
      setup(asReviewer);

      const names = ["0 · stake burned if most agree", "1 · 100 LINT", "2 · 200 LINT", "3 · 300 LINT", "4 · 400 LINT · max"];
      const options = within(scoreSelect(1)).getAllByRole("option");
      expect(options.map((option) => option.textContent)).toEqual(["pick a score", ...names]);
      expect(within(scoreSelect(1)).getByRole("option", { name: "pick a score" })).toBeDisabled();
      expect(scoreSelect(1)).toHaveValue("");
    });

    it("needs a pick, then a click that names the score", async () => {
      const { user } = setup(asReviewer);

      expect(scoreButton(1, "Score")).toBeDisabled();
      await user.selectOptions(scoreSelect(1), "3 · 300 LINT");
      const send = scoreButton(1, "Score: 3");
      expect(send).toBeEnabled();
      await user.click(send);

      expect(sendScore).toHaveBeenCalledExactlyOnceWith(3n, 1n, 3, expect.any(Function));
    });

    it("re-reads the bounty once a score is confirmed, so its leader shows", async () => {
      const { user } = setup(asReviewer);

      await user.selectOptions(scoreSelect(1), "4 · 400 LINT · max");
      await user.click(scoreButton(1, "Score: 4"));
      confirm(0);

      expect(onScored).toHaveBeenCalledOnce();
    });

    it("keeps the reviewer guidelines in a bubble on every picker: the locked commit, what scores 0, and that a score is final", async () => {
      const { user } = setup(asReviewer);

      expect(picker(1)).not.toHaveTextContent("Judge commit");
      await user.click(within(picker(1)!).getByRole("button", { name: "How to score #1" }));

      expect(picker(1)).toHaveTextContent(
        "Judge commit a1a1a1a, the one locked. Score 0 a copy of an earlier submission, or a pull request whose description lacks the hunter's wallet. A score is final: it can't be changed.",
      );
    });

    it("reminds that copies get 0", () => {
      setup({
        ...asReviewer,
        submissions: [SUBMITTED, { id: 2n, hunter: USER5, opened: { commitSha: SHA_A, prUrl: MY_PR, scores: [] } }],
      });

      expect(within(picker(2)!).getByRole("note")).toHaveTextContent("Copy of #1: reviewers score copies 0.");
      expect(picker(1)).not.toHaveTextContent("Copy of");
    });

    it("hides the picker of every score confirmed in this visit, before the scan has them, and only those", async () => {
      const { user } = setup({ ...asReviewer, submissions: [SUBMITTED, SECOND] });

      await scoreRow(user, 1, "3 · 300 LINT", 3);
      confirm(0);
      expect(picker(1)).not.toBeInTheDocument();
      expect(picker(2)).toBeInTheDocument();

      await scoreRow(user, 2, "1 · 100 LINT", 1);
      confirm(1);
      expect(picker(1)).not.toBeInTheDocument();
      expect(picker(2)).not.toBeInTheDocument();
    });

    it("offers the picker again to another seated reviewer on the same page", async () => {
      const { user, rerender } = setup(asReviewer);

      await scoreRow(user, 1, "3 · 300 LINT", 3);
      confirm(0);
      rerender({ account: USER6 });

      expect(picker(1)).toBeInTheDocument();
    });

    it("shows the score's progress under the row being scored, and its proof once done", async () => {
      const { user, rerender } = setup({ ...asReviewer, submissions: [SUBMITTED, SECOND] });

      await scoreRow(user, 2, "1 · 100 LINT", 1);
      scoreState({ status: "mining", hash: SCORE_HASH });
      rerender();
      expect(within(rows()[1]!).getByRole("status")).toHaveTextContent("transaction sent, waiting for the block");
      expect(within(rows()[0]!).getByRole("status")).toHaveTextContent("");

      scoreState({ status: "success", hash: SCORE_HASH, result: { submissionId: 2n, score: 1 } });
      confirm(0);
      rerender();
      expect(picker(2)).not.toBeInTheDocument();
      expect(within(rows()[1]!).getByRole("status")).toHaveTextContent("Scored #2: 1.");
    });

    it("offers to switch network instead of sending", () => {
      setup({ ...asReviewer, read: { account: USER2, isWrongNetwork: true } });

      expect(within(picker(1)!).getByRole("button", { name: "switch to Hardhat" })).toBeInTheDocument();
      expect(within(picker(1)!).queryByRole("button", { name: /^Score/ })).not.toBeInTheDocument();
    });

    it("keeps each row's pick to itself", async () => {
      const { user } = setup({ ...asReviewer, submissions: [SUBMITTED, SECOND] });

      await user.selectOptions(scoreSelect(1), "2 · 200 LINT");

      expect(scoreSelect(1)).toHaveValue("2");
      expect(scoreSelect(2)).toHaveValue("");
    });

    it("shows the score lines but no picker while the seated reviewers load", () => {
      setup({ ...asReviewer, seatedLoading: true, submissions: [scored([USER6, 2])] });

      expect(boxes(rows()[0]!)).toEqual(["2", "", ""]);
      expect(stat(rows()[0]!, "Tier")).toBe("none yet");
      expect(picker(1)).not.toBeInTheDocument();
    });

    it("disables sending while a score is on its way", async () => {
      const { user } = setup({ ...asReviewer, score: { status: "mining", hash: SCORE_HASH } });

      await user.selectOptions(scoreSelect(1), "1 · 100 LINT");

      expect(scoreButton(1, "Score: 1")).toBeDisabled();
    });
  });
});
