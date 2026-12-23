import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import { KESSEN_ACADEMY_GRADUATION_PACK_ID } from "@/drizzle/constants";
import * as pagination from "@/libs/pagination";
import { AuctionOffers, NewOfferDialog } from "@/screens/auctionhouse/Offers";
import { ChosenStack, deliveryBlockReason } from "@/screens/auctionhouse/TradeItems";
import { DEFAULT_CARD_DATA } from "@/validators/itemCard";
import {
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../../setup/browserGlobals";
import { mockUserContextValue } from "../../setup/userContext";

const sword = (name: string, power: number, fields: object = {}) => ({
  id: name,
  name,
  image: null,
  description: `The story of ${name}.`,
  rarity: "EPIC",
  itemType: "WEAPON",
  weaponType: "SWORD",
  slot: "HAND",
  target: "OPPONENT",
  method: "SINGLE",
  battleUsageType: "BOTH",
  range: 2,
  cooldown: 1,
  chakraCost: 0,
  staminaCost: 0,
  healthCost: 0,
  actionCostPerc: 40,
  chakraCostReducePerLvl: 0,
  staminaCostReducePerLvl: 0,
  healthCostReducePerLvl: 0,
  xpToLevel: 0,
  requiredLevel: 1,
  canBeImbued: true,
  maxImbueNumber: 0,
  maxDurability: 80,
  stackSize: 1,
  canStack: false,
  canBeTraded: true,
  effects: [{ type: "damage", power, calculation: "formula" }],
  ...fields,
});

const ore = sword("Iron Ore", 0, {
  itemType: "MATERIAL",
  weaponType: "NONE",
  slot: "ITEM",
  rarity: "COMMON",
  canStack: true,
  effects: [],
});

const stack = (id: string, item: ReturnType<typeof sword>, fields: object = {}) => ({
  id,
  itemId: item.id,
  item,
  quantity: 1,
  level: 1,
  experience: 0,
  durability: 80,
  fortification: null,
  equipped: "NONE",
  storedAtHome: false,
  isInAuction: false,
  craftingFinishedAt: null,
  imbuements: [],
  ...fields,
});

const moonSword = sword("Moon Sword", 30);
const offer = (fields: object = {}) => ({
  id: "offer",
  ownerId: "owner",
  owner: { userId: "owner", username: "Kaede" },
  offerType: "TRADE",
  status: "ACTIVE",
  requestedItemId: ore.id,
  requestedItem: ore,
  requestedQuantity: 5,
  offeredQuantity: 1,
  offeredItem: moonSword,
  offeredUserItem: stack("moon", moonSword, { level: 4, durability: 40 }),
  ryo: 0,
  ...fields,
});

let inventory: object[];
let offers: object[];
let accept: ReturnType<typeof vi.fn>;

beforeEach(() => {
  installBrowserGlobals({ resizeObserver: true, scrollIntoView: true });
  vi.spyOn(pagination, "useInfinitePagination").mockImplementation(() => undefined);
  mockUserContextValue({ data: { userId: "viewer", level: 50 } });
  accept = vi.fn();
  inventory = [];
  offers = [offer()];
  const mutation = { useMutation: () => ({ mutate: vi.fn(), isPending: false }) };
  const names = { getAllNames: { useQuery: () => ({ data: [] }) } };
  Object.assign(vi.spyOn(client, "api" as never), {
    bloodline: names,
    skillTree: names,
    kessen: {
      getCatalog: { useQuery: () => ({ data: undefined }) },
    },
    item: {
      ...names,
      getUserItems: { useQuery: () => ({ data: inventory, isPending: false }) },
      getUserItemsWithVariants: {
        useQuery: (_input: unknown, options: { enabled: boolean }) => ({
          data: options.enabled
            ? [stack("worn", sword("Old Sword", 10), { equipped: "HAND_1" })]
            : undefined,
        }),
      },
    },
    auction: {
      getAuctionOfferItems: {
        useQuery: () => ({
          isPending: false,
          data: Array.from({ length: 130 }, (_, index) => ({
            id: `material-${index}`,
            name: `Material ${index}`,
            image: null,
            itemType: "MATERIAL",
            canStack: true,
            auctionMinPrice: null,
            auctionMaxPrice: null,
          })),
        }),
      },
      getAuctionOffers: {
        useInfiniteQuery: () => ({
          isLoading: false,
          data: { pages: [{ data: offers }] },
        }),
      },
      createAuctionOffer: mutation,
      cancelAuctionOffer: mutation,
      acceptAuctionOffer: {
        useMutation: () => ({ mutate: accept, isPending: false }),
      },
    },
    useUtils: () => ({ item: { getUserItems: { invalidate: vi.fn() } } }),
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

const showOffers = (offerType: "REQUEST" | "TRADE" = "TRADE") =>
  render(<AuctionOffers offerType={offerType} status="ACTIVE" />);

/** Opens the window of the offered side's tile. */
const openOffered = (name: string) => {
  const tiles = screen.getAllByRole("button", { name: new RegExp(name) });
  fireEvent.click(tiles[tiles.length - 1] as HTMLElement);
  return within(screen.getByRole("dialog", { name }));
};

it("shows both sides of a trade with quantity, level and durability", () => {
  showOffers();
  const [wanted, offered] = screen.getAllByRole("definition");
  for (const text of ["Iron Ore", "×5"]) expect(wanted?.textContent).toContain(text);
  expect(wanted?.textContent).not.toContain("Lv");
  for (const text of ["Moon Sword", "Epic", "Lv 4", "50% durability"])
    expect(offered?.textContent).toContain(text);
});

it("names no level for a thing without effects, wanted or offered", () => {
  const scroll = sword("Old Scroll", 0, {
    itemType: "OTHER",
    slot: "NONE",
    effects: [],
  });
  offers = [
    offer({
      requestedItem: scroll,
      offeredItem: scroll,
      offeredUserItem: stack("scroll", scroll),
    }),
  ];
  showOffers();
  for (const side of screen.getAllByRole("definition"))
    expect(side.textContent).not.toMatch(/Lv|any level/);
  fireEvent.click(
    screen.getAllByRole("button", { name: /Old Scroll/ })[1] as HTMLElement,
  );
  const details = screen.getByRole("dialog", { name: "Old Scroll" });
  expect(details.textContent).not.toMatch(/Lv|Battle type|Durability/);
});

it("asks for any level only on the wanted side", () => {
  offers = [offer({ requestedItemId: moonSword.id, requestedItem: moonSword })];
  showOffers();
  const [wanted, offered] = screen.getAllByRole("definition");
  expect(wanted?.textContent).toContain("Sword, any level");
  expect(offered?.textContent).not.toContain("any level");
});

it("does not claim to know the copy of a trade that has ended", () => {
  const changed = { level: 9, durability: 7, imbuements: [{ item: moonSword }] };
  for (const offeredUserItem of [null, stack("moon", moonSword, changed)]) {
    offers = [offer({ status: "SOLD", offeredUserItem })];
    showOffers();
    const offered = screen.getAllByRole("definition")[1];
    expect(offered?.textContent).toContain("Moon Sword");
    expect(offered?.textContent).not.toMatch(/Lv|level|durability|imbuement/);
    const details = openOffered("Moon Sword");
    expect(
      details.getByText(/^The level and wear this copy had are no longer known/),
    ).toBeTruthy();
    expect(details.queryByText(/^Lv|^7 \/ 80|^Imbued with/)).toBeNull();
    cleanup();
  }
});

it("speaks only of what an ended trade's item can have", () => {
  const shuriken = sword("Shuriken", 5, { slot: "THROWN" });
  offers = [offer({ status: "SOLD", offeredItem: shuriken, offeredUserItem: null })];
  showOffers();
  expect(
    openOffered("Shuriken").getByText(/^The wear this copy had is no longer known/),
  ).toBeTruthy();
  cleanup();
  offers = [offer({ status: "SOLD", offeredItem: ore, offeredUserItem: null })];
  showOffers();
  expect(openOffered("Iron Ore").queryByText(/no longer known/)).toBeNull();
});

it("says that any copy of the wanted item will do", () => {
  const openWanted = (item: ReturnType<typeof sword>) => {
    cleanup();
    offers = [offer({ requestedItemId: item.id, requestedItem: item })];
    showOffers();
    const [wanted] = screen.getAllByRole("definition");
    fireEvent.click(within(wanted as HTMLElement).getByRole("button"));
    return within(screen.getByRole("dialog", { name: item.name }));
  };
  expect(
    openWanted(sword("Sun Sword", 20)).getByText(/^Any level and wear will do/),
  ).toBeTruthy();
  const shuriken = sword("Shuriken", 5, { slot: "THROWN" });
  expect(openWanted(shuriken).getByText(/^Any wear will do/)).toBeTruthy();
  expect(openWanted(ore).queryByText(/will do/)).toBeNull();
});

it("shows a chosen card's own stats", () => {
  const card = sword("Fire Card", 0, {
    itemType: "CARD",
    slot: "NONE",
    effects: [],
    cardData: DEFAULT_CARD_DATA,
  });
  render(<ChosenStack stack={stack("card", card) as never} reason={null} />);
  fireEvent.click(screen.getByRole("button", { name: /Fire Card/ }));
  expect(screen.getByText("Provision")).toBeTruthy();
});

it("tells what a good is for wherever a trade describes it", async () => {
  const seed = sword("Rice Seed", 0, {
    itemType: "MATERIAL",
    weaponType: "NONE",
    slot: "NONE",
    effects: [],
    isFarmSeed: true,
    farmGrowTimeSeconds: 7200,
    farmMinLevel: 3,
  });
  const seeds = stack("seeds", seed);
  offers = [offer({ offeredItem: seed, offeredUserItem: seeds })];
  showOffers();
  const details = openOffered("Rice Seed");
  expect(details.getByText("Plant it on your farm.")).toBeTruthy();
  expect(details.getByText("Farming level")).toBeTruthy();
  expect(details.getAllByText("Tradeable")).toHaveLength(1);
  expect(details.getByText("The story of Rice Seed.")).toBeTruthy();
  fireEvent.click(details.getByRole("button", { name: "Close" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  fireEvent.click(screen.getByRole("button", { name: "Review & accept" }));
  expect(screen.getByText("Plant it on your farm.")).toBeTruthy();
  cleanup();

  inventory = [seeds];
  render(<NewOfferDialog offerType="TRADE" onCreated={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "New trade" }));
  fireEvent.click(screen.getByRole("combobox", { name: "Choose offered item" }));
  fireEvent.click(await screen.findByRole("option"));
  fireEvent.click(screen.getByRole("button", { name: /Rice Seed.*Show details/ }));
  expect(screen.getByText("Plant it on your farm.")).toBeTruthy();
});

it("shows a card pack's guarantees in place of battle facts", () => {
  const pack = sword("Card Pack", 0, {
    id: KESSEN_ACADEMY_GRADUATION_PACK_ID,
    itemType: "CONSUMABLE",
    weaponType: "NONE",
    slot: "NONE",
    effects: [],
  });
  offers = [offer({ offeredItem: pack, offeredUserItem: stack("pack", pack) })];
  showOffers();
  const details = openOffered("Card Pack");
  expect(details.getByText("Pity")).toBeTruthy();
  expect(details.queryByText(/Battle type|Durability/)).toBeNull();
  expect(details.getByText("The story of Card Pack.")).toBeTruthy();
});

it("never rounds the price of one item to nothing", () => {
  const request = { offerType: "REQUEST", offeredItem: null, offeredUserItem: null };
  const each = (ryo: number, requestedQuantity: number) => {
    offers = [offer({ ...request, ryo, requestedQuantity })];
    showOffers("REQUEST");
    const text = screen.getAllByRole("definition")[1]?.textContent;
    cleanup();
    return text;
  };
  expect(each(1, 2500)).toContain("0.0004 ryo each");
  expect(each(1, 9_999)).toContain("0.0001 ryo each");
});

it("names the price of one item of a request", () => {
  offers = [
    offer({
      offerType: "REQUEST",
      ryo: 1500,
      offeredItem: null,
      offeredUserItem: null,
    }),
  ];
  showOffers("REQUEST");
  const payment = screen.getAllByRole("definition")[1];
  expect(payment?.textContent).toContain("1,500 ryo");
  expect(payment?.textContent).toContain("300 ryo each");
});

it("opens an offered item's details beside the worn one and returns the focus", async () => {
  showOffers();
  const tile = screen.getByRole("button", { name: /Moon Sword/ });
  fireEvent.click(tile);
  const details = within(screen.getByRole("dialog", { name: "Moon Sword" }));
  expect(details.getByRole("region", { name: "Compared with Old Sword" })).toBeTruthy();
  expect(details.getByText("40 / 80")).toBeTruthy();
  expect(details.getByText("The story of Moon Sword.")).toBeTruthy();
  fireEvent.click(details.getByRole("button", { name: "Close" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await waitFor(() => expect(document.activeElement).toBe(tile));
});

it("does not compare the viewer's own offer", () => {
  offers = [offer({ ownerId: "viewer" })];
  showOffers();
  fireEvent.click(screen.getByRole("button", { name: /Moon Sword/ }));
  expect(screen.queryByRole("region", { name: /Compared with/ })).toBeNull();
});

it("compares before accepting and delivers the chosen stack", async () => {
  inventory = [
    stack("few", ore, { quantity: 2 }),
    stack("enough", ore, { quantity: 9 }),
  ];
  showOffers();
  fireEvent.click(screen.getByRole("button", { name: "Review & accept" }));
  expect(screen.getByRole("region", { name: "Compared with Old Sword" })).toBeTruthy();
  fireEvent.click(screen.getByRole("combobox", { name: "Choose your item" }));
  const [usable, blocked] = await screen.findAllByRole("option");
  expect(usable?.textContent).toContain("×9");
  expect(blocked?.textContent).toContain("5 needed in one stack");
  expect(blocked?.textContent).toContain("Cannot be chosen");
  fireEvent.click(usable as HTMLElement);
  expect(
    screen.getByRole("combobox", { name: "Choose your item, chosen: Iron Ore" })
      .textContent,
  ).toBe("Iron Ore");
  fireEvent.click(screen.getByRole("button", { name: "Confirm trade" }));
  expect(accept).toHaveBeenCalledWith({ offerId: "offer", userItemId: "enough" });
});

const fortified = {
  effects: [{ type: "damage", power: 30, calculation: "formula", fortifyId: "edge" }],
};
const upgrade = { edge: { type: "damage", level: 3, failures: 0 } };

it("names the upgrades of a fortified copy before it is given away", async () => {
  const blade = sword("Iron Blade", 30, fortified);
  inventory = [
    stack("plain", blade),
    stack("upgraded", blade, { fortification: upgrade }),
  ];
  offers = [
    offer({ requestedItemId: blade.id, requestedItem: blade, requestedQuantity: 1 }),
  ];
  showOffers();
  fireEvent.click(screen.getByRole("button", { name: "Review & accept" }));
  fireEvent.click(screen.getByRole("combobox", { name: "Choose your item" }));
  const [plain, upgraded] = await screen.findAllByRole("option");
  expect(plain?.textContent).not.toContain("Fortified");
  expect(upgraded?.textContent).toContain("Fortified damage +3");
  fireEvent.click(upgraded as HTMLElement);
  expect(
    screen.getByRole("button", {
      name: /Iron Blade.*Fortified damage \+3.*Show details/,
    }),
  ).toBeTruthy();
});

it("names the upgrades of an offered copy on its tile", () => {
  const blade = sword("Moon Sword", 30, fortified);
  offers = [
    offer({
      offeredItem: blade,
      offeredUserItem: stack("moon", blade, { fortification: upgrade }),
    }),
  ];
  showOffers();
  expect(screen.getByRole("button", { name: /Moon Sword/ }).textContent).toContain(
    "Fortified damage +3",
  );
});

it("keeps a chosen stack in view with the reason once it cannot be delivered", async () => {
  inventory = [
    stack("first", ore, { quantity: 9 }),
    stack("second", ore, { quantity: 5 }),
  ];
  const { rerender } = showOffers();
  fireEvent.click(screen.getByRole("button", { name: "Review & accept" }));
  fireEvent.click(screen.getByRole("combobox", { name: "Choose your item" }));
  fireEvent.click((await screen.findAllByRole("option"))[0] as HTMLElement);
  inventory = [
    stack("first", ore, { quantity: 9, isInAuction: true }),
    stack("second", ore, { quantity: 5 }),
  ];
  // Another status prop only makes the page read the changed inventory.
  rerender(<AuctionOffers offerType="TRADE" status="SOLD" />);
  expect(
    screen.getByRole("button", { name: /Iron Ore.*Already listed or offered/ }),
  ).toBeTruthy();
  expect(screen.getByRole("button", { name: "Confirm trade" })).toHaveProperty(
    "disabled",
    true,
  );
});

it("says why none of the viewer's stacks can be delivered", () => {
  inventory = [
    stack("home", ore, { quantity: 9, storedAtHome: true }),
    stack("few", ore, { quantity: 2 }),
    stack("other", moonSword),
  ];
  showOffers();
  fireEvent.click(screen.getByRole("button", { name: "Review & accept" }));
  const rows = within(
    screen.getByRole("list", { name: "Your stacks of this item" }),
  ).getAllByRole("listitem");
  expect(rows.map((row) => row.textContent)).toEqual([
    expect.stringContaining("In Storage, take it out first"),
    expect.stringContaining("5 needed in one stack"),
  ]);
  expect(screen.queryByRole("button", { name: "Confirm trade" })).toBeNull();
});

it("gives the reason the server would refuse a delivery for", () => {
  const reason = (fields: object, item = ore) =>
    deliveryBlockReason(stack("a", item, { quantity: 5, ...fields }) as never, 5);
  const later = new Date(Date.now() + 60_000);
  expect(reason({})).toBeNull();
  expect(reason({ quantity: 6 })).toBeNull();
  expect(reason({ equipped: "HAND_1" })).toBe("Unequip it first");
  expect(reason({ isInAuction: true })).toBe("Already listed or offered");
  expect(reason({ craftingFinishedAt: later })).toBe("Still being crafted");
  expect(reason({ imbuements: [{ craftingFinishedAt: later }] })).toBe(
    "Still being imbued",
  );
  expect(reason({ quantity: 6, imbuements: [{ craftingFinishedAt: null }] })).toBe(
    "An imbued stack cannot be split",
  );
  expect(reason({}, { ...ore, canBeTraded: false })).toBe("Cannot be traded");
  expect(reason({}, { ...ore, itemType: "CARD" })).toBe(
    "Kessen cards trade through auctions",
  );
});

it("draws a part of the long catalogue and finds the rest by name", async () => {
  render(<NewOfferDialog offerType="REQUEST" onCreated={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "New request" }));
  fireEvent.click(screen.getByRole("combobox", { name: "Choose wanted item" }));
  expect(await screen.findAllByRole("option")).toHaveLength(100);
  expect(screen.getByText(/100 of 130 items shown/)).toBeTruthy();
  fireEvent.change(screen.getByPlaceholderText("Search items…"), {
    target: { value: "material 129" },
  });
  await waitFor(() => expect(screen.getAllByRole("option")).toHaveLength(1));
  expect(screen.getByRole("option").textContent).toContain("Material 129");
});

it("shows an offered stack's details in the form, without an id", async () => {
  inventory = [stack("abcde12345", moonSword, { level: 4 })];
  render(<NewOfferDialog offerType="TRADE" onCreated={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "New trade" }));
  fireEvent.click(screen.getByRole("combobox", { name: "Choose offered item" }));
  fireEvent.click(await screen.findByRole("option"));
  fireEvent.click(screen.getByRole("button", { name: /Moon Sword.*Show details/ }));
  expect(screen.getByText("The story of Moon Sword.")).toBeTruthy();
  expect(document.body.textContent).not.toContain("12345");
});
