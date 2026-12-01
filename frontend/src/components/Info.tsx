import { type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from "react";

import styles from "./Info.module.css";

/** The page's side gutter on a phone: the bubble never comes closer to the screen's edge. */
const GUTTER = 16;

/**
 * An ⓘ button that shows an explanation in a small bubble. A click or a tap opens it (hover
 * doesn't exist on a phone); a second click, Escape or a click elsewhere closes it.
 * Explanations only: warnings, amounts and errors stay on screen.
 */
export function Info({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const root = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const bubble = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    const onPointer = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [open]);

  // Opened near the right edge, the bubble moves left to stay on screen.
  useLayoutEffect(() => {
    const el = bubble.current;
    if (!open || !el) return;
    const width = document.documentElement.clientWidth || window.innerWidth;
    const { left, right } = el.getBoundingClientRect();
    const shift = Math.min(right - (width - GUTTER), left - GUTTER);
    if (shift > 0) el.style.translate = `${-shift}px 0`;
  }, [open]);

  return (
    <span ref={root} className={styles.info}>
      <button
        ref={button}
        type="button"
        className={styles.button}
        aria-label={label}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen((was) => !was)}
      />
      {open && (
        <span ref={bubble} id={id} className={styles.bubble}>
          {children}
        </span>
      )}
    </span>
  );
}
