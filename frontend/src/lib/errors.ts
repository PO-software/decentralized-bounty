import {
  BaseError,
  ContractFunctionRevertedError,
  InsufficientFundsError,
  UserRejectedRequestError,
} from "viem";

const GENERIC = "Something went wrong. Please try again.";

/** Plain sentences for the contracts' custom errors the user can run into. */
const contractErrors: Partial<Record<string, string>> = {
  MinimalAmountRequired: "Enter an amount above 0.",
  OwnableUnauthorizedAccount: "Only the admin wallet can do this.",
  NoBalanceToWithdraw: "The shop holds no ETH to withdraw.",
  WithdrawFailed: "The admin wallet couldn't receive the ETH.",
  IssueUrlRequired: "Enter the GitHub issue's address.",
  MalformedRewardLadder: "Each reward tier must be above 0 and above the previous one.",
  DeadlineTooShort: "The deadline is too close: pick a later date.",
  BountyNotFound: "This bounty doesn't exist.",
};

/** A mined transaction whose receipt lacks the expected effect (replaced or cancelled); its message is shown as is. */
export class UnexpectedReceiptError extends Error {}

/** Turns a wallet / RPC / contract error into one plain sentence for the user. */
export function describeTxError(error: unknown): string {
  if (error instanceof UnexpectedReceiptError) return error.message;
  if (!(error instanceof BaseError)) return GENERIC;

  const known = error.walk(
    (e) =>
      e instanceof UserRejectedRequestError ||
      e instanceof InsufficientFundsError ||
      e instanceof ContractFunctionRevertedError,
  );

  if (known instanceof UserRejectedRequestError) {
    return "You rejected the transaction in your wallet. Nothing was spent.";
  }
  if (known instanceof InsufficientFundsError) {
    return "Not enough ETH to pay for this transaction and its gas.";
  }
  if (known instanceof ContractFunctionRevertedError) {
    const name = known.data?.errorName;
    const plain = name === undefined ? undefined : contractErrors[name];
    return plain ?? `The contract refused the transaction (${name ?? known.reason ?? "unknown reason"}).`;
  }
  return error.shortMessage || GENERIC;
}
