import type { ReactNode } from "react";

import styles from "./Warning.module.css";

/**
 * What costs money or a step when missed, always on screen (explanations go behind an Info):
 * a yellow box with a ⚠, a note for screen readers.
 */
export function Warning({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <p id={id} role="note" className={styles.warning}>
      <span className={styles.sign} aria-hidden="true">
        ⚠
      </span>
      <span>{children}</span>
    </p>
  );
}
