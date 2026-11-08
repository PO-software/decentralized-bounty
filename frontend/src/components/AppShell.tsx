import { ConnectButton } from "@rainbow-me/rainbowkit";
import { Link, NavLink, Outlet } from "react-router";

import styles from "./AppShell.module.css";

export function AppShell() {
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
          <NavLink to="/shop">shop</NavLink>
          <NavLink to="/profile">profile</NavLink>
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
