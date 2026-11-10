import { buildModule } from "@nomicfoundation/hardhat-ignition/modules";

export default buildModule("BountyManagerModule", (m) => {
  // Admin (initial owner) of Shop and BountyManager. Required on purpose: no default,
  // so a deploy that forgets it fails instead of silently making the deployer
  // (e.g. the CI key) the admin. Supplied by ignition/parameters/<network>.json.
  const admin = m.getParameter<string>("admin");

  // The shop deploys LintToken in its constructor; read its address back so
  // the token appears in the deployment artifacts and can be passed on.
  const shop = m.contract("Shop", [admin]);
  const lintToken = m.contractAt("LintToken", m.staticCall(shop, "token"));

  const bountyManager = m.contract("BountyManager", [admin]);

  return { shop, lintToken, bountyManager };
});
