/** More than half of the seats: what a tier, or a burned stake, needs (the contract's `seats / 2`, rounded down). */
const majority = (seats: number) => Math.floor(seats / 2);

/**
 * The tier a submission's scores back, by the contract's rule (_computeTier): the highest tier
 * (1–4) that more than half of the seats scored at or above; 0 when none does yet. A seat that
 * hasn't scored backs no tier, so the tier can only rise as scores come in.
 */
export function tierOf(scores: readonly number[], seats: number): number {
  let atLeast = 0;
  for (let tier = 4; tier > 0; tier--) {
    atLeast += scores.filter((score) => score === tier).length;
    if (atLeast > majority(seats)) return tier;
  }
  return 0;
}

/** More than half of the seats scored 0: the hunter's stake is burned at closing (the contract's _isStakeBurned). */
export function mostScoredZero(scores: readonly number[], seats: number): boolean {
  return scores.filter((score) => score === 0).length > majority(seats);
}
