import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import * as client from "@/app/_trpc/client";
import {
  AUCTION_BIDDER_LEVEL_MAX,
  AUCTION_BIDDER_LEVEL_MIN,
} from "@/drizzle/constants";
import * as pagination from "@/libs/pagination";
import * as details from "@/screens/auctionhouse/ListingDetailsDialog";
import { AuctionListing } from "@/screens/auctionhouse/Listings";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../../setup/browserGlobals";
import { mockUserContextValue } from "../../setup/userContext";

const listed = vi.fn();
let lots: object[];
/** What the last render searched for. */
let search: Record<string, unknown>;
const STORED_FILTERS = "auction:filters:viewer";

beforeEach(() => {
  installBrowserGlobals();
  localStorage.removeItem(STORED_FILTERS);
  lots = [];
  search = {};
  listed.mockClear();
  listed.mockImplementation((input: typeof search) => {
    search = input;
    return {
      data: { pages: [{ data: lots }] },
      isLoading: false,
      hasNextPage: false,
    };
  });
  vi.spyOn(pagination, "useInfinitePagination").mockImplementation(() => undefined);
  mockUserContextValue({
    data: { userId: "viewer", playsAsPlayer: false },
    timeDiff: 0,
  } as never);
  Object.assign(vi.spyOn(client, "api" as never), {
    auction: {
      getAuctionListings: { useInfiniteQuery: listed },
    },
  });
});

afterEach(async () => {
  cleanup();
  await flushRadixFocus();
  localStorage.removeItem(STORED_FILTERS);
  restoreBrowserGlobals();
  vi.restoreAllMocks();
});

it("names the item search after the browsed listings", () => {
  const placeholders = (["AUCTION", "DIRECT", "MINE", "MY_BIDS"] as const).map(
    (browseTab) => {
      render(
        <AppRouterContext.Provider value={{} as never}>
          <AuctionListing browseTab={browseTab} selectedStatus="ACTIVE" />
        </AppRouterContext.Provider>,
      );
      const input = screen.getAllByRole("textbox")[0]?.getAttribute("placeholder");
      cleanup();
      return input;
    },
  );
  expect(placeholders).toEqual([
    "Search by item name…",
    "Search by item name…",
    "Search your listings by item…",
    "Search by item name…",
  ]);
});

it("only blames the filters for an empty result when a filter is set", () => {
  const headlines = (["AUCTION", "MINE", "MY_BIDS"] as const).map((browseTab) => {
    render(
      <AppRouterContext.Provider value={{} as never}>
        <AuctionListing browseTab={browseTab} selectedStatus="ACTIVE" />
      </AppRouterContext.Provider>,
    );
    const headline = screen.getAllByText(/^(No lots|You have no)/)[0]?.textContent;
    cleanup();
    return headline;
  });
  expect(headlines).toEqual([
    "No lots yet",
    "You have no listings",
    "You have no bids",
  ]);
});

it("retains lots between searches only for the same player view, tab and status", () => {
  const page = () => (
    <AppRouterContext.Provider value={{} as never}>
      <AuctionListing browseTab="DIRECT" selectedStatus="ACTIVE" />
    </AppRouterContext.Provider>
  );
  const view = render(page());
  const staff = listed.mock.lastCall?.[1];
  const previous = (listingType = "DIRECT", status = "ACTIVE") => ({
    meta: staff.meta,
    queryKey: [[], { input: { listingType, status, itemName: "Ore" } }],
  });
  expect(staff.placeholderData("lot", previous())).toBe("lot");
  expect(staff.placeholderData("lot", previous("AUCTION"))).toBeUndefined();
  expect(staff.placeholderData("lot", previous("DIRECT", "SOLD"))).toBeUndefined();

  mockUserContextValue({ data: { userId: "viewer", playsAsPlayer: true } });
  view.rerender(page());
  expect(listed.mock.lastCall?.[1].placeholderData("lot", previous())).toBeUndefined();
});

