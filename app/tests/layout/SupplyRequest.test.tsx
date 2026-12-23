import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import * as supplyHook from "@/hooks/useSupplyRequest";
import * as ContentBox from "@/layout/ContentBox";
import * as contentImage from "@/layout/ContentImage";
import * as Modal from "@/layout/Modal";
import { ProfessionTask } from "@/layout/ProfessionTask";
import { SupplyRequest } from "@/layout/SupplyRequest";
import * as UserContext from "@/utils/UserContext";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../setup/browserGlobals";

const submit = vi.fn();
const refetch = vi.fn();
const stack = {
  id: "stock",
  itemId: "herb",
  name: "Herb",
  quantity: 250,
  updatedAt: new Date("2026-11-21T10:00:00Z"),
  image: null,
  auctionMaxPrice: 11,
};
const renderDesk = (overrides = {}) => {
  vi.spyOn(supplyHook, "useSupplyRequest").mockReturnValue({
    request: {
      data: {
        occupation: "GATHERING",
        blocked: null,
        remaining: 3,
        nextResetAt: new Date(Date.now() + 86400000),
        stacks: [stack],
      },
      isPending: false,
      isError: false,
      refetch,
    },
    result: undefined,
    isSubmitting: false,
    submit,
    ...overrides,
  } as never);
  return render(<SupplyRequest />);
};
const picker = () => screen.getByRole("combobox", { name: "Supply stack" });
const chooseStack = (name: RegExp) => {
  fireEvent.click(picker());
  fireEvent.click(screen.getByRole("option", { name }));
};
beforeEach(() => {
  installBrowserGlobals({
    resizeObserver: true,
    scrollIntoView: true,
    animationFrame: true,
  });
  vi.clearAllMocks();
  vi.spyOn(contentImage, "default").mockImplementation(({ image }) => (
    <span data-image={image} />
  ));
  vi.spyOn(UserContext, "useRequiredUserInfo").mockReturnValue({
    timeDiff: 0,
  } as never);
  vi.spyOn(ContentBox, "default").mockImplementation(({ children }) => (
    <div>{children}</div>
  ));
  vi.spyOn(Modal, "default").mockImplementation(({ isOpen, children, onAccept }) =>
    isOpen ? (
      <div>
        {children}
        <button type="button" onClick={(event) => onAccept?.(event)}>
          Confirm exchange
        </button>
      </div>
    ) : null,
  );
});
afterEach(async () => {
  cleanup();
  await flushRadixFocus();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

it("shows each stack with its art, count and price, and returns the focus once one is chosen", async () => {
  const data = {
    occupation: "GATHERING",
    blocked: null,
    remaining: 3,
    nextResetAt: new Date(Date.now() + 86400000),
    stacks: [
      { ...stack, image: "/herb.webp" },
      { ...stack, id: "root", name: "Root", quantity: 1200, auctionMaxPrice: 40 },
    ],
  };
  const { container } = renderDesk({ request: { data } });
  expect(picker().textContent).toContain("Choose one stack");
  act(() => picker().focus());
  fireEvent.click(picker());
  const herb = screen.getByRole("option", { name: /Herb/ });
  expect(herb.querySelector("[data-image='/herb.webp']")).toBeTruthy();
  expect(herb.textContent).toContain("×250");
  expect(herb.textContent).toContain("Auction maximum: 11 ryo per item");
  expect(screen.getByRole("option", { name: /Root/ }).textContent).toContain("×1,200");
  fireEvent.click(herb);
  await waitFor(() => expect(screen.queryByRole("option")).toBeNull());
  await waitFor(() => expect(document.activeElement).toBe(picker()));
  expect(picker().textContent).toContain("Herb");
  expect(picker().querySelector("[data-image='/herb.webp']")).toBeTruthy();
  // The amounts are spelled "ryo" everywhere on the page.
  expect(container.textContent).not.toContain("Ryo");
});

it("previews full bundles, retains the remainder and submits only after confirmation", () => {
  renderDesk();
  chooseStack(/Herb/);
  fireEvent.click(screen.getByRole("button", { name: "Max" }));
  expect((screen.getByLabelText(/Quantity/) as HTMLInputElement).value).toBe("200");
  // Choosing the same stack again keeps the quantity.
  chooseStack(/Herb/);
  expect((screen.getByLabelText(/Quantity/) as HTMLInputElement).value).toBe("200");
  expect(screen.getByText("1,320 ryo")).toBeTruthy();
  expect(screen.getByText("4,000 gathering EXP")).toBeTruthy();
  expect(screen.getByText(/50 items remain/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Submit supplies" }));
  expect(submit).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Confirm exchange" }));
  expect(submit).toHaveBeenCalledWith({
    userItemId: "stock",
    quantity: 200,
    expectedQuantity: 250,
    expectedUpdatedAt: stack.updatedAt,
    occupation: "GATHERING",
    auctionMaxPrice: 11,
  });
});

it("blocks incomplete bundles and quantities above the selected stack", () => {
  renderDesk();
  chooseStack(/Herb/);
  for (const value of ["0", "99", "150", "300"]) {
    fireEvent.input(screen.getByLabelText(/Quantity/), { target: { value } });
    expect(
      (screen.getByRole("button", { name: "Submit supplies" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  }
});

it("explains a claimed reset and keeps recoverable feedback beside the action", () => {
  renderDesk({
    request: {
      data: {
        occupation: "GATHERING",
        blocked: "You have already used all supply requests for today.",
        remaining: 0,
        nextResetAt: new Date(Date.now() + 86400000),
        stacks: [stack],
      },
    },
    result: { success: false, message: "These supplies changed. Try again." },
  });
  expect(screen.getByText(/already used/)).toBeTruthy();
  expect(screen.getByText(/0 of 3 requests left/)).toBeTruthy();
  expect(screen.queryByRole("combobox")).toBeNull();
  expect(screen.getByRole("alert").textContent).toContain("These supplies changed");
});

it("offers retry when loading supplies fails", () => {
  renderDesk({
    request: {
      isPending: false,
      isError: true,
      error: { message: "Offline" },
      refetch,
    },
  });
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(refetch).toHaveBeenCalledTimes(1);
});

it("requires the full daily quantity and confirms only the reviewed task terms", () => {
  const task = {
    itemId: "herb",
    name: "Herb",
    image: "/herb.webp",
    rank: "D RANK",
    occupation: "GATHERING",
    quantity: 75,
    experience: 1200,
    auctionMaxPrice: 20,
    ryo: 900,
    silver: 2,
    day: "2026-12-20",
    source: "Gather herbs",
  };
  const data = {
    task,
    owned: 74,
    blocked: null,
    nextResetAt: new Date(Date.now() + 86400000),
  };
  vi.spyOn(supplyHook, "useProfessionTask").mockReturnValue({
    request: { data },
    submit,
    isSubmitting: false,
  } as never);
  const view = render(<ProfessionTask navigation={null} />);
  const button = () => screen.getByRole("button", { name: "Turn in items" });
  expect((button() as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getByText("Have 74 of 75")).toBeTruthy();
  expect(screen.getByText("1 missing")).toBeTruthy();
  expect(view.container.querySelector("[data-image='/herb.webp']")).toBeTruthy();
  expect(
    screen.getByText("1,200 gathering EXP, 900 ryo, 2 Seichi Silver"),
  ).toBeTruthy();
  data.owned = 75;
  view.rerender(<ProfessionTask navigation={null} />);
  expect(screen.getByText("Enough")).toBeTruthy();
  fireEvent.click(button());
  expect(submit).not.toHaveBeenCalled();
  expect(screen.getByText(/Permanently exchange 75/).textContent).toContain(
    "2 Seichi Silver",
  );
  fireEvent.click(screen.getByRole("button", { name: "Confirm exchange" }));
  expect(submit).toHaveBeenCalledWith({
    taskDay: task.day,
    itemId: task.itemId,
    occupation: task.occupation,
    quantity: task.quantity,
    experience: task.experience,
    auctionMaxPrice: task.auctionMaxPrice,
  });
});
