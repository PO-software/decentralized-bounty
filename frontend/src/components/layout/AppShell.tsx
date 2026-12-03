import { ConnectButton } from "@rainbow-me/rainbowkit";
import { Link, NavLink, Outlet } from "react-router";
import { useAccount } from "wagmi";

import { useAdmin } from "../../hooks/useAdmin";
import { useReadChain } from "../../hooks/useReadChain";
import { useTokenBalance } from "../../hooks/useTokenBalance";
import { formatToken } from "../../lib/format";
import styles from "./AppShell.module.css";

export function AppShell() {
  const { isConnected } = useAccount();
  const read = useReadChain();
  const { isAdmin } = useAdmin(read);
  // The same query as the profile's balance: both always show the same number.
  const balance = useTokenBalance(read, read.account);
  const showBalance =
    read.account !== undefined && !read.isWrongNetwork && read.deployment !== undefined && balance !== undefined;

  return (
    <>
      <header className={styles.bar}>
        <div className={styles.barInner}>
          <Link to="/" className={styles.brand}>
            ~/code-bounty
          </Link>
          <nav className={styles.nav} aria-label="main">
            <NavLink to="/" end>
              Bounties
            </NavLink>
            {isConnected && (
              <>
                <NavLink to="/shop">Shop</NavLink>
                <NavLink to="/profile">Profile</NavLink>
                {isAdmin && <NavLink to="/admin">Admin</NavLink>}
              </>
            )}
          </nav>
          <div className={styles.wallet}>
            {showBalance && (
              <Link to="/profile" className={styles.balance} title="Your LINT balance: open your profile">
                {formatToken(balance)} LINT
              </Link>
            )}
            <ConnectButton label="connect wallet" showBalance={false} chainStatus="icon" accountStatus="address" />
          </div>
        </div>
      </header>
      <main className={styles.main}>
        <Outlet />
      </main>
    </>
  );
}
