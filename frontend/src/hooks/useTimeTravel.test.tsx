import { act, renderHook } from "@testing-library/react";
import { HttpRequestError } from "viem";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { LOCAL_RPC_URL } from "../chains";
import { useTimeTravel } from "./useTimeTravel";

const mocks = vi.hoisted(() => ({
  createTestClient: vi.fn(),
  setNextBlockTimestamp: vi.fn(),
  mine: vi.fn(),
  invalidate: vi.fn(),
}));

vi.mock("viem", async (importOriginal) => ({
  ...(await importOriginal<typeof import("viem")>()),
  createTestClient: mocks.createTestClient,
}));
vi.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({ invalidateQueries: mocks.invalidate }) }));

const AT = 1_801_000_060n;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.createTestClient.mockReturnValue({ setNextBlockTimestamp: mocks.setNextBlockTimestamp, mine: mocks.mine });
  mocks.setNextBlockTimestamp.mockResolvedValue(undefined);
  mocks.mine.mockResolvedValue(undefined);
  mocks.invalidate.mockResolvedValue(undefined);
});

describe("useTimeTravel", () => {
  it("starts idle", () => {
    const { result } = renderHook(() => useTimeTravel());
    expect(result.current.state).toEqual({ status: "idle" });
  });

  it("mines one block at the given time on the local node, then re-reads the latest block", async () => {
    const { result } = renderHook(() => useTimeTravel());
    await act(() => result.current.jumpTo(AT));

    const [options] = mocks.createTestClient.mock.calls[0];
    expect(options).toMatchObject({ mode: "hardhat", chain: { id: 31337 } });
    expect(options.transport({}).value.url).toBe(LOCAL_RPC_URL);
    expect(mocks.setNextBlockTimestamp).toHaveBeenCalledWith({ timestamp: AT });
    expect(mocks.mine).toHaveBeenCalledWith({ blocks: 1 });
    expect(mocks.invalidate).toHaveBeenCalledWith({ queryKey: ["block"] });
    expect(mocks.setNextBlockTimestamp.mock.invocationCallOrder[0]).toBeLessThan(mocks.mine.mock.invocationCallOrder[0]);
    expect(mocks.mine.mock.invocationCallOrder[0]).toBeLessThan(mocks.invalidate.mock.invocationCallOrder[0]);
    expect(result.current.state).toEqual({ status: "idle" });
  });

  it("is pending while the node works", async () => {
    let finish = () => {};
    mocks.mine.mockReturnValue(new Promise<void>((resolve) => (finish = resolve)));
    const { result } = renderHook(() => useTimeTravel());

    let jump: Promise<void> = Promise.resolve();
    act(() => {
      jump = result.current.jumpTo(AT);
    });
    expect(result.current.state).toEqual({ status: "pending" });

    await act(async () => {
      finish();
      await jump;
    });
    expect(result.current.state).toEqual({ status: "idle" });
  });

  it("says the node may be down when it doesn't answer, and mines nothing more", async () => {
    mocks.setNextBlockTimestamp.mockRejectedValue(new HttpRequestError({ url: LOCAL_RPC_URL }));
    const { result } = renderHook(() => useTimeTravel());
    await act(() => result.current.jumpTo(AT));

    expect(mocks.mine).not.toHaveBeenCalled();
    expect(mocks.invalidate).not.toHaveBeenCalled();
    expect(result.current.state).toEqual({
      status: "error",
      message: "Couldn't move the clock. Is the local node running? (HTTP request failed.)",
    });
  });

  it("clears an earlier error on the next try", async () => {
    mocks.mine.mockRejectedValueOnce(new Error("boom"));
    const { result } = renderHook(() => useTimeTravel());
    await act(() => result.current.jumpTo(AT));
    expect(result.current.state).toMatchObject({ status: "error", message: expect.stringContaining("boom") });

    await act(() => result.current.jumpTo(AT));
    expect(result.current.state).toEqual({ status: "idle" });
  });
});
