import { type ReactNode, useId } from "react";

import styles from "./Section.module.css";

/**
 * One section of a page in its own box, titled. Stacked with a gap, the boxes show a page's
 * sections at first sight. Named after its title, it is a landmark for screen readers.
 */
export function Section({ title, info, children }: { title: string; info?: ReactNode; children: ReactNode }) {
  const id = useId();
  return (
    <section className={styles.card} aria-labelledby={id}>
      <div className={styles.heading}>
        <h2 id={id} className={styles.title}>
          {title}
        </h2>
        {info}
      </div>
      {children}
    </section>
  );
}
