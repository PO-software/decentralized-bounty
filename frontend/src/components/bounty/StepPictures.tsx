import styles from "./StepPictures.module.css";

/*
 * The home page's "How it works" pictures, one per step. Drawn in currentColor, the step's
 * color (styles/phases.css); LINT is gold, as everywhere in the app. Decorative: the step's
 * title and sentence say the same, so screen readers skip them.
 */

const svg = { viewBox: "0 0 240 140", className: styles.picture, "aria-hidden": true, focusable: false } as const;

/** A stack of LINT coins on a rung of the home page's reward ladder: more coins, bigger reward. */
export function CoinStack({ coins }: { coins: number }) {
  const height = 14 + coins * 7;
  return (
    <svg viewBox={`0 0 40 ${height}`} className={styles.coins} aria-hidden="true" focusable="false">
      <g className={styles.gold}>
        {Array.from({ length: coins }, (_, k) => (
          <ellipse key={k} cx="20" cy={height - 8 - k * 7} rx="15" ry="5.5" className={styles.solid} />
        ))}
      </g>
    </svg>
  );
}

/** An owner links a GitHub issue and locks LINT. */
export function LockRewardPicture() {
  return (
    <svg {...svg}>
      <rect x="20" y="22" width="124" height="96" rx="8" className={styles.card} />
      <circle cx="42" cy="44" r="8" className={styles.issue} />
      <circle cx="42" cy="44" r="2.5" className={styles.issueDot} />
      <line x1="58" y1="44" x2="124" y2="44" className={styles.thick} />
      <line x1="36" y1="70" x2="128" y2="70" className={styles.thin} />
      <line x1="36" y1="86" x2="114" y2="86" className={styles.thin} />
      <line x1="36" y1="102" x2="98" y2="102" className={styles.thin} />
      <line x1="146" y1="84" x2="160" y2="84" className={styles.link} />
      <g className={styles.gold}>
        <path d="M172 66 v-14 a16 16 0 0 1 32 0 v14" className={styles.stroke} />
        <rect x="162" y="66" width="52" height="42" rx="7" className={styles.solid} />
        <circle cx="188" cy="83" r="5" className={styles.fill} />
        <line x1="188" y1="86" x2="188" y2="96" className={styles.stroke} />
      </g>
    </svg>
  );
}

/** Reviewers take the free seats: two taken, one still free. */
export function ReviewerSeatsPicture() {
  return (
    <svg {...svg}>
      {[64, 120].map((x) => (
        <g key={x}>
          <circle cx={x} cy="52" r="13" className={styles.solid} />
          <path d={`M${x - 24} 104 a24 24 0 0 1 48 0`} className={styles.solid} />
        </g>
      ))}
      <g className={styles.free}>
        <circle cx="176" cy="52" r="13" className={styles.stroke} />
        <path d="M152 104 a24 24 0 0 1 48 0" className={styles.stroke} />
      </g>
      <line x1="28" y1="116" x2="212" y2="116" className={styles.thin} />
    </svg>
  );
}

/** A hunter branches off, stakes a little LINT and opens a pull request back to main. */
export function SubmitFixPicture() {
  return (
    <svg {...svg}>
      <line x1="20" y1="100" x2="220" y2="100" className={styles.thin} />
      <circle cx="52" cy="100" r="6" className={styles.muted} />
      <circle cx="196" cy="100" r="6" className={styles.mutedOpen} />
      <path d="M52 100 C52 70 70 52 96 52 H150" className={styles.stroke} />
      <path d="M150 52 C176 52 196 70 196 92" className={styles.dashed} />
      <path d="M189 84 l7 9 l7 -9" className={styles.stroke} />
      {[96, 123, 150].map((x) => (
        <circle key={x} cx={x} cy="52" r="7" className={styles.fill} />
      ))}
      <g className={styles.gold}>
        <circle cx="40" cy="38" r="13" className={styles.solid} />
        <circle cx="40" cy="38" r="6" className={styles.thinGold} />
      </g>
    </svg>
  );
}

/** Reviewers score two pull requests; the better one takes the LINT. */
export function BestFixPicture() {
  const rows = [
    { y: 22, bars: [10, 14, 8], winner: false },
    { y: 76, bars: [24, 24, 18], winner: true },
  ];
  return (
    <svg {...svg}>
      {rows.map(({ y, bars, winner }) => (
        <g key={y}>
          <rect x="20" y={y} width="132" height="42" rx="7" className={winner ? styles.winner : styles.card} />
          <circle cx="40" cy={y + 13} r="4" className={styles.mutedOpen} />
          <circle cx="40" cy={y + 29} r="4" className={styles.mutedOpen} />
          <line x1="40" y1={y + 17} x2="40" y2={y + 25} className={styles.thin} />
          {bars.map((h, i) => (
            <rect key={i} x={72 + i * 24} y={y + 34 - h} width="14" height={h} rx="2" className={styles.fill} />
          ))}
        </g>
      ))}
      <path d="M158 97 h16 m-6 -6 l6 6 l-6 6" className={styles.goldStroke} />
      <g className={styles.gold}>
        {[110, 98, 86].map((cy) => (
          <ellipse key={cy} cx="200" cy={cy} rx="20" ry="7" className={styles.solid} />
        ))}
      </g>
    </svg>
  );
}
