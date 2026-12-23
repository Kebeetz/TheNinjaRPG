import { afterEach, beforeEach, expect, it, setSystemTime, vi } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import type { ReactNode } from "react";
import * as client from "@/app/_trpc/client";
import Occupations from "@/app/[shell]/occupation/page";
import {
  CRAFTING_REQUIRED_EXP,
  CRAFTING_TIMES_MINS,
  MAP_WAKE_ISLAND_SECTOR,
  OCCUPATION_SWITCH_DELAY_HOURS,
} from "@/drizzle/constants";
import * as AuctionBidCache from "@/hooks/useAuctionBidCacheUpdate";
import * as Catalog from "@/layout/CraftingCatalog";
import * as serviceLayout from "@/layout/CraftingServices";
import { imbuedItemRowId } from "@/layout/crafting/ImbuedItems";
import * as ItemDetails from "@/layout/ItemWithEffects";
import * as Modal from "@/layout/Modal";
import { calcItemRepairCost } from "@/libs/item";
import * as pagination from "@/libs/pagination";
import { AuctionDetailsDialog } from "@/screens/auctionhouse/ListingDetailsDialog";
import { AuctionOffers } from "@/screens/auctionhouse/Offers";
import { stubCraftingCache } from "../layout/helpers/craftingCatalog";
import { installBrowserGlobals, restoreBrowserGlobals } from "../setup/browserGlobals";
import { stopClocks, waitOutSecondPress } from "../setup/secondPress";
import { mockUserContextValue } from "../setup/userContext";

const procedure = {
  useQuery: () => ({ data: undefined, isPending: false }),
  useInfiniteQuery: () => ({ data: undefined, isPending: false }),
  useMutation: () => ({ mutate: vi.fn(), isPending: false }),
};
/** Router whose procedures are idle unless a test overrides them. */
const router = (overrides: object = {}) =>
  new Proxy(overrides, {
    get: (target, name) =>
      (target as Record<string | symbol, unknown>)[name] ?? procedure,
  });

const imbuedRow = {
  id: "sword-row",
  itemId: "sword",
  quantity: 1,
  durability: 10,
  level: 3,
  experience: 40,
  equipped: "NONE",
  isInAuction: false,
  item: {
    id: "sword",
    name: "Sword",
    image: "/sword.webp",
    itemType: "WEAPON",
    slot: "HAND",
    target: "OPPONENT",
    method: "SINGLE",
    battleUsageType: "BOTH",
    rarity: "COMMON",
    description: "",
    canBeImbued: true,
    maxDurability: 100,
    effects: [],
  },
  imbuements: [
    {
      id: "done",
      craftingFinishedAt: new Date(Date.now() - 60_000),
      item: { name: "Finished Crystal", image: "/a.webp", effects: [] },
    },
    {
      id: "busy",
      craftingFinishedAt: new Date(Date.now() + 60_000),
      item: { name: "Unfinished Crystal", image: "/b.webp", effects: [] },
    },
  ],
};

/** Install the tRPC stub with the auction procedures a surface reads. */
const stubApi = (
  auction: object = {},
  rows: object[] = [imbuedRow],
  occupation: object = {},
  item: object = {},
) =>
  Object.assign(vi.spyOn(client, "api" as never), {
    item: router({
      getUserItems: { useQuery: () => ({ data: rows, isPending: false }) },
      ...item,
    }),
    auction: router(auction),
    occupation: router(occupation),
    bloodline: router({ getAllNames: procedure }),
    skillTree: router({ getAllNames: procedure }),
    kessen: router(),
    profile: router(),
    useUtils: () => router(),
  });

const stubCraftingUser = (data: object = {}, timeDiff = 0) =>
  mockUserContextValue({
    data: {
      userId: "viewer",
      occupation: "CRAFTING",
      level: 1,
      bank: 0,
      reputationPoints: 0,
      money: 0,
      role: "USER",
      status: "AWAKE",
      ...data,
    },
    prepareUserUpdate: vi.fn(),
    updateUser: vi.fn(),
    timeDiff,
  } as never);

