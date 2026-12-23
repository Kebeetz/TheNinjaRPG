import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import { NewAuctionListingDialog } from "@/screens/auctionhouse/NewListingDialog";
import { installBrowserGlobals, restoreBrowserGlobals } from "../setup/browserGlobals";

const row = (name: string, patch: object = {}) => ({
  id: name,
  quantity: 1,
  equipped: "NONE",
  isInAuction: false,
  craftingFinishedAt: null,
  storedAtHome: false,
  level: 1,
  durability: 80,
  imbuements: [],
  item: {
    id: name,
    name,
    image: null,
    canBeTraded: true,
    itemType: "WEAPON",
    weaponType: "SWORD",
    slot: "HAND",
    rarity: "RARE",
    maxDurability: 80,
  },
  ...patch,
});

/** An imbuement that finishes this many minutes from now. */
const imbuement = (minutes: number) => ({
  craftingFinishedAt: new Date(Date.now() + minutes * 60_000),
  item: { name: "Wind Crystal" },
});

const option = (name: string) =>
  screen.getByText(name).closest("[role=option]") as HTMLElement;

const openPicker = async () => {
  render(<NewAuctionListingDialog />);
  fireEvent.click(screen.getByRole("button", { name: "List item" }));
  await waitFor(() => expect(screen.getByText("Available Sword")).toBeTruthy());
};

beforeEach(() => {
  installBrowserGlobals({ resizeObserver: true, scrollIntoView: true });
  Object.assign(vi.spyOn(client, "api" as never), {
    item: {
      getUserItemsWithVariants: {
        useQuery: () => ({
          data: [
            row("Available Sword"),
            row("Stored Sword", { storedAtHome: true }),
            row("Imbuing Sword", { imbuements: [imbuement(1)] }),
            row("Worn Sword", { equipped: "HAND_1" }),
            row("Imbued Sword", {
              level: 7,
              durability: 20,
              imbuements: [imbuement(-1)],
            }),
            row("Bound Sword", {
              item: { ...row("Bound Sword").item, canBeTraded: false },
            }),
          ],
        }),
      },
    },
    kessen: { getHub: { useQuery: () => ({ data: undefined }) } },
    auction: {
      createAuctionListing: {
        useMutation: () => ({ mutate: vi.fn(), isPending: false }),
      },
    },
    useUtils: () => ({
      item: {
        getUserItems: { invalidate: vi.fn() },
        getUserItemsWithVariants: { invalidate: vi.fn() },
      },
    }),
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

it("tells copies apart by level, durability and imbuements", async () => {
  await openPicker();
  const imbued = option("Imbued Sword").textContent;
  for (const text of ["Lv 7", "25% durability", "Rare Sword", "Durability 20 / 80"])
    expect(imbued).toContain(text);
  expect(imbued).toContain("Imbued with Wind Crystal");
  expect(option("Available Sword").textContent).not.toContain("urability");
  expect(option("Stored Sword").textContent).toContain("In Storage");
  expect(option("Stored Sword").textContent).not.toContain("Cannot be chosen");
});

it("lists what cannot be sold now last, with the reason, and does not pick it", async () => {
  await openPicker();
  expect(option("Imbuing Sword").textContent).toContain("Still being imbued");
  expect(option("Worn Sword").textContent).toContain("Unequip it first");
  expect(
    screen
      .getAllByRole("option")
      .map((row) => row.textContent?.includes("Cannot be chosen")),
  ).toEqual([false, false, false, true, true]);
  fireEvent.click(option("Worn Sword"));
  expect((document.getElementById("user-item-search") as HTMLInputElement).value).toBe(
    "",
  );
});

it("reaches the blocked rows with the keyboard without choosing them", async () => {
  await openPicker();
  const search = screen.getAllByPlaceholderText(
    "Search your items...",
  )[1] as HTMLElement;
  fireEvent.keyDown(search, { key: "End" });
  await waitFor(() =>
    expect(option("Worn Sword").getAttribute("aria-selected")).toBe("true"),
  );
  fireEvent.keyDown(search, { key: "Enter" });
  expect(screen.getAllByRole("option")).toHaveLength(5);
  expect((document.getElementById("user-item-search") as HTMLInputElement).value).toBe(
    "",
  );
});

it("names an untradeable item only once it is searched for", async () => {
  await openPicker();
  expect(screen.queryByText("Bound Sword")).toBeNull();
  fireEvent.change(
    screen.getAllByPlaceholderText("Search your items...")[1] as HTMLElement,
    { target: { value: "bound" } },
  );
  await waitFor(() =>
    expect(option("Bound Sword").textContent).toContain("Cannot be traded"),
  );
});

it("lets the list scroll inside the dialog, which blocks scrolling elsewhere", async () => {
  await openPicker();
  const reached = vi.fn();
  document.addEventListener("wheel", reached);
  document.addEventListener("touchmove", reached);
  fireEvent.wheel(option("Available Sword"));
  fireEvent.touchMove(option("Available Sword"));
  expect(reached).not.toHaveBeenCalled();
  fireEvent.wheel(document.body);
  expect(reached).toHaveBeenCalledTimes(1);
  document.removeEventListener("wheel", reached);
  document.removeEventListener("touchmove", reached);
});

it("clears the picked item and search when the listing is cancelled", async () => {
  render(<NewAuctionListingDialog />);
  fireEvent.click(screen.getByRole("button", { name: "List item" }));
  await waitFor(() => expect(screen.getByText("Available Sword")).toBeTruthy());
  fireEvent.click(screen.getByText("Available Sword"));
  const picker = () => document.getElementById("user-item-search") as HTMLInputElement;
  await waitFor(() => expect(picker().value).toBe("Available Sword"));
  expect(picker().getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

  fireEvent.click(screen.getByRole("button", { name: "List item" }));
  await waitFor(() => expect(screen.getByText("Available Sword")).toBeTruthy());
  expect(picker().value).toBe("");
  expect(picker().getAttribute("aria-expanded")).toBe("true");
  expect(
    (screen.getAllByPlaceholderText("Search your items...")[1] as HTMLInputElement)
      .value,
  ).toBe("");
});