const lot = (overrides: object = {}) => ({
  id: "lot",
  status: "ACTIVE",
  listingType: "AUCTION",
  currencyType: "MONEY",
  currentPrice: 1200,
  buyoutPrice: 5000,
  quantity: 1,
  bidderMinLevel: AUCTION_BIDDER_LEVEL_MIN,
  bidderMaxLevel: AUCTION_BIDDER_LEVEL_MAX,
  expiresAt: new Date(Date.now() + 3_600_000),
  bids: [],
  seller: { username: "Aiko", avatar: null },
  targetUser: null,
  item: {
    id: "sword",
    name: "Moon Sword",
    image: "/sword.webp",
    rarity: "EPIC",
    itemType: "WEAPON",
    weaponType: "SWORD",
    slot: "HAND",
    canStack: false,
    maxDurability: 80,
  },
  userItem: {
    level: 12,
    durability: 20,
    fortification: { a: { type: "damage", level: 2, failures: 0 } },
    imbuements: [
      { craftingFinishedAt: null, item: { name: "Wind Crystal" } },
      {
        craftingFinishedAt: new Date(Date.now() + 60_000),
        item: { name: "Unfinished Crystal" },
      },
    ],
  },
  ...overrides,
});

const tile = (
  listing: object,
  browseTab: "AUCTION" | "DIRECT" | "MY_BIDS" = "AUCTION",
) => {
  lots = [listing];
  render(
    <AppRouterContext.Provider value={{} as never}>
      <AuctionListing browseTab={browseTab} selectedStatus="ACTIVE" />
    </AppRouterContext.Provider>,
  );
  const text = screen.getByRole("listitem").textContent;
  cleanup();
  return text;
};

it("tells on the tile which copy is sold, for how much and by whom", () => {
  const text = tile(lot());
  for (const part of [
    "Moon Sword",
    "Epic sword",
    "Lv 12",
    "25% durability",
    "1 imbuement, fortified",
    "Current price 1,200 ryo",
    "Buyout 5,000 ryo",
    "From Aiko",
    "Ends in ",
  ])
    expect(text).toContain(part);
  expect(text).not.toContain("Bidders:");
  expect(text).not.toContain(" each");
  expect(tile(lot({ buyoutPrice: null }))).not.toContain("Buyout");
});

it("shows a stack's size and the price of one", () => {
  const { item } = lot();
  const text = tile(
    lot({
      quantity: 4,
      buyoutPrice: 2000,
      item: { ...item, itemType: "MATERIAL", slot: "NONE", canStack: true },
    }),
  );
  // The size stands on the art, before the name.
  expect(text).toMatch(/^×4/);
  expect(text?.match(/×4/g)).toHaveLength(1);
  expect(text).toContain("300 ryo each");
  expect(text).toContain("500 ryo each");
  expect(text).not.toContain("Lv ");
});

it("names no level for a thing without effects", () => {
  const { item } = lot();
  const text = tile(lot({ item: { ...item, itemType: "OTHER", effects: [] } }));
  expect(text).toContain("Epic other");
  expect(text).not.toContain("Lv ");
});

it("claims no level or wear for a lot that has ended", () => {
  const text = tile(lot({ status: "SOLD" }));
  expect(text).toContain("Sold");
  for (const part of ["Lv ", "durability", "imbuement", "Ends in"])
    expect(text).not.toContain(part);
});

it("names the chosen buyer, the level band and how the viewer's bid stands", () => {
  expect(
    tile(lot({ listingType: "DIRECT", targetUser: { username: "Ren" } }), "DIRECT"),
  ).toContain("Offered to Ren");
  expect(tile(lot({ bidderMinLevel: 20, bidderMaxLevel: 40 }))).toContain(
    "Bidders: levels 20–40",
  );
  expect(tile(lot({ bids: [{ bidderId: "viewer" }] }), "MY_BIDS")).toContain("Winning");
  expect(tile(lot({ bids: [{ bidderId: "other" }] }), "MY_BIDS")).toContain("Outbid");
});

const browse = (
  browseTab: "AUCTION" | "MINE" = "AUCTION",
  selectedStatus: "ACTIVE" | "SOLD" = "ACTIVE",
) =>
  render(
    <AppRouterContext.Provider value={{} as never}>
      <AuctionListing browseTab={browseTab} selectedStatus={selectedStatus} />
    </AppRouterContext.Provider>,
  );
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

