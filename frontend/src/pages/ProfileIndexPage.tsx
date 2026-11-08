import { useConnectModal } from "@rainbow-me/rainbowkit";
import { Navigate } from "react-router";

import { useReadChain } from "../hooks/useReadChain";
import styles from "./ProfilePage.module.css";

/** /profile: the connected wallet's profile, or a prompt to connect. */
export function ProfileIndexPage() {
  const read = useReadChain();
  const { openConnectModal } = useConnectModal();

  if (read.isConnected && read.account) return <Navigate to={`/profile/${read.account}`} replace />;

  return (
    <section className={styles.card}>
      <p>Connect your wallet to see your profile.</p>
      <button type="button" className={styles.button} onClick={openConnectModal}>
        connect wallet
      </button>
    </section>
  );
}
