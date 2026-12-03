import { useState } from "react";
import { getAddress, isAddress, isAddressEqual } from "viem";
import { useBalance } from "wagmi";

import { Info } from "../components/ui/Info";
import { TxStatus } from "../components/ui/TxStatus";
import { useAdmin } from "../hooks/useAdmin";
import { type RuleKey, useAdminActions } from "../hooks/useAdminActions";
import { type BountyRules, useBountyRules } from "../hooks/useBountyRules";
import { useReadChain } from "../hooks/useReadChain";
import { useReviewers } from "../hooks/useReviewers";
import { useSalesPaused } from "../hooks/useSalesPaused";
import type { TxState } from "../hooks/useTx";
import { formatDays, parseRuleInput, type RuleKind } from "../lib/bountyRules";
import { formatToken, shortAddress } from "../lib/format";
import styles from "./AdminPage.module.css";

const busy = (state: TxState<unknown>) => state.status === "wallet" || state.status === "mining";

/** The bounty manager's adjustable rules, in the order of the card. */
const RULES: readonly { key: RuleKey; label: string; about: string; kind: RuleKind }[] = [
  { key: "maxReviewers", label: "max seats", about: "most reviewers a bounty can ask for", kind: "seats" },
  // A warning, so on its row: unlike the other rules, the cap reaches the bounties already open.
  {
    key: "maxSubmissions",
    label: "max submissions",
    about: "most submissions a bounty takes · open bounties too",
    kind: "submissions",
  },
  { key: "registrationDelay", label: "reviewers registration", about: "how long reviewers can join a new bounty", kind: "days" },
  { key: "openDelay", label: "minimum open time", about: "shortest time a bounty then stays open to submissions", kind: "days" },
  { key: "reviewDelay", label: "minimum review time", about: "shortest time reviewers then have to score", kind: "days" },
  { key: "minFee", label: "min fee per reviewer", about: "lowest fee an owner can offer each reviewer", kind: "lint" },
  { key: "hunterStake", label: "hunter stake", about: "what a hunter locks to submit", kind: "lint" },
];

const UNITS: Record<RuleKind, string> = { seats: "", submissions: "", days: "days", lint: "LINT" };

/** A rule's value for display, in its field's unit. */
function showRule(kind: RuleKind, value: bigint | number): string {
  if (kind === "days") return formatDays(BigInt(value));
  if (kind === "lint") return `${formatToken(BigInt(value))} LINT`;
  return BigInt(value).toLocaleString("en-US");
}

const ruleOf = (key: RuleKey) => RULES.find((rule) => rule.key === key)!;

/**
 * /admin: the reviewer whitelist and the bounty rules (bounty manager owner), and the
 * shop's ETH and sales (shop owner).
 * Reached through RequireWallet; the contracts enforce the rights, the page only hides
 * what the wallet can't do.
 */