it("searches by the type, rarities and order picked in the filter window", async () => {
  lots = [lot()];
  browse();
  expect(search).toMatchObject({ sort: "NEWEST" });
  expect(search.itemType).toBeUndefined();
  expect(search.rarities).toBeUndefined();

  press("Filter and sort");
  press("Weapons");
  // Picked in any order, the same rarities are the same search.
  press("Legendary");
  press("Epic");
  press("Lowest price");
  expect(search).toMatchObject({
    itemType: "WEAPON",
    rarities: ["EPIC", "LEGENDARY"],
    sort: "LOWEST_PRICE",
  });
  press("Show 1 lot");
  await flushRadixFocus();
  expect(document.activeElement).toBe(
    screen.getByRole("button", { name: "Filter and sort" }),
  );

  // A chip that goes away hands the focus on instead of dropping it.
  for (const [chip, left] of [
    ["Remove filter Epic", ["LEGENDARY"]],
    ["Remove filter Weapons", ["LEGENDARY"]],
    ["Clear filters", undefined],
  ] as const) {
    screen.getByRole("button", { name: chip }).focus();
    press(chip);
    expect(search.rarities).toEqual(left);
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Filter and sort" }),
    );
  }
  expect(search.itemType).toBeUndefined();
  expect(search.rarities).toBeUndefined();
  // The order is no filter, so it stays.
  expect(search.sort).toBe("LOWEST_PRICE");
});

it("remembers the choice on the next visit", () => {
  browse();
  press("Filter and sort");
  press("Armor");
  press("Rare");
  press("Ending soon");
  cleanup();
  search = {};
  browse("MINE");
  expect(search).toMatchObject({
    onlyMine: true,
    itemType: "ARMOR",
    rarities: ["RARE"],
    sort: "ENDING_SOON",
  });
  expect(screen.getByRole("button", { name: "Remove filter Armor" })).toBeTruthy();
});

it("ignores a remembered choice the auction house does not offer", () => {
  for (const stored of [
    { sort: "RANDOM", itemType: "SPOON", rarities: ["MYTHIC", "EPIC"] },
    { rarities: "EPIC" },
    null,
  ]) {
    localStorage.setItem(STORED_FILTERS, JSON.stringify(stored));
    browse();
    expect(search.sort).toBe("NEWEST");
    expect(search.itemType).toBeUndefined();
    expect(search.rarities).toEqual(
      Array.isArray(stored?.rarities) ? ["EPIC"] : undefined,
    );
    cleanup();
  }
});

it("offers no order for ended lots", () => {
  localStorage.setItem(STORED_FILTERS, JSON.stringify({ sort: "LOWEST_PRICE" }));
  browse("AUCTION", "SOLD");
  expect(search.sort).toBeUndefined();
  press("Filter and sort");
  expect(screen.queryByText("Sort by")).toBeNull();
  expect(screen.getByRole("button", { name: "Weapons" })).toBeTruthy();
});

it("blames all that narrows the list for an empty result", async () => {
  localStorage.setItem(STORED_FILTERS, JSON.stringify({ rarities: ["EPIC"] }));
  browse("MINE");
  expect(screen.getByText("No lots match your filters")).toBeTruthy();
  expect(screen.getByText(/rarity, or clear the filters/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Search catalog"), {
    target: { value: "Moon" },
  });
  expect(await screen.findByText(/rarity, or clear the search/)).toBeTruthy();
});

it("shows a lot once when it moves to a later page between reads", () => {
  lots = [lot(), lot({ currentPrice: 1500 })];
  browse();
  expect(screen.getAllByRole("listitem")).toHaveLength(1);
  expect(screen.getByRole("listitem").textContent).toContain("1,500 ryo");
});

it("reads the lots again after a bid when their price sets the order", () => {
  let patched: object | undefined;
  vi.spyOn(details, "AuctionDetailsDialog").mockImplementation(({ search }) => {
    patched = search;
    return null;
  });
  lots = [lot()];
  for (const sort of ["NEWEST", "LOWEST_PRICE"]) {
    localStorage.setItem(STORED_FILTERS, JSON.stringify({ sort }));
    browse();
    fireEvent.click(within(screen.getByRole("listitem")).getByRole("button"));
    // A bid patches the search the dialog is given and reads every other one again.
    expect(patched).toEqual(sort === "NEWEST" ? search : undefined);
    cleanup();
  }
});
