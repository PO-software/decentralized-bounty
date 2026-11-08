import {
  BaseError,
  ContractFunctionRevertedError,
  InsufficientFundsError,
  UserRejectedRequestError,
} from "viem";

const GENERIC = "Something went wrong. Please try again.";

/** Turns a wallet / RPC / contract error into one plain sentence for the user. */
export function describeTxError(error: unknown): string {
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
    return "Not enough ETH to pay for this purchase and its gas.";
  }
  if (known instanceof ContractFunctionRevertedError) {
    if (known.data?.errorName === "MinimalAmountRequired") return "Enter an amount above 0.";
    return `The shop refused the purchase (${known.data?.errorName ?? known.reason ?? "unknown reason"}).`;
  }
  return error.shortMessage || GENERIC;
}