export function AdminPage() {
  const read = useReadChain();
  const rights = useAdmin(read);
  const reviewers = useReviewers(read);
  const shopEth = useBalance({
    address: read.deployment?.shop,
    chainId: read.chainId,
    query: { enabled: read.deployment !== undefined },
  });
  const rules = useBountyRules(read);
  const paused = useSalesPaused(read);
  const [input, setInput] = useState("");
  const [ruleInputs, setRuleInputs] = useState<Partial<Record<RuleKey, string>>>({});
  const actions = useAdminActions(read, {
    onReviewersChanged: () => {
      setInput("");
      reviewers.refetch();
    },
    onWithdrawn: () => void shopEth.refetch(),
    onRuleChanged: (key) => {
      setRuleInputs((inputs) => ({ ...inputs, [key]: "" }));
      rules.refetch();
    },
  });

  if (read.deployment === undefined) {
    return (
      <section className={styles.card}>
        <p className={styles.muted}>The contracts aren't deployed on {read.chainName} yet.</p>
      </section>
    );
  }
  if (rights.isLoading) return <p className={styles.muted}>checking admin rights…</p>;
  if (!rights.isAdmin) {
    return (
      <section className={styles.card}>
        <h1 className={styles.title}>Admin</h1>
        <p className={styles.muted}>This page is for the admin wallet only.</p>
      </section>
    );
  }

  const canWrite = !read.isWrongNetwork;

  // Reviewers: the field accepts any case, the contract gets the checksum form.
  const list = reviewers.reviewers ?? [];
  const trimmed = input.trim();
  const candidate = isAddress(trimmed, { strict: false }) ? getAddress(trimmed) : undefined;
  const already = candidate !== undefined && list.some((reviewer) => isAddressEqual(reviewer, candidate));
  // The reviewers card is the bounty manager owner's: the connected wallet is the admin the contract refuses.
  const isAdminWallet = candidate !== undefined && read.account !== undefined && isAddressEqual(candidate, read.account);
  const reviewerBusy = busy(actions.reviewerTx);
  const canAdd = candidate !== undefined && !already && !isAdminWallet && !reviewerBusy && canWrite;
  let hint = "";
  if (trimmed !== "" && candidate === undefined) hint = "Enter a wallet address: 0x followed by 40 hex characters.";
  else if (isAdminWallet) hint = "The admin wallet can't be a reviewer.";
  else if (already) hint = "Already a reviewer.";

  const eth = shopEth.data?.value;
  const canWithdraw = eth !== undefined && eth > 0n && !busy(actions.withdrawTx) && canWrite;
  const canPause = paused !== undefined && !busy(actions.pauseTx) && canWrite;

  const current: Partial<Record<RuleKey, bigint | number>> = rules satisfies BountyRules;
  const minSeats = rules.minReviewers;
  const ruleBusy = busy(actions.ruleTx);

  return (
    <div className={styles.stack}>
      <h1 className={styles.title}>Admin</h1>

      {read.isWrongNetwork && (
        <div className={`${styles.notice} ${styles.warn}`}>
          <p role="alert">
            Your wallet is on a network this app doesn't use. The contracts run on {read.defaultChainName}.
          </p>
          <button type="button" className={styles.button} onClick={read.switchToDefault}>
            switch to {read.defaultChainName}
          </button>
        </div>
      )}

      {rights.ownsBountyManager && (
        <section className={styles.card} aria-labelledby="reviewers-title">
          <div className={styles.heading}>
            <h2 id="reviewers-title" className={styles.subtitle}>
              Reviewers
            </h2>
            <Info label="About reviewers">Wallets allowed to take a reviewer seat on a bounty.</Info>
          </div>

          {reviewers.isError ? (
            <p role="alert" className={`${styles.notice} ${styles.error}`}>
              Couldn't load the reviewers. Try again later.
            </p>
          ) : reviewers.isLoading || reviewers.reviewers === undefined ? (
            <p className={styles.muted}>loading reviewers…</p>
          ) : list.length === 0 ? (
            <p className={styles.muted}>no reviewers yet</p>
          ) : (
            <ul className={styles.list}>
              {list.map((reviewer) => (
                <li key={reviewer} className={styles.row}>
                  <span className={styles.address}>{reviewer}</span>
                  <button
                    type="button"
                    className={styles.danger}
                    disabled={reviewerBusy || !canWrite}
                    onClick={() => void actions.removeReviewer(reviewer)}
                  >
                    remove
                  </button>
                </li>
              ))}
            </ul>
          )}

          <form
            className={styles.form}
            onSubmit={(event) => {
              event.preventDefault();
              if (canAdd && candidate) void actions.addReviewer(candidate);
            }}
          >
            <label className={styles.field}>
              <span className={styles.visuallyHidden}>reviewer address</span>
              <input
                value={input}
                onChange={(event) => {
                  setInput(event.target.value);
                  if (actions.reviewerTx.status === "success" || actions.reviewerTx.status === "error") {
                    actions.resetReviewerTx();
                  }
                }}
                disabled={reviewerBusy}
                autoComplete="off"
                spellCheck={false}
                placeholder="0x…"
                aria-describedby="reviewer-hint"
              />
            </label>
            <button type="submit" className={styles.button} disabled={!canAdd}>
              add reviewer
            </button>
          </form>
          <p id="reviewer-hint" className={`${styles.hint} ${hint ? styles.invalid : ""}`}>
            {hint}
          </p>
          <TxStatus
            state={actions.reviewerTx}
            chainId={read.chainId}
            success={({ reviewer, added }) =>
              `${shortAddress(reviewer)} ${added ? "is now a reviewer." : "is no longer a reviewer."}`
            }
          />
        </section>
      )}

      {rights.ownsShop && (
        <section className={styles.card} aria-labelledby="shop-title">
          <h2 id="shop-title" className={styles.subtitle}>
            Shop
          </h2>
          <p className={styles.label}>ETH held by the shop</p>
          <p className={styles.balance}>{eth === undefined ? "—" : `${formatToken(eth)} ETH`}</p>
          <button
            type="button"
            className={styles.button}
            disabled={!canWithdraw}
            onClick={() => {
              if (canWithdraw) void actions.withdraw(eth);
            }}
          >
            withdraw to the admin wallet
          </button>
          {eth === 0n && <p className={styles.hint}>Nothing to withdraw yet.</p>}
          <TxStatus
            state={actions.withdrawTx}
            chainId={read.chainId}
            success={({ amount }) => `Withdrew ${formatToken(amount)} ETH to the admin wallet.`}
          />

          <div className={styles.sales}>
            <div className={styles.heading}>
              <p className={styles.label}>sales</p>
              <Info label="About pausing sales">
                Pausing stops LINT purchases only: the LINT already bought keeps working in bounties, and the ETH can
                still be withdrawn.
              </Info>
            </div>
            {/* The state on the left, the button that changes it on the right. */}
            <div className={styles.salesRow}>
              <p className={styles.balance}>{paused === undefined ? "—" : paused ? "paused" : "open"}</p>
              {paused !== undefined && (
                <button
                  type="button"
                  className={paused ? styles.button : styles.danger}
                  disabled={!canPause}
                  onClick={() => {
                    if (canPause) void actions.setSalesPaused(!paused);
                  }}
                >
                  {paused ? "resume sales" : "pause sales"}
                </button>
              )}
            </div>
            <TxStatus
              state={actions.pauseTx}
              chainId={read.chainId}
              success={({ paused: now }) => (now ? "Sales are paused." : "Sales are open again.")}
            />
          </div>
        </section>
      )}

      {rights.ownsBountyManager && (
        <section className={`${styles.card} ${styles.wide}`} aria-labelledby="rules-title">
          <div className={styles.heading}>
            <h2 id="rules-title" className={styles.subtitle}>
              Bounty rules
            </h2>
            <Info label="About the bounty rules">
              Only bounties created after a change follow it: each bounty keeps the fee, hunter stake and dates it was
              created with. The submission cap is the exception: it applies at once to every bounty, open ones included.
              Seats start at {minSeats ?? "—"}, fixed in the contract.
            </Info>
          </div>

          {minSeats === undefined ? (
            <p className={styles.muted}>loading the rules…</p>
          ) : (
            <div className={styles.rules}>
              {RULES.map(({ key, label, about, kind }) => {
                const typed = ruleInputs[key] ?? "";
                const parsed = parseRuleInput(kind, typed, minSeats);
                const value = current[key];
                const canSave = parsed.ok && !ruleBusy && canWrite;
                const error = parsed.ok ? undefined : parsed.error;
                return (
                  <form
                    key={key}
                    aria-label={label}
                    className={styles.rule}
                    onSubmit={(event) => {
                      event.preventDefault();
                      if (canSave) void actions.setRule(key, parsed.value);
                    }}
                  >
                    <span className={styles.ruleName}>
                      {label}
                      <span className={styles.ruleAbout}>{about}</span>
                    </span>
                    <span className={styles.ruleNow}>{value === undefined ? "—" : showRule(kind, value)}</span>
                    <label className={`${styles.field} ${styles.ruleField}`}>
                      <input
                        aria-label={`new ${label}`}
                        value={typed}
                        onChange={(event) => {
                          setRuleInputs((inputs) => ({ ...inputs, [key]: event.target.value }));
                          if (actions.ruleTx.status === "success" || actions.ruleTx.status === "error") {
                            actions.resetRuleTx();
                          }
                        }}
                        disabled={ruleBusy}
                        autoComplete="off"
                        inputMode={kind === "seats" || kind === "submissions" ? "numeric" : "decimal"}
                        placeholder="new value"
                        aria-invalid={error !== undefined}
                        aria-describedby={`rule-${key}-hint`}
                      />
                      {UNITS[kind] && <span className={styles.unit}>{UNITS[kind]}</span>}
                    </label>
                    <button type="submit" className={styles.button} disabled={!canSave}>
                      save
                    </button>
                    <p id={`rule-${key}-hint`} className={`${styles.ruleHint} ${styles.invalid}`}>
                      {error}
                    </p>
                  </form>
                );
              })}
            </div>
          )}
          <TxStatus
            state={actions.ruleTx}
            chainId={read.chainId}
            success={({ rule, value }) => {
              const { label, kind } = ruleOf(rule);
              return `${label[0].toUpperCase()}${label.slice(1)} is now ${showRule(kind, value)}.`;
            }}
          />
        </section>
      )}
    </div>
  );
}
