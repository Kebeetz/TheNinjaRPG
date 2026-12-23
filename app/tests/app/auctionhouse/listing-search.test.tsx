import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import * as client from "@/app/_trpc/client";
import {
  AUCTION_BIDDER_LEVEL_MAX,
  AUCTION_BIDDER_LEVEL_MIN,
} from "@/drizzle/constants";
import * as pagination from "@/libs/pagination";
import { AuctionListing } from "@/screens/auctionhouse/Listings";
import { mockUserContextValue } from "../../setup/userContext";

const listed = vi.fn();
let lots: object[];

beforeEach(() => {
  lots = [];
  listed.mockClear();
  listed.mockImplementation(() => ({
    data: { pages: [{ data: lots }] },
    isLoading: false,
    hasNextPage: false,
  }));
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

afterEach(() => {
  cleanup();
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
