import { beforeEach, expect, it } from "bun:test";
import { auctionBid, auctionListing, item, userData, userItem } from "@/drizzle/schema";
import { auctionRouter } from "@/server/api/routers/auction";
import { insertItems, insertUserItems, insertUsers } from "../../../../setup/factories";
import {
  callerFor,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../../setup/testDatabase";

/** The listing browser's price bounds are inclusive on both ends. */
describeWithDatabase("auction listing price filters", () => {
  beforeEach(async () => {
    await resetTables(auctionBid, auctionListing, userItem, item, userData);
    await insertUsers([
      { userId: "seller", level: 50 },
      { userId: "browser", level: 50 },
    ]);
    await insertItems([{ id: "lot", name: "Auction lot", canBeTraded: true }]);
    await insertUserItems(
      ["cheap", "middle", "dear"].map((id) => ({
        id: `${id}-instance`,
        itemId: "lot",
        userId: "seller",
        isInAuction: true,
      })),
    );
    await (await getTestDatabase()).insert(auctionListing).values(
      [
        ["cheap", 10],
        ["middle", 50],
        ["dear", 90],
      ].map(([id, price]) => ({
        id: id as string,
        sellerId: "seller",
        userItemId: `${id}-instance`,
        itemId: "lot",
        quantity: 1,
        listingType: "AUCTION" as const,
        startingPrice: price as number,
        currentPrice: price as number,
        expiresAt: new Date(Date.now() + 3_600_000),
      })),
    );
  });

  const listed = async (bounds: { minPrice?: number; maxPrice?: number }) =>
    (
      await (
        await callerFor(auctionRouter, "browser")
      ).getAuctionListings({ limit: 10, ...bounds })
    ).data
      .map((listing) => listing.id)
      .sort();

  it("keeps listings priced at or between the bounds", async () => {
    expect(await listed({ maxPrice: 50 })).toEqual(["cheap", "middle"]);
    expect(await listed({ minPrice: 50 })).toEqual(["dear", "middle"]);
    expect(await listed({ minPrice: 20, maxPrice: 80 })).toEqual(["middle"]);
  });
});

/** Lots can be narrowed by what is sold and put in order; paging walks that order once. */
describeWithDatabase("auction listing item filters and orders", () => {
  const hour = 3_600_000;
  const now = Date.now();

  beforeEach(async () => {
    await resetTables(auctionBid, auctionListing, userItem, item, userData);
    await insertUsers([
      { userId: "seller", level: 50 },
      { userId: "browser", level: 50 },
    ]);
    await insertItems([
      { id: "sword", itemType: "WEAPON", rarity: "EPIC", canBeTraded: true },
      { id: "club", itemType: "WEAPON", rarity: "COMMON", canBeTraded: true },
      { id: "ore", itemType: "MATERIAL", rarity: "RARE", canBeTraded: true },
      { id: "potion", itemType: "CONSUMABLE", slot: "ITEM", canBeTraded: true },
      { id: "shuriken", itemType: "WEAPON", slot: "THROWN", canBeTraded: true },
      { id: "keystone", itemType: "KEYSTONE", slot: "KEYSTONE", canBeTraded: true },
      { id: "trinket", itemType: "OTHER", canBeTraded: true },
      {
        id: "charm",
        itemType: "OTHER",
        effects: [{ type: "heal" }] as never,
        canBeTraded: true,
      },
      {
        id: "fertilizer",
        itemType: "OTHER",
        effects: [{ type: "heal" }] as never,
        isFarmFertilizer: true,
        canBeTraded: true,
      },
    ]);
  });

  /** One lot per entry; IDs and insertion follow no order the tests ask for. */
  const list = async (
    lots: {
      id: string;
      itemId: string;
      price?: number;
      hoursLeft?: number;
      hoursOld?: number;
      level?: number;
      status?: "ACTIVE" | "SOLD";
    }[],
  ) => {
    await insertUserItems(
      lots.map((lot) => ({
        id: `${lot.id}-instance`,
        itemId: lot.itemId,
        userId: "seller",
        level: lot.level ?? 1,
        isInAuction: true,
      })),
    );
    await (await getTestDatabase()).insert(auctionListing).values(
      lots.map((lot) => ({
        id: lot.id,
        sellerId: "seller",
        userItemId: `${lot.id}-instance`,
        itemId: lot.itemId,
        quantity: 1,
        listingType: "AUCTION" as const,
        startingPrice: 1,
        currentPrice: lot.price ?? 10,
        expiresAt: new Date(now + (lot.hoursLeft ?? 10) * hour),
        createdAt: new Date(now - (lot.hoursOld ?? 1) * hour),
        status: lot.status ?? ("ACTIVE" as const),
      })),
    );
  };

  const browse = async (
    input: Omit<Parameters<Caller["getAuctionListings"]>[0], "limit"> & {
      limit?: number;
    },
  ) => (await callerFor(auctionRouter, "browser")).getAuctionListings(input);
  const listed = async (input: Parameters<typeof browse>[0]) =>
    (await browse(input)).data.map((listing) => listing.id);

  it("lists one item type and any of the chosen rarities", async () => {
    await list([
      { id: "sword-lot", itemId: "sword" },
      { id: "club-lot", itemId: "club" },
      { id: "ore-lot", itemId: "ore" },
    ]);
    const sorted = async (input: Parameters<typeof browse>[0]) =>
      (await listed(input)).sort();
    expect(await sorted({ itemType: "WEAPON" })).toEqual(["club-lot", "sword-lot"]);
    expect(await sorted({ rarities: ["EPIC", "RARE"] })).toEqual([
      "ore-lot",
      "sword-lot",
    ]);
    expect(await sorted({ itemType: "WEAPON", rarities: ["EPIC", "RARE"] })).toEqual([
      "sword-lot",
    ]);
    expect(await sorted({ rarities: [] })).toHaveLength(3);
  });

  it("refuses item types, rarities and orders the game does not have", async () => {
    for (const input of [
      { itemType: "SPOON" },
      { rarities: ["MYTHIC"] },
      { rarities: Array(5).fill("EPIC") },
      { sort: "RANDOM" },
    ])
      await expect(browse(input as never)).rejects.toThrow();
  });

  it("puts lots in the chosen order", async () => {
    await list([
      { id: "b", itemId: "sword", price: 30, hoursLeft: 5, hoursOld: 1, level: 9 },
      { id: "c", itemId: "club", price: 10, hoursLeft: 9, hoursOld: 3, level: 20 },
      { id: "a", itemId: "sword", price: 20, hoursLeft: 1, hoursOld: 2, level: 100 },
    ]);
    expect(await listed({ sort: "NEWEST" })).toEqual(["b", "a", "c"]);
    expect(await listed({ sort: "ENDING_SOON" })).toEqual(["a", "b", "c"]);
    expect(await listed({ sort: "LOWEST_PRICE" })).toEqual(["c", "a", "b"]);
    expect(await listed({ sort: "HIGHEST_LEVEL" })).toEqual(["a", "c", "b"]);
    expect(await listed({})).toEqual(["c", "b", "a"]);
  });

  it("counts no level for lots whose level the game never shows", async () => {
    await list([
      { id: "d-potion", itemId: "potion", level: 25 },
      { id: "c-shuriken", itemId: "shuriken", level: 20 },
      { id: "b-keystone", itemId: "keystone", level: 15 },
      { id: "a-sword", itemId: "sword", level: 2 },
      { id: "g-charm", itemId: "charm", level: 10 },
      { id: "f-trinket", itemId: "trinket", level: 40 },
      { id: "e-fertilizer", itemId: "fertilizer", level: 30 },
    ]);
    expect(await listed({ sort: "HIGHEST_LEVEL" })).toEqual([
      "b-keystone",
      "g-charm",
      "a-sword",
      "f-trinket",
      "e-fertilizer",
      "d-potion",
      "c-shuriken",
    ]);
  });

  it("lists ended lots by their end whatever the order asked for", async () => {
    await list([
      { id: "earlier", itemId: "sword", status: "SOLD", hoursLeft: -5, level: 50 },
      { id: "later", itemId: "sword", status: "SOLD", hoursLeft: -1, level: 1 },
    ]);
    expect(await listed({ status: "SOLD", sort: "HIGHEST_LEVEL" })).toEqual([
      "later",
      "earlier",
    ]);
  });

  it("shows every lot once across pages when all of them tie", async () => {
    const ids = ["d", "a", "g", "c", "f", "b", "e"];
    await list(ids.map((id) => ({ id, itemId: "ore" })));
    const ascending = [...ids].sort();
    const descending = [...ascending].reverse();
    for (const [sort, expected] of [
      ["ENDING_SOON", ascending],
      ["LOWEST_PRICE", ascending],
      ["NEWEST", descending],
      ["HIGHEST_LEVEL", descending],
      [undefined, descending],
    ] as [Order, string[]][]) {
      const seen: string[] = [];
      let cursor: number | null = 0;
      while (cursor !== null) {
        const page: Awaited<ReturnType<typeof browse>> = await browse({
          sort,
          cursor,
          limit: 3,
        });
        seen.push(...page.data.map((listing) => listing.id));
        cursor = page.nextCursor;
      }
      expect(seen).toEqual(expected);
    }
  });
});

type Caller = ReturnType<typeof auctionRouter.createCaller>;
type Order = Parameters<Caller["getAuctionListings"]>[0]["sort"];
