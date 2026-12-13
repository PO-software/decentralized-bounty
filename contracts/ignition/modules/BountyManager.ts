import { buildModule } from "@nomicfoundation/hardhat-ignition/modules";

const WEEK = 7 * 24 * 60 * 60;
const LINT = 10n ** 18n;

export default buildModule("BountyManagerModule", (m) => {
  // Admin (initial owner) of Shop and BountyManager. Required on purpose: no default,
  // so a deploy that forgets it fails instead of silently making the deployer
  // (e.g. the CI key) the admin. Supplied by ignition/parameters/<network>.json.
  const admin = m.getParameter<string>("admin");

  // The bounty rules. The admin can change each of them later; a change only applies
  // to bounties created afterwards, except the submission cap, which applies at once to
  // every bounty. Override any of them in the parameters file (bigint amounts as strings
  // ending in "n", e.g. "5000000000000000000n").
  const maxReviewersCount = m.getParameter("maxReviewersCount", 5);
  const maxSubmissionsCount = m.getParameter("maxSubmissionsCount", 2000); // per bounty
  const minDelayForReviewersRegistration = m.getParameter("minDelayForReviewersRegistration", 4 * WEEK);
  const minDelayForOpenBounty = m.getParameter("minDelayForOpenBounty", 4 * WEEK);
  const minDelayForBountyReview = m.getParameter("minDelayForBountyReview", 4 * WEEK);
  const bountyFees = m.getParameter("bountyFees", 10n * LINT); // burned at each creation (anti-spam)
  const minReviewersFees = m.getParameter("minReviewersFees", 100n * LINT); // per reviewer
  const huntersStake = m.getParameter("huntersStake", 50n * LINT);

  // The shop deploys LintToken in its constructor; read its address back so
  // the token appears in the deployment artifacts and the bounty manager escrows it.
  const shop = m.contract("Shop", [admin]);
  const lintToken = m.contractAt("LintToken", m.staticCall(shop, "token"));

  const bountyManager = m.contract("BountyManager", [
    admin,
    maxReviewersCount,
    maxSubmissionsCount,
    minDelayForReviewersRegistration,
    minDelayForOpenBounty,
    minDelayForBountyReview,
    bountyFees,
    minReviewersFees,
    huntersStake,
    lintToken,
  ]);

  return { shop, lintToken, bountyManager };
});
