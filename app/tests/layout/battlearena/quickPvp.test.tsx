import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import type { UserStatus } from "@/drizzle/constants";
import * as sleep from "@/hooks/sleep";
import { QuickPvpMode } from "@/layout/battlearena/QuickPvpMode";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../../setup/browserGlobals";
import { deferred } from "../../setup/deferred";
import { mockUserContextValue } from "../../setup/userContext";

const join = vi.fn(),
  leave = vi.fn(),
  toggle = vi.fn(),
  refetch = vi.fn();
const awake = {
  userId: "player",
  role: "USER",
  rank: "CHUNIN",
  status: "AWAKE" as UserStatus,
  autoWakeUp: true,
};
let user = { ...awake };
let status = { enabled: true, inQueue: false, count: 2, earned: 19 };
const statusQuery =
  vi.fn<
    () => {
      data: typeof status | undefined;
      error: Error | null;
      refetch: typeof refetch;
    }
  >();
beforeEach(() => {
  installBrowserGlobals();
  user = { ...awake };
  status = { enabled: true, inQueue: false, count: 2, earned: 19 };
  statusQuery.mockImplementation(() => ({ data: status, error: null, refetch }));
  join.mockResolvedValue(undefined);
  vi.spyOn(sleep, "useWakeConfirmationSetting").mockReturnValue([false, vi.fn()]);
  mockUserContextValue(
    () => ({ data: user, prepareUserUpdate: vi.fn(), updateUser: vi.fn() }) as never,
  );
  const mutation = (mutate: () => void) => ({
    useMutation: () => ({ mutate, isPending: false }),
  });
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({}),
    quickPvp: {
      status: { useQuery: statusQuery },
      join: { useMutation: () => ({ mutateAsync: join, isPending: false }) },
      leave: mutation(leave),
      setEnabled: mutation(toggle),
    },
  });
});
afterEach(async () => {
  cleanup();
  await flushRadixFocus();
  restoreBrowserGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

it("bounds cached status freshness while polling the open mode", () => {
  render(<QuickPvpMode />);
  expect(statusQuery).toHaveBeenLastCalledWith(undefined, {
    staleTime: 15000,
    refetchInterval: 15000,
  });
});

it("offers retry when the initial queue status fails to load", () => {
  statusQuery.mockReturnValue({
    data: undefined,
    error: new Error("Status failed"),
    refetch,
  });
  render(<QuickPvpMode />);
  expect(screen.queryByRole("button", { name: "Find quick match" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Retry loading Quick PvP" }));
  expect(refetch).toHaveBeenCalledTimes(1);
});

it("shows the shared daily balance and switches from joining to leaving", async () => {
  const view = render(<QuickPvpMode />);
  expect(screen.getByText(/19 \/ 20/)).toBeDefined();
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Find quick match" }));
  });
  expect(join).toHaveBeenCalledTimes(1);
  status.inQueue = true;
  view.rerender(<QuickPvpMode />);
  fireEvent.click(screen.getByRole("button", { name: "Leave queue" }));
  expect(leave).toHaveBeenCalledTimes(1);
});
it("keeps entry disabled for Genin and while staff has closed the queue", () => {
  user.rank = "GENIN";
  const view = render(<QuickPvpMode />);
  const button = () => screen.getByRole("button", { name: "Find quick match" });
  expect(button().hasAttribute("disabled")).toBe(true);
  expect(screen.queryByText(/Disable Quick PvP/)).toBeNull();
  status.enabled = false;
  user = { ...awake, role: "CODING-ADMIN" };
  view.rerender(<QuickPvpMode />);
  expect(button().hasAttribute("disabled")).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Enable Quick PvP" }));
  expect(toggle).toHaveBeenCalledWith({ enabled: true });
});

it("cancels without joining and holds a confirmed join until it settles", async () => {
  user.status = "ASLEEP";
  vi.spyOn(sleep, "useWakeConfirmationSetting").mockReturnValue([true, vi.fn()]);
  const { promise, reject } = deferred();
  join.mockReturnValueOnce(promise);
  render(<QuickPvpMode />);
  const findMatch = screen.getByRole("button", { name: "Find quick match" });
  findMatch.focus();
  fireEvent.click(findMatch);
  const prompt = () =>
    screen.getByRole("dialog", { name: "Wake up and join Quick PvP?" });
  expect(join).not.toHaveBeenCalled();
  fireEvent.click(within(prompt()).getByRole("button", { name: "Stay asleep" }));
  await act(async () => flushRadixFocus());
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(document.activeElement).toBe(findMatch);
  expect(join).not.toHaveBeenCalled();

  fireEvent.click(findMatch);
  const confirm = within(prompt()).getByRole("button", {
    name: "Wake up and join Quick PvP",
  });
  act(() => {
    fireEvent.click(confirm);
    fireEvent.click(confirm);
  });
  expect(join).toHaveBeenCalledTimes(1);
  expect(join).toHaveBeenCalledWith(undefined);
  expect(prompt().getAttribute("aria-busy")).toBe("true");
  await act(async () => reject(new Error("Connection lost")));
  await act(async () => flushRadixFocus());
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(document.activeElement).toBe(findMatch);
  fireEvent.click(findMatch);
  expect(prompt()).toBeDefined();
});

it.each([
  { status: "AWAKE", autoWakeUp: true },
  { status: "ASLEEP", autoWakeUp: false },
] as const)(
  "guards an unconfirmed join for $status with auto-wake $autoWakeUp",
  async (state) => {
    user = { ...awake, ...state };
    vi.spyOn(sleep, "useWakeConfirmationSetting").mockReturnValue([true, vi.fn()]);
    render(<QuickPvpMode />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Find quick match" }));
    });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(join).toHaveBeenCalledWith({ preventAutoWake: true });
  },
);

it("discards a wake confirmation when the selected character changes", () => {
  user.status = "ASLEEP";
  vi.spyOn(sleep, "useWakeConfirmationSetting").mockReturnValue([true, vi.fn()]);
  const view = render(<QuickPvpMode />);
  fireEvent.click(screen.getByRole("button", { name: "Find quick match" }));
  expect(screen.getByRole("dialog")).toBeDefined();
  user.userId = "other-player";
  view.rerender(<QuickPvpMode />);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(join).not.toHaveBeenCalled();
});

it("returns focus to the heading if staff closes the queue during confirmation", async () => {
  user.status = "ASLEEP";
  vi.spyOn(sleep, "useWakeConfirmationSetting").mockReturnValue([true, vi.fn()]);
  const view = render(<QuickPvpMode />);
  const findMatch = screen.getByRole("button", { name: "Find quick match" });
  fireEvent.click(findMatch);
  expect(screen.getByRole("dialog")).toBeDefined();
  status.enabled = false;
  view.rerender(<QuickPvpMode />);
  await act(async () => flushRadixFocus());
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(findMatch.matches(":disabled")).toBe(true);
  expect(document.activeElement).toBe(
    screen.getByRole("heading", { name: "Quick PvP" }),
  );
  expect(join).not.toHaveBeenCalled();
});

it("keeps a confirmed join visible while polling fails with cached status", async () => {
  user.status = "ASLEEP";
  vi.spyOn(sleep, "useWakeConfirmationSetting").mockReturnValue([true, vi.fn()]);
  const { promise, reject } = deferred();
  join.mockReturnValueOnce(promise);
  const view = render(<QuickPvpMode />);
  const findMatch = screen.getByRole("button", { name: "Find quick match" });
  fireEvent.click(findMatch);
  fireEvent.click(screen.getByRole("button", { name: "Wake up and join Quick PvP" }));
  statusQuery.mockReturnValue({
    data: status,
    error: new Error("Poll failed"),
    refetch,
  });
  view.rerender(<QuickPvpMode />);
  expect(screen.getByRole("dialog").getAttribute("aria-busy")).toBe("true");
  await act(async () => reject(new Error("Join failed")));
  await act(async () => flushRadixFocus());
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(document.activeElement).toBe(findMatch);
  fireEvent.click(screen.getByRole("button", { name: "Retry loading Quick PvP" }));
  expect(refetch).toHaveBeenCalledTimes(1);
});
