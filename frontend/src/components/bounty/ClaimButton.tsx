import { useClaim } from "../../hooks/useClaim";
import type { ReadChain } from "../../hooks/useReadChain";
import type { Share } from "../../lib/claims";
import { formatToken } from "../../lib/format";
import { TxStatus } from "../ui/TxStatus";
import styles from "./ClaimButton.module.css";

/**
 * The button that claims one share, with its transaction's progress under it. Each button has
 * its own transaction, so two shares on one page never share a state.
 */
export function ClaimButton({
  read,
  bountyId,
  share,
  label,
  onClaimed,
}: {
  read: ReadChain;
  bountyId: bigint;
  share: Share;
  label: string;
  /** After a confirmed claim (the shares and the balance are read again already). */
  onClaimed?: () => void;
}) {
  const { state, claim } = useClaim(read);
  // Once confirmed, a second claim would be refused: the button stays off until the share is read again.
  const busy = state.status === "wallet" || state.status === "mining" || state.status === "success";

  return (
    <div>
      {read.isWrongNetwork ? (
        <button type="button" className={styles.button} onClick={read.switchToDefault}>
          switch to {read.defaultChainName}
        </button>
      ) : (
        <button type="button" className={styles.button} disabled={busy} onClick={() => void claim(bountyId, share, onClaimed)}>
          {label}
        </button>
      )}
      <TxStatus state={state} chainId={read.chainId} success={({ amount }) => `You claimed ${formatToken(amount)} LINT.`} />
    </div>
  );
}
