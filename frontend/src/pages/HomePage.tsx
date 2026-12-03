import type { CSSProperties, ReactNode } from "react";
import { Link } from "react-router";

import { PhaseBadge } from "../components/bounty/PhaseBadge";
import {
  BestFixPicture,
  CoinStack,
  LockRewardPicture,
  ReviewerSeatsPicture,
  SubmitFixPicture,
} from "../components/bounty/StepPictures";
import { Section } from "../components/ui/Section";
import { usePrivileged } from "../hooks/usePrivileged";
import { useReadChain } from "../hooks/useReadChain";
import type { BountyPhase } from "../lib/bountyPhase";
import styles from "./HomePage.module.css";

/** Any bounty's ladder: the owner sets the amounts, so the bars only grow. Heights in % of the tallest. */
const LADDER = [22, 42, 68, 100];

/** A bounty's life, each step in the color of the phase it happens in (none for the creation). */
const STEPS: { title: string; text: string; phase?: BountyPhase; picture: ReactNode }[] = [
  {
    title: "Lock a reward",
    text: "An owner links a GitHub issue and locks LINT on a reward ladder.",
    picture: <LockRewardPicture />,
  },
  {
    title: "Reviewers take a seat",
    text: "Reviewers vetted by the admin join the bounty, for a fee.",
    phase: "reviewers-join",
    picture: <ReviewerSeatsPicture />,
  },
  {
    title: "Hunters send a fix",
    text: "Anyone stakes a little LINT and opens a pull request.",
    phase: "open",
    picture: <SubmitFixPicture />,
  },
  {
    title: "The best fix wins",
    text: "Reviewers score each fix. At the end, the contract pays the best one.",
    phase: "review",
    picture: <BestFixPicture />,
  },
];

/** `/`: what the app is, in a picture and four steps, with the way in. Public. */
export function HomePage() {
  const read = useReadChain();
  // The contract refuses the admin and the pool's reviewers a bounty: no link for them.
  const canCreate = usePrivileged(read).role === undefined;

  return (
    <div className={styles.stack}>
      <section className={`${styles.card} ${styles.hero}`} aria-labelledby="home-title">
        <div className={styles.pitch}>
          <h1 id="home-title" className={styles.title}>
            Get paid for fixing code.
          </h1>
          <p className={styles.lead}>The better the fix, the bigger the reward.</p>
          <div className={styles.actions}>
            <Link to="/bounties" className={styles.primary}>
              See the bounties
            </Link>
            {canCreate && (
              <Link to="/bounties/new" className={styles.secondary}>
                Create a bounty
              </Link>
            )}
          </div>
          <p className={styles.note}>
            Runs on Sepolia, a test network. Rewards are in LINT, bought with test ETH in the{" "}
            <Link to="/shop">shop</Link>.
          </p>
        </div>

        <figure className={styles.ladder}>
          <figcaption className={styles.caption}>Reward ladder</figcaption>
          <ol className={styles.rungs} aria-label="The higher the tier, the bigger the reward">
            {LADDER.map((height, i) => (
              <li
                key={height}
                className={styles.rung}
                style={{ "--height": height, "--tint": `${14 + i * 16}%`, "--i": i } as CSSProperties}
              >
                <CoinStack coins={i + 1} />
                <span className={styles.bar} aria-hidden="true" />
                <span className={styles.goal}>tier {i + 1}</span>
              </li>
            ))}
          </ol>
        </figure>
      </section>

      <Section title="How it works">
        <ol className={styles.steps}>
          {STEPS.map(({ title, text, phase, picture }, i) => (
            <li key={title} className={styles.step} data-phase={phase}>
              {picture}
              {/* The status the list shows meanwhile; the row keeps its height without one, so titles line up. */}
              <div className={styles.phase}>{phase && <PhaseBadge phase={phase} />}</div>
              <h3 className={styles.stepTitle}>
                <span className={styles.stepNumber}>{i + 1}.</span> {title}
              </h3>
              <p className={styles.stepText}>{text}</p>
            </li>
          ))}
        </ol>
      </Section>
    </div>
  );
}
