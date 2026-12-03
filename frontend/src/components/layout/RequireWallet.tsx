import { useConnectModal } from "@rainbow-me/rainbowkit";
import { Outlet } from "react-router";
import { useAccount } from "wagmi";

import styles from "./RequireWallet.module.css";

/** Wallet-only pages (shop, profile): a connect prompt until a wallet is connected. */
export function RequireWallet() {
  const { isConnected } = useAccount();
  const { openConnectModal } = useConnectModal();

  if (isConnected) return <Outlet />;

  return (
    <section className={styles.card}>
      <p>Connect your wallet to use this page.</p>
      <button type="button" className={styles.button} onClick={openConnectModal}>
        connect wallet
      </button>
    </section>
  );
}