beforeEach(() => {
  // Keep relative fixture timestamps fresh after shared SQL setup.
  const now = Date.now();
  for (const imbuement of imbuedRow.imbuements) {
    imbuement.craftingFinishedAt = new Date(
      now + (imbuement.id === "done" ? -60_000 : 60_000),
    );
  }
  installBrowserGlobals({ resizeObserver: true });
  vi.spyOn(pagination, "useInfinitePagination").mockImplementation(() => undefined);
  stubCraftingCache();
  vi.spyOn(AuctionBidCache, "useAuctionBidCacheUpdate").mockReturnValue({
    prepareBidUpdate: vi.fn(),
    updateBid: vi.fn(async () => {}),
  } as never);
  stubCraftingUser();
  vi.spyOn(ItemDetails, "default").mockImplementation((({
    item,
  }: {
    item: { imbuements?: { name: string }[] };
  }) => (
    <p data-testid="imbuements">{item.imbuements?.map((entry) => entry.name).join()}</p>
  )) as never);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

const renderCrafting = () =>
  render(
    <AppRouterContext.Provider value={{} as never}>
      <Occupations />
    </AppRouterContext.Provider>,
  );

const expectOnlyFinishedCrystal = () =>
  expect(screen.getAllByTestId("imbuements")[0]?.textContent).toBe("Finished Crystal");

it("shows only finished imbuements on an auction listing", () => {
  stubApi({
    getAuctionListing: {
      useQuery: () => ({
        isLoading: false,
        data: {
          id: "listing",
          sellerId: "seller",
          status: "ACTIVE",
          listingType: "BUYOUT",
          currencyType: "MONEY",
          currentPrice: 10,
          expiresAt: new Date(Date.now() + 60_000),
          bids: [],
          seller: { userId: "seller", username: "Seller", avatar: "/seller.webp" },
          item: imbuedRow.item,
          quantity: 1,
          userItem: imbuedRow,
        },
      }),
    },
  });
  render(<AuctionDetailsDialog auctionId="listing" isOpen setIsOpen={vi.fn()} />);
  expectOnlyFinishedCrystal();
});

it("shows only finished imbuements on an offered item", () => {
  stubApi({
    getAuctionOffers: {
      useInfiniteQuery: () => ({
        isLoading: false,
        data: {
          pages: [
            {
              data: [
                {
                  id: "offer",
                  ownerId: "owner",
                  offerType: "TRADE",
                  status: "ACTIVE",
                  requestedQuantity: 1,
                  requestedItem: { name: "Ore", image: "/ore.webp" },
                  offeredQuantity: 1,
                  offeredUserItem: imbuedRow,
                  expiresAt: new Date(Date.now() + 60_000),
                  owner: { userId: "owner", username: "Owner", avatar: "/owner.webp" },
                },
              ],
            },
          ],
        },
      }),
    },
  });
  render(<AuctionOffers offerType="TRADE" status="ACTIVE" />);
  expectOnlyFinishedCrystal();
});

it("shows only finished imbuements on an item awaiting repair", () => {
  stubApi();
  renderCrafting();
  expect(screen.getByRole("heading", { name: "Crafting", level: 2 })).toBeTruthy();
  const repair = screen.getByRole("button", { name: "Repair Items" });
  expect(repair.getAttribute("aria-expanded")).toBe("true");
  const damaged = screen.getByRole("list", { name: "Damaged items" });
  fireEvent.click(within(damaged).getAllByRole("button")[0] as HTMLElement);
  const details = within(screen.getByRole("dialog"));
  expect(details.getByText("Imbued with Finished Crystal")).toBeTruthy();
  expect(details.queryByText(/Unfinished Crystal/)).toBeNull();
  fireEvent.click(details.getByRole("button", { name: "Close" }));

  fireEvent.click(repair);
  expect(repair.getAttribute("aria-expanded")).toBe("false");
  for (const name of ["Catalog / Queue", "Imbue"]) {
    expect(screen.getByRole("button", { name }).getAttribute("aria-expanded")).toBe(
      "true",
    );
  }
});

/** The crystals the manage list shows for the sword. */
const managedCrystals = () =>
  within(screen.getByRole("list", { name: "Crystals in Sword" }))
    .getAllByRole("listitem")
    .map((row) => row.querySelector("span.flex-1")?.textContent);

/** Render modals inline, with a proceed button, so a test can read and accept them. */
const stubModals = () =>
  vi.spyOn(Modal, "default").mockImplementation((({
    isOpen,
    title,
    proceed_label,
    onAccept,
    children,
  }: {
    isOpen: boolean;
    title: string;
    proceed_label?: string;
    onAccept?: () => void;
    children: ReactNode;
  }) =>
    isOpen ? (
      <section aria-label={title}>
        {children}
        <button
          type="button"
          onClick={() => onAccept?.()}
        >{`Confirm ${proceed_label}`}</button>
      </section>
    ) : null) as never);

/** A row with two finished imbuements and no craft running, so the imbue card is available. */
const settledRow = {
  ...imbuedRow,
  item: { ...imbuedRow.item, canBeImbued: true, maxImbueNumber: 3 },
  imbuements: [
    {
      id: "done",
      imbuementItemId: "a",
      craftingFinishedAt: null,
      item: { name: "Finished Crystal", image: "/a.webp", effects: [] },
    },
    {
      id: "second",
      imbuementItemId: "b",
      craftingFinishedAt: null,
      item: { name: "Second Crystal", image: "/b.webp", effects: [] },
    },
  ],
};

it("uses server time for personal work, queue timers and finished imbuements", () => {
  const now = Date.now();
  vi.spyOn(Date, "now").mockReturnValue(now);
  const craftingFinishedAt = new Date(now - 60_000);
  stubCraftingUser({}, 120_000);
  stubApi({}, [
    { ...imbuedRow, id: "crafting-row", craftingFinishedAt, imbuements: [] },
    {
      ...imbuedRow,
      imbuements: [
        { ...imbuedRow.imbuements[0], craftingFinishedAt: null },
        { ...imbuedRow.imbuements[1], craftingFinishedAt },
      ],
    },
  ]);
  renderCrafting();
  for (const label of ["Currently Crafting", "Currently Imbuing", "Ends in"]) {
    expect(screen.getByText(label).textContent).toContain("1 min, 0 secs");
  }
  expect(screen.queryByText("Finished!")).toBeNull();
  expect(managedCrystals()).toEqual(["Finished Crystal"]);
  const imbuing = within(screen.getByRole("region", { name: "Currently Imbuing" }));
  expect(imbuing.getByText("Adding Unfinished Crystal.")).toBeTruthy();
  expect(screen.queryByText(/Step 1 of 2/)).toBeNull();
});

it("refreshes the inventory when an imbuement finishes with Imbue closed", async () => {
  const invalidate = vi.fn();
  const trpc = stubApi({}, [
    {
      ...imbuedRow,
      imbuements: [
        { ...imbuedRow.imbuements[1], craftingFinishedAt: new Date(Date.now() + 750) },
      ],
    },
  ]);
  trpc.useUtils = () => ({ item: { getUserItems: { invalidate } } });
  renderCrafting();
  const imbue = screen.getByRole("button", { name: "Imbue" });
  fireEvent.click(imbue);
  expect(imbue.getAttribute("aria-expanded")).toBe("false");
  expect(imbue.textContent).toContain("Imbuing Sword");
  await waitFor(() => expect(invalidate).toHaveBeenCalledTimes(1), { timeout: 2000 });
});

it("enables Change Job when the cooldown expires without a refresh", async () => {
  stubApi({}, [settledRow], {});
  stubCraftingUser({
    rank: "CHUNIN",
    occupationSignupAt: new Date(
      Date.now() - OCCUPATION_SWITCH_DELAY_HOURS * 3_600_000 + 800,
    ),
  });
  stubModals();
  renderCrafting();
  const button = screen.getByRole("button", { name: "Change Job" });
  expect(screen.getByText(/Choose gathering, hunting or crafting/)).toBeTruthy();
  expect(button.getAttribute("aria-describedby")).toBe("job-switch-delay");
  expect(screen.getByText(/Change available in/)).toBeTruthy();
  expect(button.hasAttribute("disabled")).toBe(true);
  await waitFor(() => expect(button.hasAttribute("disabled")).toBe(false), {
    timeout: 3000,
  });
  expect(screen.queryByText(/Change available in/)).toBeNull();
});

it("lets content staff change jobs during the cooldown", () => {
  stubApi({}, [settledRow], {});
  stubCraftingUser({ role: "CONTENT", occupationSignupAt: new Date() });
  stubModals();
  renderCrafting();
  const button = screen.getByRole("button", { name: "Change Job" });
  expect(button.hasAttribute("disabled")).toBe(false);
  expect(screen.queryByText(/Change available in/)).toBeNull();
  expect(screen.getByText("No job change cooldown for content staff")).toBeTruthy();
  fireEvent.click(button);
  expect(
    screen.getByText(/As content staff you can switch jobs at any time/),
  ).toBeTruthy();
});

it("closes the job picker and reconciles the profile after a stale choice", async () => {
  const rejection = { success: false, message: "This is already your occupation." };
  const updateUser = vi.fn(async () => false);
  mockUserContextValue({
    data: { userId: "viewer", occupation: "CRAFTING", role: "USER", money: 0 },
    prepareUserUpdate: () => 3,
    updateUser,
    timeDiff: 0,
  });
  stubApi({}, [settledRow], {
    selectOccupation: {
      useMutation: ({
        onMutate,
        onSuccess,
      }: {
        onMutate: () => number;
        onSuccess: (...args: unknown[]) => void;
      }) => ({
        mutate: (input: unknown) => onSuccess(rejection, input, onMutate()),
        isPending: false,
      }),
    },
  });
  stubModals();
  renderCrafting();
  fireEvent.click(screen.getByRole("button", { name: "Change Job" }));
  fireEvent.click(screen.getByRole("button", { name: /Hunter/ }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm Change" }));
  const confirm = within(screen.getByRole("region", { name: "Change Occupation" }));
  fireEvent.click(confirm.getByRole("button", { name: "Confirm Change" }));
  expect(updateUser).toHaveBeenCalledWith(rejection, { revision: 3 });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

it("keeps confirmed bulk repair accessible below the occupation navigation immediately after a job change", () => {
  const mutate = vi.fn();
  stubApi(
    {},
    [settledRow],
    {},
    {
      repairAll: { useMutation: () => ({ mutate, isPending: false }) },
    },
  );
  stubCraftingUser({ occupationSignupAt: new Date(), money: 1e9 });
  stubModals();
  renderCrafting();
  expect(
    screen.getByRole("button", { name: "Change Job" }).hasAttribute("disabled"),
  ).toBe(true);
  expect(screen.getByText(/Change available in/).textContent).toMatch(
    /Change available in 2d 23h/,
  );
  const repair = screen.getByRole("button", { name: "Repair All" });
  expect(repair.closest("[data-content-box-inner]")).toBeTruthy();
  expect(
    screen
      .getByRole("button", { name: "Service Requests" })
      .closest("[data-content-box-header]"),
  ).toBeTruthy();
  fireEvent.click(repair);
  expect(mutate).not.toHaveBeenCalled();
  const dialog = within(screen.getByRole("region", { name: "Repair All Items" }));
  expect(dialog.getByText(/^Repair all 1 item for/)).toBeTruthy();
  fireEvent.click(dialog.getByRole("button", { name: "Confirm Repair All" }));
  expect(mutate).toHaveBeenCalledTimes(1);
});

it("drops a removed imbuement from the card before the inventory refreshes", async () => {
  const mutateAsync = vi.fn(async () => ({ success: true, message: "Removed" }));
  stubApi({}, [settledRow], {
    removeImbuement: { useMutation: () => ({ mutateAsync, isPending: false }) },
  });
  stubModals();
  renderCrafting();
  expect(managedCrystals()).toEqual(["Finished Crystal", "Second Crystal"]);
  fireEvent.click(screen.getByRole("button", { name: "Remove Finished Crystal" }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm Remove" }));
  await waitFor(() =>
    expect(mutateAsync).toHaveBeenCalledWith({ userItemImbuementId: "done" }),
  );
  await waitFor(() => expect(managedCrystals()).toEqual(["Second Crystal"]));
  // The details of the same item under the repairs follow.
  const damaged = within(screen.getByRole("list", { name: "Damaged items" }));
  fireEvent.click(damaged.getAllByRole("button")[0] as HTMLElement);
  const details = within(screen.getByRole("dialog", { name: "Sword" }));
  expect(details.getByText("Imbued with Second Crystal")).toBeTruthy();
  expect(details.queryByText("Imbued with Finished Crystal")).toBeNull();
});

const crystalRow = (id: string, item: object = {}, row: object = {}) => ({
  id: `${id}-row`,
  itemId: id,
  quantity: 1,
  durability: 0,
  isInAuction: false,
  storedAtHome: false,
  equipped: "NONE",
  imbuements: [],
  ...row,
  item: {
    id,
    name: `${id} crystal`,
    image: "/crystal.webp",
    itemType: "CRYSTAL",
    rarity: "COMMON",
    maxDurability: 0,
    effects: [{ type: "damage", power: 5, calculation: "formula" }],
    ...item,
  },
});

/** An imbuable item without crystals. */
const plainRow = (id: string, row: object = {}, item: object = {}) => ({
  ...settledRow,
  id: `${id}-row`,
  itemId: id,
  durability: 100,
  storedAtHome: false,
  imbuements: [],
  ...row,
  item: { ...settledRow.item, id, name: id, ...item },
});

const FORGEMASTER = { craftingExperience: 1e9 };

it("leaves a removed imbuement off the imbue confirmation of an item chosen earlier", async () => {
  const mutateAsync = vi.fn(async () => ({ success: true, message: "Removed" }));
  stubApi({}, [settledRow, crystalRow("Fresh")], {
    removeImbuement: { useMutation: () => ({ mutateAsync, isPending: false }) },
  });
  stubCraftingUser(FORGEMASTER);
  stubModals();
  renderCrafting();
  expect(screen.getAllByText("2 of 3 crystals")).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "Choose Sword" }));
  fireEvent.click(screen.getByRole("button", { name: "Remove Finished Crystal" }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm Remove" }));
  await waitFor(() => expect(managedCrystals()).toEqual(["Second Crystal"]));
  fireEvent.click(screen.getByRole("button", { name: "Imbue with Fresh crystal" }));
  const dialog = within(screen.getByRole("region", { name: "Imbue Item" }));
  expect(dialog.getByText("Already has Second Crystal")).toBeTruthy();
});

it("says up front why an item cannot be imbued and offers no button for it", () => {
  stubApi({}, [
    plainRow("Free"),
    plainRow("Worn", { equipped: "HAND_1" }),
    plainRow("Stored", { storedAtHome: true }),
    plainRow("Listed", { isInAuction: true }),
    plainRow("Full", { imbuements: settledRow.imbuements }, { maxImbueNumber: 2 }),
    crystalRow("Fresh"),
  ]);
  stubCraftingUser(FORGEMASTER);
  renderCrafting();
  expect(
    screen
      .getAllByRole("button", { name: /^Choose / })
      .map((button) => button.getAttribute("aria-label")),
  ).toEqual(["Choose Free"]);
  const blocked = within(
    screen.getByRole("list", { name: "Not possible right now" }),
  ).getAllByRole("listitem");
  expect(
    blocked.map((row) => row.querySelector(".text-destructive")?.textContent),
  ).toEqual([
    "Equipped: unequip it first",
    "In storage: take it out first",
    "Reserved for an auction or trade",
    "Full: it holds 2 crystals",
  ]);
});

it("shows the first blocked items and the rest on request", () => {
  stubApi({}, [
    ...["A", "B", "C", "D", "E", "F"].map((id) => plainRow(id, { equipped: "HAND_1" })),
    crystalRow("Fresh"),
  ]);
  stubCraftingUser(FORGEMASTER);
  renderCrafting();
  expect(
    screen.getByText("None of your items can take a crystal right now."),
  ).toBeTruthy();
  const rows = () =>
    within(screen.getByRole("list", { name: "Not possible right now" })).getAllByRole(
      "listitem",
    ).length;
  expect(rows()).toBe(4);
  fireEvent.click(screen.getByRole("button", { name: "Show 2 more" }));
  expect(rows()).toBe(6);
  fireEvent.click(screen.getByRole("button", { name: "Show fewer" }));
  expect(rows()).toBe(4);
});

it("imbues the chosen item with the chosen crystal and moves the focus along", async () => {
  const mutateAsync = vi.fn(async () => ({ success: true, message: "Started" }));
  stubApi(
    {},
    [
      plainRow("Blade"),
      crystalRow("Fresh"),
      crystalRow("Shield", { crystalTargetTypes: "ARMOR" }),
    ],
    { imbueItem: { useMutation: () => ({ mutateAsync, isPending: false }) } },
  );
  stubCraftingUser(FORGEMASTER);
  stubModals();
  renderCrafting();
  fireEvent.click(screen.getByRole("button", { name: "Choose Blade" }));
  expect(document.activeElement?.textContent).toBe("Step 2 of 2: choose a crystal");
  expect(screen.getByText("Damage 5")).toBeTruthy();
  expect(screen.getByText("Only fits items of the type Armor")).toBeTruthy();
  expect(
    screen.queryByRole("button", { name: "Imbue with Shield crystal" }),
  ).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: "Change item" }));
  expect(document.activeElement?.textContent).toBe("Step 1 of 2: choose an item");
  fireEvent.click(screen.getByRole("button", { name: "Choose Blade" }));
  fireEvent.click(screen.getByRole("button", { name: "Imbue with Fresh crystal" }));
  const dialog = within(screen.getByRole("region", { name: "Imbue Item" }));
  expect(
    dialog.getByText(
      new RegExp(`takes ${CRAFTING_TIMES_MINS.FORGEMASTER.COMMON} minutes`),
    ),
  ).toBeTruthy();
  expect(mutateAsync).not.toHaveBeenCalled();
  fireEvent.click(dialog.getByRole("button", { name: "Confirm Imbue Item" }));
  await waitFor(() =>
    expect(mutateAsync).toHaveBeenCalledWith({
      userItemId: "Blade-row",
      userCrystalItemId: "Fresh-row",
    }),
  );
  expect(
    await screen.findByText(/Blade is being imbued with Fresh crystal/),
  ).toBeTruthy();
});

it("names what stops all imbuing instead of offering items", () => {
  stubApi({}, [plainRow("Blade"), crystalRow("Fresh")]);
  // The crafting slot is not needed to imbue.
  stubCraftingUser({
    ...FORGEMASTER,
    serviceCraftUntil: new Date(Date.now() + 60_000),
    serviceRequests: [activeService("CRAFT")],
  });
  renderCrafting();
  expect(screen.queryByTestId("imbue-blocked-message")).toBeNull();
  expect(screen.getByRole("button", { name: "Choose Blade" })).toBeTruthy();
  cleanup();

  stubCraftingUser({ ...FORGEMASTER, serviceRequests: [activeService("IMBUE")] });
  renderCrafting();
  expect(screen.getByTestId("imbue-blocked-message").textContent).toContain(
    "when the service request finishes",
  );
  expect(screen.queryByRole("button", { name: "Choose Blade" })).toBeNull();
});

it("offers neither imbuing nor repairs while the player cannot act, and says why", () => {
  stubApi({}, [plainRow("Blade", { durability: 50 }), crystalRow("Fresh")]);
  const user = {
    ...FORGEMASTER,
    money: 1e9,
    status: "HOSPITALIZED",
    curHealth: 1,
    maxHealth: 100,
  };
  stubCraftingUser({ ...user, regenAt: new Date() });
  renderCrafting();
  expect(screen.getAllByText(/You are in the hospital/)).toHaveLength(2);
  expect(screen.queryByRole("button", { name: /^(Choose|Repair) Blade/ })).toBeNull();
  expect(
    screen.getByRole("button", { name: "Repair All" }).getAttribute("aria-disabled"),
  ).toBe("true");
  cleanup();

  // The server ends a finished stay by itself.
  stubCraftingUser({ ...user, regenAt: new Date(0) });
  renderCrafting();
  expect(screen.queryByText(/You are in the hospital/)).toBeNull();
  expect(screen.getByRole("button", { name: "Choose Blade" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Repair Blade" })).toBeTruthy();
});

it("lists reserved crystals with their reason when the player has no others", () => {
  stubApi({}, [plainRow("Blade"), crystalRow("Fresh", {}, { isInAuction: true })]);
  stubCraftingUser(FORGEMASTER);
  renderCrafting();
  expect(screen.queryByText(/You have no crystals/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Choose Blade" }));
  expect(
    within(
      screen.getByRole("list", { name: "Crystals you cannot use here" }),
    ).getByText("Reserved for an auction or trade"),
  ).toBeTruthy();
});

it("gives the confirmation's rows the side space they reach into", () => {
  stubApi({}, [plainRow("Blade"), crystalRow("Fresh")]);
  stubCraftingUser(FORGEMASTER);
  renderCrafting();
  fireEvent.click(screen.getByRole("button", { name: "Choose Blade" }));
  fireEvent.click(screen.getByRole("button", { name: "Imbue with Fresh crystal" }));
  const dialog = within(screen.getByRole("dialog", { name: "Imbue Item" }));
  const body = dialog.getByText("Blade").closest(".overflow-y-auto");
  expect(body?.className).toContain("px-[8px]");
});

it("does not take the second half of a double tap on a crystal as the confirmation", async () => {
  const mutateAsync = vi.fn(async () => ({ success: true, message: "Started" }));
  stubApi({}, [plainRow("Blade"), crystalRow("Fresh")], {
    imbueItem: { useMutation: () => ({ mutateAsync, isPending: false }) },
  });
  stubCraftingUser(FORGEMASTER);
  renderCrafting();
  fireEvent.click(screen.getByRole("button", { name: "Choose Blade" }));
  stopClocks();
  fireEvent.click(screen.getByRole("button", { name: "Imbue with Fresh crystal" }));
  const confirm = within(screen.getByRole("dialog", { name: "Imbue Item" })).getByRole(
    "button",
    { name: "Imbue Item" },
  );
  fireEvent.click(confirm);
  expect(mutateAsync).not.toHaveBeenCalled();
  waitOutSecondPress();
  fireEvent.click(confirm);
  await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(1));
});

it("does not take the second half of a double tap on Remove as the confirmation", async () => {
  const mutateAsync = vi.fn(async () => ({ success: true, message: "Removed" }));
  stubApi({}, [settledRow], {
    removeImbuement: { useMutation: () => ({ mutateAsync, isPending: false }) },
  });
  renderCrafting();
  stopClocks();
  fireEvent.click(screen.getByRole("button", { name: "Remove Finished Crystal" }));
  const confirm = within(
    screen.getByRole("dialog", { name: "Remove Imbuement" }),
  ).getByRole("button", { name: "Remove" });
  fireEvent.click(confirm);
  expect(mutateAsync).not.toHaveBeenCalled();
  waitOutSecondPress();
  fireEvent.click(confirm);
  await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(1));
});

/** The page over an inventory a test can change, with every imbue action succeeding. */
const renderInventory = (rows: object[], user: object = FORGEMASTER) => {
  let current = rows;
  const succeed = {
    useMutation: () => ({
      mutateAsync: async () => ({ success: true, message: "Done" }),
      isPending: false,
    }),
  };
  stubApi(
    {},
    [],
    { imbueItem: succeed, removeImbuement: succeed },
    { getUserItems: { useQuery: () => ({ data: current, isPending: false }) } },
  );
  stubCraftingUser(user);
  const page = () => (
    <AppRouterContext.Provider value={{} as never}>
      <Occupations />
    </AppRouterContext.Provider>
  );
  const { rerender } = render(page());
  return (next: object[]) => {
    current = next;
    rerender(page());
  };
};

/** Opens a confirmation and presses its button, past the moment that ignores a second tap. */
const confirmDialog = (opener: string, title: string, button: string) => {
  stopClocks();
  fireEvent.click(screen.getByRole("button", { name: opener }));
  waitOutSecondPress();
  fireEvent.click(
    within(screen.getByRole("dialog", { name: title })).getByRole("button", {
      name: button,
    }),
  );
};

const expectFocusOn = (heading: string) =>
  waitFor(() => {
    expect(document.activeElement?.tagName).toBe("H3");
    expect(document.activeElement?.textContent).toStartWith(heading);
  });

it("moves the focus to the started imbuement and on to the running one", async () => {
  const refresh = renderInventory([plainRow("Blade"), crystalRow("Fresh")]);
  fireEvent.click(screen.getByRole("button", { name: "Choose Blade" }));
  confirmDialog("Imbue with Fresh crystal", "Imbue Item", "Imbue Item");
  await expectFocusOn("Imbuement Started");
  const running = {
    ...imbuedRow.imbuements[1],
    imbuementItemId: "Fresh",
    craftingFinishedAt: new Date(Date.now() + 60_000),
  };
  refresh([plainRow("Blade", { imbuements: [running] })]);
  await expectFocusOn("Currently Imbuing");
  expect(screen.queryByText("Imbuement Started")).toBeNull();
});

it("keeps the focus at the item, or at the heading that remains, after a removal", async () => {
  renderInventory([settledRow, crystalRow("Fresh")]);
  confirmDialog("Remove Finished Crystal", "Remove Imbuement", "Remove");
  await waitFor(() =>
    expect(document.activeElement?.id).toBe(imbuedItemRowId(settledRow.id)),
  );
  confirmDialog("Remove Second Crystal", "Remove Imbuement", "Remove");
  await expectFocusOn("Imbue an item");
  expect(screen.queryByText("Manage imbuements")).toBeNull();
});

it("returns the focus to the button when a removal is cancelled", async () => {
  renderInventory([settledRow]);
  const opener = screen.getByRole("button", { name: "Remove Finished Crystal" });
  stopClocks();
  fireEvent.click(opener);
  waitOutSecondPress();
  fireEvent.click(
    within(screen.getByRole("dialog")).getAllByRole("button", {
      name: "Close",
    })[0] as HTMLElement,
  );
  await waitFor(() => expect(document.activeElement === opener).toBe(true));
});

it("does not reopen a confirmation that had to close", () => {
  const free = [plainRow("Blade"), plainRow("Bow"), crystalRow("Fresh")];
  const refresh = renderInventory(free);
  const confirmation = () => screen.queryByRole("dialog", { name: "Imbue Item" });
  const open = () => {
    fireEvent.click(screen.getByRole("button", { name: "Imbue with Fresh crystal" }));
    expect(confirmation()).toBeTruthy();
  };
  fireEvent.click(screen.getByRole("button", { name: "Choose Blade" }));

  // The crystal is reserved and free again.
  open();
  refresh([...free.slice(0, 2), crystalRow("Fresh", {}, { isInAuction: true })]);
  expect(confirmation()).toBeNull();
  refresh(free);
  expect(confirmation()).toBeNull();

  // Something stops all imbuing for a while.
  open();
  stubCraftingUser({ ...FORGEMASTER, sector: MAP_WAKE_ISLAND_SECTOR });
  refresh(free);
  expect(confirmation()).toBeNull();
  stubCraftingUser(FORGEMASTER);
  refresh(free);
  expect(confirmation()).toBeNull();

  // The chosen item is worn, and another is chosen.
  open();
  refresh([plainRow("Blade", { equipped: "HAND_1" }), ...free.slice(1)]);
  fireEvent.click(screen.getByRole("button", { name: "Choose Bow" }));
  expect(confirmation()).toBeNull();
});

it("ends the service notice by the server's clock", () => {
  vi.useFakeTimers();
  try {
    setSystemTime(new Date("2026-12-29T12:00:00.000Z"));
    // The player's clock is a minute ahead; the service ends in seven seconds.
    const timeDiff = 60_000;
    stubApi({}, [plainRow("Blade"), crystalRow("Fresh")]);
    const finishesAt = new Date(Date.now() - timeDiff + 7_000);
    stubCraftingUser(
      { ...FORGEMASTER, serviceRequests: [activeService("IMBUE", finishesAt)] },
      timeDiff,
    );
    renderCrafting();
    const notice = () => screen.queryByTestId("imbue-blocked-message");
    expect(notice()?.textContent).toContain("when the service request finishes");
    act(() => void vi.advanceTimersByTime(5_000));
    expect(notice()).toBeTruthy();
    act(() => void vi.advanceTimersByTime(5_000));
    expect(notice()).toBeNull();
    expect(screen.queryByText("Active service requests")).toBeNull();
    expect(screen.getByRole("button", { name: "Choose Blade" })).toBeTruthy();
  } finally {
    cleanup();
    setSystemTime();
    vi.useRealTimers();
  }
});

it("names no level for a damaged thing without effects", () => {
  stubApi({}, [plainRow("Scroll", { durability: 50 }, { itemType: "OTHER" })]);
  renderCrafting();
  const list = screen.getByRole("list", { name: "Damaged items" });
  expect(list.textContent).toContain("50 of 100 durability");
  expect(list.textContent).not.toContain("Lv");
  fireEvent.click(within(list).getAllByRole("button")[0] as HTMLElement);
  expect(screen.getByRole("dialog", { name: "Scroll" }).textContent).not.toContain(
    "Lv",
  );
});

it("offers no removal on worn gear and says why", () => {
  stubApi({}, [{ ...settledRow, equipped: "HAND_1" }]);
  stubCraftingUser(FORGEMASTER);
  renderCrafting();
  expect(managedCrystals()).toEqual(["Finished Crystal", "Second Crystal"]);
  expect(
    screen.getByText("Crystals cannot be removed now. Equipped: unequip it first"),
  ).toBeTruthy();
  expect(screen.queryByRole("button", { name: /^Remove / })).toBeNull();
});

it("repairs what the player can pay for and says what is missing for the rest", () => {
  const mutate = vi.fn();
  const cheap = plainRow("Cheap", { durability: 99 });
  const dear = plainRow("Dear", { durability: 1 }, { rarity: "LEGENDARY" });
  const cost = (row: object) => calcItemRepairCost(row as never);
  const money = cost(cheap);
  stubApi(
    {},
    [
      cheap,
      dear,
      plainRow("Stored", { durability: 1, storedAtHome: true }),
      plainRow("Listed", { durability: 1, isInAuction: true }),
      plainRow("Listed too", { durability: 1, isInAuction: true }),
    ],
    {},
    { repair: { useMutation: () => ({ mutate, isPending: false }) } },
  );
  stubCraftingUser({ money });
  renderCrafting();
  const rows = within(screen.getByRole("list", { name: "Damaged items" }));
  expect(rows.getAllByRole("listitem")).toHaveLength(2);
  expect(rows.getByText("99 of 100 durability")).toBeTruthy();
  expect(
    rows.getByText(`You need ${(cost(dear) - money).toLocaleString()} more ryo`),
  ).toBeTruthy();
  expect(rows.queryByRole("button", { name: "Repair Dear" })).toBeNull();
  fireEvent.click(rows.getByRole("button", { name: "Repair Cheap" }));
  expect(mutate).toHaveBeenCalledWith({ userItemId: "Cheap-row" });
  expect(
    screen.getByText(
      "1 damaged item is in storage: take it out to repair it. 2 damaged items are reserved for an auction or trade and cannot be repaired now.",
    ),
  ).toBeTruthy();
});

it("keeps every other row as it is while an item is repaired", () => {
  const cheap = plainRow("Cheap", { durability: 99 });
  const dear = plainRow("Dear", { durability: 1 }, { rarity: "LEGENDARY" });
  const repairing = (procedures: object) => {
    cleanup();
    stubApi({}, [cheap, dear], {}, procedures);
    renderCrafting();
    return within(screen.getByRole("list", { name: "Damaged items" }));
  };
  const pending = (variables?: object) => ({
    useMutation: () => ({ mutate: vi.fn(), isPending: true, variables }),
  });
  // The cost is already paid, while the inventory still lists the item as damaged.
  const rows = repairing({ repair: pending({ userItemId: "Cheap-row" }) });
  expect(rows.getAllByText(/^You need .* more ryo$/)).toHaveLength(1);
  expect(rows.getByRole("button", { name: /Repair Cheap/ })).toBeTruthy();
  expect(rows.queryByRole("button", { name: /Repair Dear/ })).toBeNull();

  const all = repairing({ repairAll: pending() });
  expect(all.queryByText(/more ryo/)).toBeNull();
  expect(all.getAllByRole("button", { name: /^Repair / })).toHaveLength(2);
});

it("opens an item's details from its row and returns the focus to it", async () => {
  stubApi({}, [plainRow("Blade", { durability: 50 })]);
  renderCrafting();
  const list = screen.getByRole("list", { name: "Damaged items" });
  const row = within(list).getAllByRole("button")[0] as HTMLElement;
  fireEvent.click(row);
  const dialog = screen.getByRole("dialog", { name: "Blade" });
  fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await waitFor(() => expect(document.activeElement).toBe(row));
});

it("names a crystal in the item's details once it is finished by server time", () => {
  // The player's clock is five minutes behind; the crystal finished a minute ago.
  const craftingFinishedAt = new Date(Date.now() + 240_000);
  const imbuements = [{ ...settledRow.imbuements[0], craftingFinishedAt }];
  stubApi({}, [plainRow("Blade", { durability: 50, imbuements })]);
  stubCraftingUser({}, -300_000);
  renderCrafting();
  const list = screen.getByRole("list", { name: "Damaged items" });
  fireEvent.click(within(list).getAllByRole("button")[0] as HTMLElement);
  const dialog = within(screen.getByRole("dialog", { name: "Blade" }));
  expect(dialog.getByText("Imbued with Finished Crystal")).toBeTruthy();
});

it("lists each crafting rank's experience range and craftable rarity times", () => {
  stubApi();
  renderCrafting();
  const card = screen
    .getByText("Crafting Information")
    .closest(".rounded-xl") as HTMLElement;
  const ranks = [...card.querySelectorAll(".md\\:grid-cols-2 > div")].map((rank) => [
    rank.querySelector(".mb-2")?.textContent,
    [...rank.querySelectorAll("li")].map((item) => item.textContent),
  ]);
  const times = CRAFTING_TIMES_MINS;
  const exp = CRAFTING_REQUIRED_EXP;
  expect(ranks).toEqual([
    [
      `Novice (0-${(exp.APPRENTICE - 1).toLocaleString()} exp)`,
      [`• Common: ${times.NOVICE.COMMON} minutes`],
    ],
    [
      `Apprentice (${exp.APPRENTICE.toLocaleString()}-${(exp.MASTER - 1).toLocaleString()} exp)`,
      [
        `• Common: ${times.APPRENTICE.COMMON} minutes`,
        `• Rare: ${times.APPRENTICE.RARE} minutes`,
      ],
    ],
    [
      `Master (${exp.MASTER.toLocaleString()}-${(exp.FORGEMASTER - 1).toLocaleString()} exp)`,
      [
        `• Common: ${times.MASTER.COMMON} minutes`,
        `• Rare: ${times.MASTER.RARE} minutes`,
        `• Epic: ${times.MASTER.EPIC} minutes`,
      ],
    ],
    [
      `Forgemaster (${exp.FORGEMASTER.toLocaleString()}+ exp)`,
      [
        `• Common: ${times.FORGEMASTER.COMMON} minutes`,
        `• Rare: ${times.FORGEMASTER.RARE} minutes`,
        `• Epic: ${times.FORGEMASTER.EPIC} minutes`,
        `• Legendary: ${times.FORGEMASTER.LEGENDARY} minutes`,
      ],
    ],
  ]);
  for (const badge of card.querySelectorAll(".md\\:grid-cols-2 > div > .mb-2")) {
    expect(badge.className).toContain("mb-2");
  }
  for (const list of card.querySelectorAll(".md\\:grid-cols-2 ul")) {
    expect(list.className).toBe("space-y-1 text-muted-foreground");
  }
});

const activeService = (
  service: "CRAFT" | "IMBUE" | "DISIMBUE",
  finishesAt = new Date(Date.now() + 60_000),
) => ({
  id: `service-${service}`,
  service,
  status: "ACTIVE",
  finishesAt,
  itemName: `${service} Blade`,
});

it.each(["IMBUE", "DISIMBUE"] as const)(
  "shows %s service work on the imbuing slot beside craft work",
  (service) => {
    stubApi({}, []);
    // The client is two minutes ahead, with a minute of server work remaining.
    const finishesAt = new Date(Date.now() - 60_000);
    stubCraftingUser(
      {
        serviceCraftUntil: finishesAt,
        serviceRequests: [
          activeService("CRAFT", finishesAt),
          activeService(service, finishesAt),
        ],
      },
      120_000,
    );
    renderCrafting();
    expect(screen.getByText("Crafting slot · CRAFT Blade")).toBeTruthy();
    const item =
      service === "DISIMBUE"
        ? "Removing crystal from DISIMBUE Blade"
        : "Adding crystal to IMBUE Blade";
    const row = screen.getByText(`Imbuing slot · ${item}`).parentElement;
    expect(row?.textContent).toMatch(/(1m|\d+s)$/);
    expect(screen.getByTestId("imbue-blocked-message").textContent).toBe(
      "You can imbue items when the service request finishes.",
    );
  },
);

it.each(["IMBUE", "DISIMBUE"] as const)(
  "shows a single notice when a %s service holds both slots",
  (service) => {
    stubApi({}, []);
    const request = activeService(service);
    stubCraftingUser({
      serviceCraftUntil: request.finishesAt,
      serviceRequests: [request],
    });
    renderCrafting();
    expect(screen.getByText(/Blade$/).textContent).toContain(
      "Crafting and imbuing slots",
    );
  },
);

it.each([
  [60_000, 0, true],
  [-60_000, 0, false],
  [-60_000, 120_000, true],
  [60_000, -120_000, false],
])(
  "matches the crafting slot %i ms away with %i ms clock skew",
  (offset, timeDiff, isServing) => {
    const catalog = vi.spyOn(Catalog, "default").mockReturnValue(null as never);
    stubApi({}, [], { getCraftableItems: { useQuery: () => ({ data: [] }) } });
    stubCraftingUser({ serviceCraftUntil: new Date(Date.now() + offset) }, timeDiff);
    renderCrafting();
    expect(catalog.mock.lastCall?.[0]).toMatchObject({
      isQueueFull: false,
      isCraftSlotServing: isServing,
    });
    expect(
      screen.getByText(
        isServing
          ? /start or queue crafts when the service request finishes/
          : /Pick a recipe/,
      ),
    ).toBeTruthy();
  },
);

it("leaves imbuing open during craft service work", () => {
  stubApi({}, []);
  stubCraftingUser({
    serviceRequests: [
      activeService("CRAFT"),
      { ...activeService("IMBUE"), status: "PENDING", finishesAt: null },
    ],
  });
  renderCrafting();
  expect(screen.queryByText(/IMBUE Blade/)).toBeNull();
  expect(screen.getByTestId("imbue-blocked-message").textContent).not.toContain(
    "service request",
  );
});

it("keeps occupation navigation in the URL while preserving unrelated parameters and fragments", () => {
  stubApi();
  vi.spyOn(serviceLayout, "CraftingServices").mockImplementation(({ navigation }) => (
    <section aria-label="Service Requests">{navigation}</section>
  ));
  const previousUrl = window.location.href;
  const page = () => (
    <AppRouterContext.Provider value={{} as never}>
      <SearchParamsContext.Provider value={new URLSearchParams(window.location.search)}>
        <Occupations />
      </SearchParamsContext.Provider>
    </AppRouterContext.Provider>
  );
  try {
    window.history.replaceState(
      null,
      "",
      "/occupation?tab=services&filter=kept#requests",
    );
    const view = render(page());
    expect(screen.getByRole("region", { name: "Service Requests" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Occupation" }));
    expect(window.location.search).toBe("?filter=kept");
    expect(window.location.hash).toBe("#requests");
    view.rerender(page());
    expect(screen.queryByRole("region", { name: "Service Requests" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Service Requests" }));
    expect(new URLSearchParams(window.location.search).get("tab")).toBe("services");
    expect(new URLSearchParams(window.location.search).get("filter")).toBe("kept");
    expect(window.location.hash).toBe("#requests");
    view.rerender(page());
    expect(screen.getByRole("region", { name: "Service Requests" })).toBeTruthy();
    window.history.replaceState(null, "", "/occupation?filter=kept#requests");
    view.rerender(page());
    expect(screen.queryByRole("region", { name: "Service Requests" })).toBeNull();
  } finally {
    window.history.replaceState(null, "", previousUrl);
  }
});
