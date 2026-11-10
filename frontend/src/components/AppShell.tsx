import { ConnectButton } from "@rainbow-me/rainbowkit";
import { Link, NavLink, Outlet } from "react-router";
import { useAccount } from "wagmi";

import { useAdmin } from "../hooks/useAdmin";
import { useReadChain } from "../hooks/useReadChain";
import styles from "./AppShell.module.css";

export function AppShell() {
  const { isConnected } = useAccount();
  const { isAdmin } = useAdmin(useReadChain());

  return (
    <>
      <header className={styles.bar}>
        <Link to="/" className={styles.brand}>
          ~/code-bounty
        </Link>
        <nav className={styles.nav} aria-label="main">
          <NavLink to="/" end>
            bounties
          </NavLink>
          {isConnected && (
            <>
              <NavLink to="/shop">shop</NavLink>
              <NavLink to="/profile">profile</NavLink>
              {isAdmin && <NavLink to="/admin">admin</NavLink>}
            </>
          )}
        </nav>
        <div className={styles.wallet}>
          <ConnectButton label="connect wallet" showBalance={false} chainStatus="icon" accountStatus="address" />
        </div>
      </header>
      <main className={styles.main}>
        <Outlet />
      </main>
    </>
  );
}
