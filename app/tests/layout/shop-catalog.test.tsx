import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, within } from "@testing-library/react";
import type { ReactNode } from "react";
import * as client from "@/app/_trpc/client";
import * as dialog from "@/components/ui/dialog";
import { EXPRESS_TRIALS_SHURIKEN, TUTORIAL_ITEM_ID } from "@/drizzle/constants";
import * as tutorial from "@/hooks/tutorial";
import * as ContentBox from "@/layout/ContentBox";
import * as ContentImage from "@/layout/ContentImage";
import * as Image from "@/layout/Image";
import * as ItemWithEffects from "@/layout/ItemWithEffects";
import Shop from "@/layout/Shop";
import { ShopCatalog } from "@/layout/shop/ShopCatalog";
import { getSpotlightPanel } from "@/layout/tutorial/Spotlight";
import * as pagination from "@/libs/pagination";
import * as shop from "@/libs/shop";
import * as toast from "@/libs/toast";
import type { UserWithRelations } from "@/server/api/routers/profile";
import * as routing from "@/utils/routing";
import * as UserContext from "@/utils/UserContext";
import { installBrowserGlobals, restoreBrowserGlobals } from "../setup/browserGlobals";
import { mockUserContextValue } from "../setup/userContext";

type Purchase = { itemId: string; stack: number; villageId?: string | null };
type PurchaseResult = { success: boolean; message: string };
type PurchaseOptions = {
  onSuccess: (result: PurchaseResult, input: Purchase, revision: unknown) => void;
  onMutate?: () => unknown;
  onSettled?: () => void;
};

const item = (overrides: Record<string, unknown>) => ({
  id: "x",
  name: "X",
  image: "/x.webp",
  itemType: "WEAPON",
  rarity: "COMMON",
  slot: "HAND",
  effects: [],
  cost: 0,
  repsCost: 0,
  seichiSilverCost: 0,
  canStack: false,
  stackSize: 1,
  expireFromStoreAt: null,
  description: "",
  target: "OPPONENT",
  method: "SINGLE",
  battleUsageType: "BOTH",
  range: 1,
  cooldown: 0,
  chakraCost: 0,
  staminaCost: 0,
  healthCost: 0,
  actionCostPerc: 60,
  requiredLevel: 1,
  maxDurability: 0,
  ...overrides,
});
const catalog = [
  item({ id: "bow", name: "Bow", rarity: "RARE", cost: 300 }),
  item({ id: "axe", name: "Axe", rarity: "LEGENDARY", cost: 9_000 }),
  item({
    id: "pill",
    name: "Pill",
    itemType: "CONSUMABLE",
    slot: "ITEM",
    cost: 20,
    canStack: true,
    stackSize: 50,
    description: "Restores a little chakra.",
  }),
  item({
    id: "coat",
    name: "Coat",
    itemType: "ARMOR",
    slot: "CHEST",
    rarity: "RARE",
    cost: 200,
  }),
];

let pageItems = catalog;
let purchaseOptions: PurchaseOptions;
let purchaseResult: PurchaseResult;
let remaining: number | null = null;
let period = "DAILY";
let hasNextPage = false;
let isFetchNextPageError = false;
let tutorialStep: { id: string; page: string } | null = null;
const fetchNextPage = vi.fn();
const catalogQuery = vi.fn((_input: Record<string, unknown>, _options?: unknown) => ({
  data: { pages: [{ data: pageItems }] },
  isFetching: false,
  hasNextPage,
  isFetchNextPageError,
  fetchNextPage,
}));
let carried: unknown[] = [];
const inventoryQuery = vi.fn((_input: unknown, options: { enabled: boolean }) => ({
  data: options.enabled ? carried : undefined,
}));
let owned: unknown[] | undefined;
const ownedQuery = vi.fn((_input: unknown, options: { enabled: boolean }) => ({
  data: options.enabled ? owned : undefined,
}));
let rollOdds: Record<string, unknown> = {};
const patchAllowances = vi.fn();
const completeTutorialAction = vi.fn(async () => {});
const purchase = vi.fn((input: Purchase) => {
  purchaseOptions.onSuccess(purchaseResult, input, purchaseOptions.onMutate?.());
  purchaseOptions.onSettled?.();
});

const user = {
  userId: "player",
  level: 50,
  money: 1_000,
  reputationPoints: 0,
  seichiSilver: 0,
  villageId: "village",
  village: { structures: [] },
} as unknown as NonNullable<UserWithRelations>;

const renderShop = (props: Partial<Parameters<typeof Shop>[0]> = {}) =>
  render(<ShopCatalog userData={user} defaultType="WEAPON" {...props} />);
/** The Card Master's cache binding needs a query client. */
const renderAnyShop = (props: Partial<Parameters<typeof Shop>[0]> = {}) => {
  const queryClient = new QueryClient();
  return render(<Shop userData={user} defaultType="WEAPON" {...props} />, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  });
};
const names = (view: ReturnType<typeof render>) =>
  within(view.getByRole("list", { name: "Shop items" }))
    .queryAllByRole("button")
    // The name stands right below the art.
    .map((button) => button.children[1]?.textContent);
const buyWindow = (view: ReturnType<typeof render>, name: string) =>
  view.getByRole("dialog", { name });
const buyButton = (view: ReturnType<typeof render>) =>
  view.baseElement.querySelector(
    "#tutorial-itemshop-confirmPurchase-proceed",
  ) as HTMLButtonElement;
const tab = (view: ReturnType<typeof render>, name: RegExp) =>
  view.getByRole("tab", { name });
const openTab = (view: ReturnType<typeof render>, name: RegExp) =>
  fireEvent.mouseDown(tab(view, name), { button: 0, ctrlKey: false });
const filterWindow = (view: ReturnType<typeof render>) =>
  within(view.getByRole("dialog", { name: "Filter and sort" }));
/** Opens the filter window, where `pick` chooses, and closes it again. */
const inFilters = async (
  view: ReturnType<typeof render>,
  pick: (filters: ReturnType<typeof filterWindow>) => void | Promise<void>,
) => {
  fireEvent.click(view.getByRole("button", { name: /^Filter and sort/ }));
  const filters = filterWindow(view);
  await pick(filters);
  fireEvent.click(filters.getByRole("button", { name: "Close" }));
};
/** Picks a value from one of the filter window's lists. */
const choose = async (
  view: ReturnType<typeof render>,
  filters: ReturnType<typeof filterWindow>,
  list: RegExp,
  value: RegExp,
) => {
  fireEvent.keyDown(filters.getByRole("combobox", { name: list }), { key: "Enter" });
  fireEvent.click(await view.findByRole("option", { name: value }));
};

beforeEach(() => {
  installBrowserGlobals({ scrollIntoView: true });
  vi.clearAllMocks();
  purchaseResult = { success: true, message: "Purchased" };
  remaining = null;
  period = "DAILY";
  hasNextPage = false;
  isFetchNextPageError = false;
  tutorialStep = null;
  pageItems = catalog;
  carried = [];
  owned = undefined;
  rollOdds = {};
  localStorage.clear();
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({
      item: {
        getUserItems: { invalidate: vi.fn() },
        getPurchaseAllowance: { invalidate: vi.fn() },
        getPurchaseAllowances: { setData: patchAllowances },
      },
      kessen: { getHub: { invalidate: vi.fn() } },
      home: { getUserHome: { invalidate: vi.fn() } },
    }),
    bloodline: { getAllNames: { useQuery: () => ({ data: undefined }) } },
    skillTree: { getAllNames: { useQuery: () => ({ data: undefined }) } },
    kessen: {
      getHub: {
        useQuery: () => ({ data: undefined }),
        _def: () => ({ path: ["kessen", "getHub"] }),
      },
    },
    item: {
      get: {
        useQuery: () => ({
          data: tutorialStep
            ? item({
                id: TUTORIAL_ITEM_ID,
                name: "Shuriken",
                cost: 45,
                canStack: true,
                stackSize: 50,
                range: 4,
                destroyOnUse: true,
              })
            : undefined,
        }),
      },
      getAll: { useInfiniteQuery: catalogQuery },
      getUserItems: { useQuery: ownedQuery },
      getUserItemsWithVariants: { useQuery: inventoryQuery },
      getBloodlineRollOdds: { useQuery: () => rollOdds },
      getPurchaseAllowance: {
        useQuery: () => ({
          data: {
            remaining,
            period,
            purchased: 0,
            limit: remaining === null ? null : 1,
          },
          refetch: vi.fn(),
        }),
      },
      getPurchaseAllowances: { useQuery: () => ({ data: undefined }) },
      buy: {
        useMutation: (options: PurchaseOptions) => {
          purchaseOptions = options;
          return { mutate: purchase, isPending: false };
        },
      },
    },
  });
  mockUserContextValue({
    prepareUserUpdate: vi.fn(),
    updateUser: vi.fn(),
  } as never);
  vi.spyOn(UserContext, "useUserDataSelector").mockImplementation(
    (select) => ({ data: select({} as never) }) as never,
  );
  vi.spyOn(routing, "useAwake").mockReturnValue(true);
  vi.spyOn(routing, "usePublicPathname").mockReturnValue("/itemshop");
  vi.spyOn(tutorial, "useTutorialStep").mockImplementation(
    () => ({ currentStep: tutorialStep, completeTutorialAction }) as never,
  );
  vi.spyOn(toast, "showMutationToast").mockImplementation(() => undefined);
  vi.spyOn(ContentBox, "default").mockImplementation(({ children }) => (
    <div>{children}</div>
  ));
  vi.spyOn(ContentImage, "default").mockImplementation(() => null);
  vi.spyOn(Image, "default").mockImplementation(() => null);
  vi.spyOn(ItemWithEffects, "default").mockImplementation(() => null);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

describe("shop catalog", () => {
  it("filters names locally without changing the catalog query", () => {
    const view = renderShop();
    fireEvent.change(view.getByRole("searchbox"), { target: { value: "bow" } });
    expect(names(view)).toEqual(["Bow"]);
    expect(
      catalogQuery.mock.calls.every(
        ([input]) =>
          !("name" in (input as object)) && !("itemType" in (input as object)),
      ),
    ).toBe(true);
    expect(tab(view, /^All 4$/)).toBeTruthy();
  });

  it("labels an exhausted purchase allowance", () => {
    remaining = 0;
    const view = renderShop();
    fireEvent.click(view.getByRole("button", { name: /Bow/ }));
    expect(buyButton(view).textContent).toBe("Limit reached");
    expect(buyButton(view).disabled).toBe(true);
    // The player chose no quantity, so none is reported as wrong.
    expect(within(buyWindow(view, "Bow")).queryByRole("alert")).toBe(null);
  });

  it("leaves the header to the shop's own controls and filters from the toolbar", () => {
    vi.spyOn(ContentBox, "default").mockImplementation(
      ({ children, topRightContent }) => (
        <div>
          <header>{topRightContent}</header>
          {children}
        </div>
      ),
    );
    const view = renderShop({
      catalog: { headerExtra: <span>Currency tabs</span>, filterTriggerId: "rep" },
    });
    expect(view.baseElement.querySelector("header")?.textContent).toBe("Currency tabs");
    expect(view.getByRole("button", { name: "Filter and sort" }).id).toBe("rep");
  });

  it("gives touch players full-size controls in the toolbar and the buy window", () => {
    const view = renderShop();
    for (const control of [
      view.getByRole("searchbox").closest("label"),
      view.getByRole("button", { name: "Filter and sort" }),
      tab(view, /^All 4$/),
      tab(view, /^Affordable/),
    ])
      expect(control?.className).toContain("pointer-coarse:h-[44px]");

    openTab(view, /^All 4$/);
    fireEvent.click(view.getByRole("button", { name: /Pill/ }));
    const inspector = within(buyWindow(view, "Pill"));
    for (const control of [
      inspector.getByRole("button", { name: "One less" }),
      inspector.getByRole("spinbutton"),
      inspector.getByRole("button", { name: "One more" }),
      inspector.getByRole("button", { name: "10" }),
      inspector.getByRole("button", { name: /^Max/ }),
    ])
      expect(control.className).toContain("pointer-coarse:h-[44px]");
    expect(inspector.getByRole("button", { name: "Close item" }).className).toContain(
      "h-[44px]",
    );
    expect(buyButton(view).className).toContain("min-h-[44px]");
  });

  it("says when a limited-time item leaves the shop", () => {
    pageItems = [
      item({ id: "fan", name: "Fan", expireFromStoreAt: "2999-12-31" }),
      item({ id: "bow", name: "Bow" }),
    ];
    const view = renderShop();
    fireEvent.click(view.getByRole("button", { name: /Fan/ }));
    expect(buyWindow(view, "Fan").textContent).toContain(
      "Leaves the shop on 2999-12-31 (UTC)",
    );
    fireEvent.click(view.getByRole("button", { name: "Close item" }));
    fireEvent.click(view.getByRole("button", { name: /Bow/ }));
    expect(buyWindow(view, "Bow").textContent).not.toContain("Leaves the shop");
  });

  it("links an item's details to its statistics, and staff to its editor", () => {
    const view = renderShop();
    fireEvent.click(view.getByRole("button", { name: /Bow/ }));
    expect(view.getByRole("link", { name: "Statistics" }).getAttribute("href")).toBe(
      "/manual/item/statistics/bow",
    );
    expect(view.queryByRole("link", { name: /Edit|Suggest/ })).toBeNull();
    view.rerender(
      <ShopCatalog userData={{ ...user, role: "CONTENT" }} defaultType="WEAPON" />,
    );
    expect(view.getByRole("link", { name: "Edit item" }).getAttribute("href")).toBe(
      "/manual/item/edit/bow",
    );
  });

  it("counts every item and each type in stock, and opens on the shop's own type", () => {
    const view = renderShop();
    expect(tab(view, /^All 4$/)).toBeTruthy();
    expect(tab(view, /^Weapons 2$/).getAttribute("aria-selected")).toBe("true");
    expect(tab(view, /^Consumables 1$/)).toBeTruthy();
    expect(tab(view, /^Armor 1$/)).toBeTruthy();
    expect(names(view)).toEqual(["Axe", "Bow"]);
    openTab(view, /^All 4$/);
    expect(names(view)).toEqual(["Axe", "Coat", "Bow", "Pill"]);
    expect(view.getByRole("status").textContent).toBe("4 items");
  });

  it("shows a tile's name and price, and a shortfall only where there is one", () => {
    pageItems = [
      item({ id: "bow", name: "Bow", cost: 300, slot: "HAND", requiredLevel: 12 }),
      item({ id: "axe", name: "Axe", cost: 9_000, repsCost: 5 }),
    ];
    const view = renderShop();
    const text = (name: RegExp) => view.getByRole("button", { name }).textContent;
    expect(text(/^Bow/)).toBe("BowCommon, 両300 ryo");
    expect(text(/^Axe/)).toBe("AxeCommon, 両9,000 ryo5 repNeed 8,000 ryo, 5 rep more");
  });

  it("loads the art of tiles and buy window in files large enough for sharp screens", () => {
    const art = vi.spyOn(ContentImage, "default").mockImplementation(() => null);
    const widths = () => art.mock.calls.map(([props]) => props.renditionWidth ?? 0);
    const view = renderShop();
    expect(widths().length).toBeGreaterThan(0);
    // The widest tile's picture is some 210px.
    expect(Math.min(...widths())).toBeGreaterThanOrEqual(400);
    fireEvent.click(view.getByRole("button", { name: /Bow/ }));
    // Only the window's picture is named; a tile's name stands below it.
    expect(art.mock.calls.some(([props]) => props.alt === "Bow")).toBe(true);
    expect(Math.min(...widths())).toBeGreaterThanOrEqual(400);
  });

  it("sorts by price, name or type, and remembers the choice", async () => {
    const view = renderShop({ defaultType: "OTHER" });
    const sortBy = (name: string) =>
      inFilters(view, (filters) => {
        fireEvent.click(filters.getByRole("button", { name }));
      });
    await sortBy("Price");
    expect(names(view)).toEqual(["Pill", "Coat", "Bow", "Axe"]);
    await sortBy("Name");
    expect(names(view)).toEqual(["Axe", "Bow", "Coat", "Pill"]);
    cleanup();
    expect(names(renderShop({ defaultType: "OTHER" }))).toEqual([
      "Axe",
      "Bow",
      "Coat",
      "Pill",
    ]);
  });

  it("filters by rarities and by what the open category's items have", async () => {
    pageItems = [
      item({ id: "bow", name: "Bow", rarity: "RARE", effects: [{ type: "damage" }] }),
      item({ id: "axe", name: "Axe", rarity: "EPIC", effects: [{ type: "pierce" }] }),
      item({ id: "star", name: "Star", rarity: "RARE", slot: "THROWN" }),
      item({ id: "coat", name: "Coat", itemType: "ARMOR", slot: "CHEST" }),
    ];
    const view = renderShop();
    await inFilters(view, async (filters) => {
      expect(filters.getByRole("button", { name: "Common, 0" })).toHaveProperty(
        "disabled",
        true,
      );
      fireEvent.click(filters.getByRole("button", { name: "Rare, 2" }));
      expect(filters.getByRole("button", { name: "Show 2 items" })).toBeTruthy();
      // Every weapon costs the same action points, so that is no choice.
      expect(filters.queryByRole("combobox", { name: /^Action cost/ })).toBeNull();
      fireEvent.keyDown(filters.getByRole("combobox", { name: /^Slot/ }), {
        key: "Enter",
      });
      const slots = await view.findAllByRole("option");
      expect(slots.map((option) => option.textContent)).toEqual(["Hand", "Thrown"]);
      fireEvent.click(slots[1]!);
      expect(filters.getByRole("combobox", { name: /^Slot/ }).textContent).toBe(
        "Thrown",
      );
    });
    expect(names(view)).toEqual(["Star"]);
    expect(view.getByRole("button", { name: "Filter and sort, 2 on" })).toBeTruthy();
    fireEvent.click(view.getByRole("button", { name: "Remove filter Thrown" }));
    expect(names(view)).toEqual(["Bow", "Star"]);
    fireEvent.click(view.getByRole("button", { name: "Clear filters" }));
    expect(names(view)).toEqual(["Axe", "Bow", "Star"]);
  });

  it("widens the list with a second effect, and narrows it when one is chosen again", async () => {
    pageItems = [
      item({ id: "bow", name: "Bow", effects: [{ type: "damage" }] }),
      item({ id: "axe", name: "Axe", effects: [{ type: "pierce" }] }),
      item({ id: "rod", name: "Rod", effects: [{ type: "heal" }] }),
    ];
    const view = renderShop();
    await inFilters(view, async (filters) => {
      await choose(view, filters, /^Effect/, /^Damage/);
      expect(filters.getByRole("button", { name: "Show 1 item" })).toBeTruthy();
      await choose(view, filters, /^Effect/, /^Heal/);
      expect(filters.getByRole("button", { name: "Show 2 items" })).toBeTruthy();
      await choose(view, filters, /^Effect/, /^Damage/);
    });
    expect(names(view)).toEqual(["Rod"]);
  });

  it("brings the open category into view once its tab has arrived", () => {
    const rect = HTMLElement.prototype.getBoundingClientRect;
    HTMLElement.prototype.getBoundingClientRect = function () {
      // The strip ends at 300, and its selected tab lies beyond that.
      return this.getAttribute("aria-selected") === "true"
        ? new DOMRect(400, 0, 100, 40)
        : new DOMRect(0, 0, 300, 40);
    };
    try {
      pageItems = [];
      hasNextPage = true;
      const view = renderShop({ defaultType: "ARMOR" });
      expect(view.queryByRole("tab", { selected: true })).toBeNull();
      pageItems = catalog;
      hasNextPage = false;
      view.rerender(<ShopCatalog userData={user} defaultType="ARMOR" />);
      expect(view.getByRole("tab", { selected: true }).textContent).toContain("1");
      expect(view.getByRole("tablist").parentElement?.scrollLeft).toBeGreaterThan(200);
    } finally {
      HTMLElement.prototype.getBoundingClientRect = rect;
    }
  });

  it("shows only what the player can pay for under Affordable", () => {
    const view = renderShop();
    openTab(view, /^Affordable 3$/);
    expect(names(view)).toEqual(["Coat", "Bow", "Pill"]);
  });

  it("says what is missing and does not offer to buy it", () => {
    const view = renderShop();
    fireEvent.click(view.getByRole("button", { name: /Axe/ }));
    expect(buyButton(view).textContent).toBe("Need 8,000 ryo more");
    expect(buyButton(view).disabled).toBe(true);
  });

  it("buys with one press and closes the window", async () => {
    const view = renderShop();
    fireEvent.click(view.getByRole("button", { name: /Bow/ }));
    expect(buyWindow(view, "Bow").textContent).toContain("You have 1,000 ryo");
    expect(buyButton(view).textContent).toBe("Buy for 300 ryo");
    await act(async () => fireEvent.click(buyButton(view)));
    expect(purchase).toHaveBeenCalledWith({
      itemId: "bow",
      stack: 1,
      villageId: "village",
    });
    expect(view.queryByRole("dialog")).toBeNull();
    expect(toast.showMutationToast).toHaveBeenCalledWith(purchaseResult);
  });

  it("buys on Enter straight after opening, but not from a held key", () => {
    const view = renderShop();
    fireEvent.click(view.getByRole("button", { name: /Bow/ }));
    const opened = buyWindow(view, "Bow");
    expect(document.activeElement).toBe(opened);
    fireEvent.keyDown(opened, { key: "Enter", repeat: true });
    fireEvent.keyDown(view.getByRole("button", { name: "Close item" }), {
      key: "Enter",
    });
    expect(purchase).not.toHaveBeenCalled();
    fireEvent.keyDown(opened, { key: "Enter" });
    expect(purchase).toHaveBeenCalledTimes(1);
  });

  it("only finishes the typed quantity on Enter, so the price is seen before buying", () => {
    const view = renderShop({ defaultType: "CONSUMABLE" });
    fireEvent.click(view.getByRole("button", { name: /Pill/ }));
    const field = view.getByRole("spinbutton", { name: "How many to buy" });
    // A field in a form would submit it on Enter and on the keyboard's action key.
    expect(field.closest("form")).toBeNull();
    expect(field.getAttribute("enterkeyhint")).toBe("done");
    field.focus();
    fireEvent.input(field, { target: { value: "25" } });
    fireEvent.keyDown(field, { key: "Enter" });
    expect(document.activeElement).not.toBe(field);
    expect(purchase).not.toHaveBeenCalled();
    expect(buyButton(view).textContent).toBe("Buy for 500 ryo");
  });

  it("says how many of a stackable item the player owns", () => {
    const stack = { itemId: "pill", quantity: 7, craftingFinishedAt: null };
    owned = [stack, { ...stack, quantity: 5 }, { ...stack, itemId: "bow" }];
    const view = renderShop({ defaultType: "CONSUMABLE" });
    expect(ownedQuery).not.toHaveBeenCalled();
    fireEvent.click(view.getByRole("button", { name: /Pill/ }));
    expect(buyWindow(view, "Pill").textContent).toContain("You own 12");
    fireEvent.click(view.getByRole("button", { name: "Close item" }));
    openTab(view, /^All 4$/);
    fireEvent.click(view.getByRole("button", { name: /Bow/ }));
    expect(buyWindow(view, "Bow").textContent).not.toContain("You own");
  });

  it("reads the inventory once for a stackable weapon's owned amount and comparison", () => {
    pageItems = [item({ id: "kunai", name: "Kunai", canStack: true, stackSize: 50 })];
    carried = [
      { itemId: "kunai", quantity: 7, craftingFinishedAt: null, equipped: "NONE" },
    ];
    const view = renderShop();
    fireEvent.click(view.getByRole("button", { name: /Kunai/ }));
    expect(buyWindow(view, "Kunai").textContent).toContain("You own 7");
    expect(ownedQuery.mock.calls.some(([, { enabled }]) => enabled)).toBe(false);
  });

  it("keeps the window open with the server's message when a purchase is refused", async () => {
    purchaseResult = { success: false, message: "Inventory is full" };
    const view = renderShop({ defaultType: "CONSUMABLE" });
    fireEvent.click(view.getByRole("button", { name: /Pill/ }));
    await act(async () => fireEvent.click(buyButton(view)));
    expect(within(buyWindow(view, "Pill")).getByRole("alert").textContent).toBe(
      "Inventory is full",
    );
    // The message stays beside the controls, so no toast repeats it.
    expect(toast.showMutationToast).toHaveBeenCalledWith(purchaseResult, {
      hideSuccess: true,
      hideError: true,
    });
    // Another quantity is another purchase, which the message says nothing about.
    fireEvent.click(view.getByRole("button", { name: "One more" }));
    expect(view.queryByText("Inventory is full")).toBeNull();
    expect(purchase).toHaveBeenCalledTimes(1);
  });

  it("buys several of a stackable item at once", async () => {
    const view = renderShop({ defaultType: "CONSUMABLE" });
    fireEvent.click(view.getByRole("button", { name: /Pill/ }));
    fireEvent.click(view.getByRole("button", { name: "One more" }));
    fireEvent.click(view.getByRole("button", { name: "One more" }));
    expect(buyWindow(view, "Pill").textContent).toContain("20 ryo each");
    expect(buyButton(view).textContent).toBe("Buy for 60 ryo");
    await act(async () => fireEvent.click(buyButton(view)));
    expect(purchase).toHaveBeenCalledWith({
      itemId: "pill",
      stack: 3,
      villageId: "village",
    });
  });

  it("offers 10, 25 and the most the player can pay for", () => {
    const view = renderShop({
      defaultType: "CONSUMABLE",
      userData: { ...user, money: 750 },
    });
    fireEvent.click(view.getByRole("button", { name: /Pill/ }));
    fireEvent.click(view.getByRole("button", { name: "25" }));
    expect(view.getByRole("button", { name: "25" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    expect(buyButton(view).textContent).toBe("Buy for 500 ryo");
    // 750 ryo pay for 37 of them at 20 ryo each.
    fireEvent.click(view.getByRole("button", { name: "Max, 37" }));
    expect(buyButton(view).textContent).toBe("Buy for 740 ryo");
  });

  it("marks one button when the most the player can pay for is a quick amount", () => {
    const view = renderShop({
      defaultType: "CONSUMABLE",
      userData: { ...user, money: 500 },
    });
    fireEvent.click(view.getByRole("button", { name: /Pill/ }));
    fireEvent.click(view.getByRole("button", { name: "Max, 25" }));
    expect(view.getAllByRole("button", { pressed: true, name: /25/ })).toHaveLength(1);
  });

  it("keeps quick amounts within the purchase limit", () => {
    remaining = 12;
    const view = renderShop({ defaultType: "CONSUMABLE" });
    fireEvent.click(view.getByRole("button", { name: /Pill/ }));
    expect(view.getByRole("button", { name: "10" })).toBeTruthy();
    expect(view.queryByRole("button", { name: "25" })).toBeNull();
    expect(view.getByRole("button", { name: "Max, 12" })).toBeTruthy();
  });

  it("points to the bank, or to missions, when the player is short of ryo", () => {
    const rich = { ...user, bank: 50_000 };
    const view = renderShop({ userData: rich });
    fireEvent.click(view.getByRole("button", { name: /Axe/ }));
    expect(buyWindow(view, "Axe").textContent).toContain("50,000 ryo in your bank.");
    expect(view.getByRole("link", { name: "Open the bank" }).getAttribute("href")).toBe(
      "/bank",
    );
    view.rerender(<ShopCatalog userData={user} defaultType="WEAPON" />);
    expect(view.getByRole("link", { name: "Open the Mission Hall" })).toBeTruthy();
    fireEvent.click(view.getByRole("button", { name: "Close item" }));
    fireEvent.click(view.getByRole("button", { name: /Bow/ }));
    expect(view.queryByRole("link", { name: /^Open the/ })).toBeNull();
  });

  it("points to the store when the player is short of reputation", () => {
    pageItems = [item({ id: "ring", name: "Ring", repsCost: 5 })];
    const view = renderShop();
    fireEvent.click(view.getByRole("button", { name: /Ring/ }));
    expect(buyButton(view).textContent).toBe("Need 5 reputation points more");
    expect(
      view.getByRole("link", { name: "Get reputation points" }).getAttribute("href"),
    ).toBe("/points");
  });

  it("compares gear with the gear worn in its place, and only once it is opened", () => {
    const power = (amount: number) => [
      { type: "damage", power: amount, calculation: "formula" },
    ];
    pageItems = [item({ id: "coat", name: "Coat", itemType: "ARMOR", slot: "CHEST" })];
    pageItems[0]!.effects = power(20) as never;
    carried = [
      {
        id: "worn",
        equipped: "CHEST",
        level: 1,
        experience: 0,
        durability: 0,
        imbuements: [],
        item: { ...item({ id: "vest", name: "Old Vest" }), effects: power(10) },
      },
    ];
    const view = renderShop({ defaultType: "ARMOR" });
    expect(inventoryQuery).not.toHaveBeenCalled();
    fireEvent.click(view.getByRole("button", { name: /Coat/ }));
    const comparison = view.getByRole("region", { name: "Compared with Old Vest" });
    const [, damage] = within(comparison).getAllByRole("row");
    expect(damage?.textContent).toBe("Damage2010");
  });

  it("holds a bloodline roll back until its odds are shown", () => {
    pageItems = [
      item({
        id: "scroll",
        name: "Scroll",
        itemType: "CONSUMABLE",
        cost: 100,
        effects: [{ type: "rollbloodline", rank: "A", power: 5 }],
      }),
    ];
    rollOdds = { isError: true, refetch: vi.fn() };
    const view = renderShop({ defaultType: "CONSUMABLE" });
    fireEvent.click(view.getByRole("button", { name: /Scroll/ }));
    expect(buyWindow(view, "Scroll").textContent).toContain("Could not load the odds.");
    expect(buyButton(view).disabled).toBe(true);
    rollOdds = {
      data: [
        {
          rank: "A",
          successChance: 5,
          outcomes: [{ id: "lava", name: "Lava", chance: 5 }],
        },
      ],
    };
    view.rerender(<ShopCatalog userData={user} defaultType="CONSUMABLE" />);
    expect(buyWindow(view, "Scroll").textContent).toContain("No new bloodline: 95%");
    expect(buyButton(view).disabled).toBe(false);
  });

  it("keeps the chosen quantity and blocks buying when the allowance drops", () => {
    remaining = 3;
    const view = renderShop({ defaultType: "CONSUMABLE" });
    fireEvent.click(view.getByRole("button", { name: /Pill/ }));
    fireEvent.click(view.getByRole("button", { name: "One more" }));
    fireEvent.click(view.getByRole("button", { name: "One more" }));

    remaining = 1;
    view.rerender(<ShopCatalog userData={user} defaultType="CONSUMABLE" />);
    expect(within(buyWindow(view, "Pill")).getByRole("alert").textContent).toBe(
      "Quantity exceeds the current limit of 1.",
    );
    expect(
      (view.getByRole("spinbutton", { name: "How many to buy" }) as HTMLInputElement)
        .value,
    ).toBe("3");
    expect(buyButton(view).disabled).toBe(true);
    fireEvent.click(buyButton(view));
    expect(purchase).not.toHaveBeenCalled();

    fireEvent.click(view.getByRole("button", { name: "One less" }));
    fireEvent.click(view.getByRole("button", { name: "One less" }));
    fireEvent.click(buyButton(view));
    expect(purchase).toHaveBeenCalledWith({
      itemId: "pill",
      stack: 1,
      villageId: "village",
    });
  });

  it("says which numbers fit when the typed one does not", () => {
    const view = renderShop({ defaultType: "CONSUMABLE" });
    fireEvent.click(view.getByRole("button", { name: /Pill/ }));
    fireEvent.input(view.getByRole("spinbutton", { name: "How many to buy" }), {
      target: { value: "51" },
    });
    expect(buyWindow(view, "Pill").textContent).toContain(
      "Enter a whole number from 1 to 50.",
    );
    expect(buyButton(view).disabled).toBe(true);
  });

  it("keeps a blank quantity repairable when the allowance drops to one", () => {
    remaining = 2;
    const view = renderShop({ defaultType: "CONSUMABLE" });
    fireEvent.click(view.getByRole("button", { name: /Pill/ }));
    fireEvent.input(view.getByRole("spinbutton", { name: "How many to buy" }), {
      target: { value: "" },
    });

    remaining = 1;
    view.rerender(<ShopCatalog userData={user} defaultType="CONSUMABLE" />);
    const quantity = view.getByRole("spinbutton", {
      name: "How many to buy",
    }) as HTMLInputElement;
    const buy = buyButton(view);
    expect(quantity.value).toBe("");
    expect(buy.disabled).toBe(true);
    expect(
      (view.getByRole("button", { name: "One more" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    fireEvent.input(quantity, { target: { value: "1" } });
    expect(quantity.value).toBe("1");
    expect(buy.disabled).toBe(false);
    expect(buy.textContent).toBe("Buy for 20 ryo");
  });

  it("loads the rest of the catalog so the tabs cover every item", () => {
    hasNextPage = true;
    renderShop();
    expect(fetchNextPage).toHaveBeenCalled();
  });

  it("stops loading after a failed page and offers to try again", () => {
    hasNextPage = true;
    isFetchNextPageError = true;
    const view = renderShop();
    expect(fetchNextPage).not.toHaveBeenCalled();
    fireEvent.click(view.getByRole("button", { name: "Try again" }));
    expect(fetchNextPage).toHaveBeenCalledTimes(1);
  });

  it("shows the picked item's full details straight away", () => {
    const view = renderShop({ defaultType: "CONSUMABLE" });
    fireEvent.click(view.getByRole("button", { name: /Pill/ }));
    const opened = within(buyWindow(view, "Pill"));
    expect(opened.getByText("Common consumable")).toBeTruthy();
    expect(opened.getByRole("region", { name: "Details" }).textContent).toContain(
      "Stack size",
    );
    expect(opened.getByText("Restores a little chakra.")).toBeTruthy();
    expect(ItemWithEffects.default).not.toHaveBeenCalled();
  });

  it("gives the price once, without repeating it among the details", () => {
    pageItems = [
      item({
        id: "bow",
        name: "Bow",
        cost: 300,
        inShop: true,
        purchaseLimit: 5,
        purchaseLimitPeriod: "WEEKLY",
      }),
    ];
    const view = renderShop();
    fireEvent.click(view.getByRole("button", { name: /Bow/ }));
    const opened = buyWindow(view, "Bow");
    expect(opened.textContent).toContain("300");
    expect(opened.textContent).not.toMatch(/Shop price|Purchase limit/);
  });

  it("keeps the sections of goods that never enter a battle", () => {
    pageItems = [item({ id: "sofa", name: "Sofa", itemType: "FURNITURE", cost: 10 })];
    const view = renderShop({ defaultType: "FURNITURE" });
    fireEvent.click(view.getByRole("button", { name: /Sofa/ }));
    expect(buyWindow(view, "Sofa").textContent).toContain(
      "Furniture is delivered to your home storage.",
    );
    expect(ItemWithEffects.default).toHaveBeenCalled();
    expect(view.queryByRole("region", { name: "Details" })).toBeNull();
  });

  it("keeps every paragraph of a long description readable in the inspector", () => {
    pageItems = [
      item({
        id: "manual",
        name: "Manual",
        description:
          "<p>First instruction.</p><p>Second instruction.</p><p>Third instruction.</p><p>Final instruction.</p>",
      }),
    ];
    const view = renderShop();
    fireEvent.click(view.getByRole("button", { name: /Manual/ }));
    const description = buyWindow(view, "Manual").querySelector("[data-reading-text]");
    expect(description?.querySelectorAll("p")).toHaveLength(4);
    expect(description?.className).not.toContain("line-clamp");
  });

  it("restores focus to the last selected card when the window finishes closing", () => {
    let closeAutoFocus: Parameters<typeof dialog.DialogContent>[0]["onCloseAutoFocus"];
    // Exercise the shop's opener and close handler independently of the dialog's focus scope.
    vi.spyOn(dialog, "DialogContent").mockImplementation(
      Object.assign(
        (props: Parameters<typeof dialog.DialogContent>[0]) => {
          closeAutoFocus = props.onCloseAutoFocus;
          return <div>{props.children}</div>;
        },
        { displayName: dialog.DialogContent.displayName },
      ),
    );
    const view = renderShop();
    fireEvent.click(view.getByRole("button", { name: /Bow/ }));
    fireEvent.click(view.getByRole("button", { name: "Close item" }));
    const card = view.getByRole("button", { name: /Axe/ });
    fireEvent.click(card);
    fireEvent.click(view.getByRole("button", { name: "Close item" }));
    const event = new Event("closeAutoFocus", { cancelable: true });
    act(() => closeAutoFocus?.(event));
    expect(event.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(card);
  });

  it("keeps a cleared quantity editable without breaking the price or stepper", () => {
    const view = renderShop({ defaultType: "CONSUMABLE" });
    fireEvent.click(view.getByRole("button", { name: /Pill/ }));
    const quantity = view.getByRole("spinbutton", {
      name: "How many to buy",
    }) as HTMLInputElement;
    fireEvent.input(quantity, { target: { value: "" } });
    expect(quantity.value).toBe("");
    const inspector = buyWindow(view, "Pill");
    expect(inspector.textContent).not.toContain("NaN");
    expect(buyButton(view).disabled).toBe(true);
    fireEvent.click(view.getByRole("button", { name: "One more" }));
    expect(quantity.value).toBe("2");
    expect(inspector.textContent).toContain("Buy for 40 ryo");
  });

  it("leads with the tutorial's item and completes the step once it is bought", async () => {
    tutorialStep = { id: "tools-buy-shuriken", page: "/itemshop" };
    const view = renderShop();
    expect(names(view)[0]).toBe("Shuriken");
    expect(
      view.baseElement.querySelector("#tutorial-itemshop-item")?.textContent,
    ).toContain("Shuriken");
    fireEvent.click(view.getByRole("button", { name: /Shuriken/ }));
    await act(async () => fireEvent.click(buyButton(view)));
    expect(completeTutorialAction).toHaveBeenCalledWith("buyItem");
  });

  it("leads the starter purchase with its summary and quantity, hosted off its route", async () => {
    tutorialStep = { id: "tools-buy-shuriken", page: "/itemshop" };
    vi.spyOn(routing, "usePublicPathname").mockReturnValue("/travel");
    const onBack = vi.fn();
    const view = renderShop({ tutorialPage: "/itemshop", onBack });
    expect(routing.useAwake).toHaveBeenCalledWith(user, { onUnavailable: onBack });
    expect(
      (ContentBox.default as unknown as { mock: { calls: [{ onBack?: unknown }][] } })
        .mock.calls[0]?.[0].onBack,
    ).toBe(onBack);
    expect(view.baseElement.querySelector("#tutorial-itemshop")).toBeTruthy();
    fireEvent.click(view.getByRole("button", { name: /Shuriken/ }));
    const inspector = buyWindow(view, "Shuriken");
    expect(within(inspector).getByText("45 ryo each")).toBeTruthy();
    expect(within(inspector).queryByRole("button", { name: /^Max/ })).toBeNull();
    expect(within(inspector).getByText("Range: 4 tiles.")).toBeTruthy();
    expect(
      within(inspector).getByText("One is used up each time you throw it."),
    ).toBeTruthy();
    expect(
      within(inspector).getByText("Advanced item details").closest("details")?.open,
    ).toBe(false);
    await act(async () => fireEvent.click(buyButton(view)));
    expect(purchase).toHaveBeenCalledWith({
      itemId: TUTORIAL_ITEM_ID,
      stack: EXPRESS_TRIALS_SHURIKEN,
      villageId: "village",
    });
    expect(completeTutorialAction).toHaveBeenCalledWith("buyItem");
  });

  it("keeps the price, balance and quantity lit around the tutorial's Buy", () => {
    tutorialStep = { id: "tools-buy-shuriken", page: "/itemshop" };
    const view = renderShop();
    fireEvent.click(view.getByRole("button", { name: /Shuriken/ }));
    const buy = buyButton(view);
    const inspector = buyWindow(view, "Shuriken");
    const place = (element: Element, height: number) => {
      element.getBoundingClientRect = () =>
        new DOMRect(16, 100, window.innerWidth - 32, height);
    };
    const purchaseArea = buy.closest("[data-spotlight-panel]") as HTMLElement;
    expect(within(purchaseArea).getByText("45 ryo each")).toBeTruthy();
    expect(within(purchaseArea).getByText(/^You have .* ryo$/)).toBeTruthy();
    expect(within(purchaseArea).getByLabelText("How many to buy")).toBeTruthy();
    place(purchaseArea, window.innerHeight * 0.4);
    // The whole item is lit while it leaves enough of the screen dimmed.
    place(inspector, window.innerHeight * 0.5);
    expect(getSpotlightPanel(buy)?.height).toBe(window.innerHeight * 0.5 + 12);
    // On a small phone, or with the details unfolded, what the purchase needs stays lit.
    place(inspector, window.innerHeight * 1.5);
    expect(getSpotlightPanel(buy)?.height).toBe(window.innerHeight * 0.4 + 12);
  });

  it("sorts the Black Market by price in the currency it sells for", async () => {
    pageItems = [
      item({ id: "a", name: "A", cost: 100, repsCost: 50 }),
      item({ id: "b", name: "B", cost: 10, repsCost: 90 }),
      item({ id: "c", name: "C", cost: 50, repsCost: 10 }),
    ];
    const view = renderShop({ minRepsCost: 1 });
    await inFilters(view, (filters) => {
      fireEvent.click(filters.getByRole("button", { name: "Price" }));
    });
    expect(names(view)).toEqual(["C", "A", "B"]);
  });

  it("shows the ryo discount the price actually gets", () => {
    vi.spyOn(shop, "getShopDiscounts").mockReturnValue([
      { label: "village structures", value: 60 },
      { label: "ANBU membership", value: 50 },
    ]);
    const view = renderShop();
    fireEvent.click(view.getByRole("button", { name: /Bow/ }));
    const inspector = buyWindow(view, "Bow");
    expect(inspector.textContent).toContain(
      "95% off 300 ryo: village structures 60%, ANBU membership 50%",
    );
    expect(inspector.textContent).toContain("Buy for 15 ryo");
  });

  it("sends one purchase however often Buy is pressed", () => {
    purchase.mockImplementationOnce(() => {});
    const view = renderShop();
    fireEvent.click(view.getByRole("button", { name: /Bow/ }));
    fireEvent.click(buyButton(view));
    fireEvent.click(buyButton(view));
    expect(purchase).toHaveBeenCalledTimes(1);
  });

  it("keeps the buy window accessible when the player wakes up", () => {
    const awake = vi.spyOn(routing, "useAwake").mockReturnValue(false);
    const view = renderShop();
    awake.mockReturnValue(true);
    view.rerender(<ShopCatalog userData={user} defaultType="WEAPON" />);
    fireEvent.click(view.getByRole("button", { name: /Bow/ }));
    expect(view.getByRole("dialog", { name: "Bow" })).toBeTruthy();
  });

  it("keeps the Card Master stall in its own layout", () => {
    vi.spyOn(pagination, "useInfinitePagination").mockImplementation(() => undefined);
    const view = renderAnyShop({
      cardStall: true,
      title: "Card Master",
      defaultType: "CONSUMABLE",
      restrictTypes: ["CONSUMABLE", "CARD"],
    });
    expect(view.getByRole("region", { name: "Card Master" })).toBeTruthy();
    expect(view.getByRole("tab", { name: "Packs" })).toBeTruthy();
    expect(view.queryByRole("list", { name: "Shop items" })).toBeNull();
    expect(catalogQuery).toHaveBeenLastCalledWith(
      expect.objectContaining({ kessenGoods: "only" }),
      expect.anything(),
    );
  });

  it("buys at the Card Master stall in the stall's own window", async () => {
    remaining = 1;
    pageItems = [
      item({
        id: "kessen-pack-paper",
        name: "Paper Bundle",
        itemType: "CONSUMABLE",
        cost: 250,
        canStack: true,
        stackSize: 50,
        purchaseLimit: 1,
        purchaseLimitPeriod: "DAILY",
      }),
    ];
    vi.spyOn(pagination, "useInfinitePagination").mockImplementation(() => undefined);
    const view = renderAnyShop({
      cardStall: true,
      defaultType: "CONSUMABLE",
      restrictTypes: ["CONSUMABLE", "CARD"],
    });
    fireEvent.click(view.getByRole("button", { name: /Paper Bundle/ }));
    const stall = within(buyWindow(view, "Buy Paper Bundle"));
    expect(stall.getByText("How bundles work")).toBeTruthy();
    expect(stall.getByText("1 of 1 left today")).toBeTruthy();
    expect(stall.queryByRole("button", { name: /^Max/ })).toBeNull();
    await act(async () => fireEvent.click(buyButton(view)));
    expect(purchase).toHaveBeenCalledWith({
      itemId: "kessen-pack-paper",
      stack: 1,
      villageId: "village",
    });
    expect(view.queryByRole("dialog")).toBeNull();
    expect(patchAllowances).toHaveBeenCalledTimes(1);
  });

  it("leaves Kessen cards and packs to the Card Master stall", () => {
    renderShop();
    expect(catalogQuery).toHaveBeenLastCalledWith(
      expect.objectContaining({ onlyInShop: true, kessenGoods: "exclude" }),
      expect.anything(),
    );
  });

  it("offers to try on gear from its details", () => {
    pageItems = [item({ id: "sword", name: "Sword", characterProfile: "katana" })];
    const view = renderShop();
    fireEvent.click(view.getByRole("button", { name: /Sword/ }));
    const tryOn = view.getByRole("button", { name: "Try on Sword" });
    expect(tryOn.className).toContain("h-[36px]");
    expect(tryOn.className).toContain("pointer-coarse:h-[44px]");
    expect(tryOn.className).not.toContain("text-xs");
  });

  it("shows how to earn silver in the catalog and with an item the player is short for", () => {
    pageItems = [
      item({ id: "cheap", name: "Charm", seichiSilverCost: 5 }),
      item({ id: "dear", name: "Relic", seichiSilverCost: 50 }),
    ];
    const view = renderShop({
      userData: { ...user, seichiSilver: 10 },
      minSeichiSilverCost: 1,
      catalog: { silverLabel: "silver", silverRoutes: <p>How to earn silver</p> },
    });
    expect(view.getAllByText("How to earn silver")).toHaveLength(1);
    fireEvent.click(view.getByRole("button", { name: /Relic/ }));
    expect(
      within(buyWindow(view, "Relic")).getByText("How to earn silver"),
    ).toBeTruthy();
    fireEvent.click(view.getByRole("button", { name: "Close item" }));
    fireEvent.click(view.getByRole("button", { name: /Charm/ }));
    expect(
      within(buyWindow(view, "Charm")).queryByText("How to earn silver"),
    ).toBeNull();
  });

  it("names the month for a monthly purchase limit", () => {
    remaining = 1;
    period = "MONTHLY";
    const view = renderShop();
    fireEvent.click(view.getByRole("button", { name: /Bow/ }));
    expect(buyWindow(view, "Bow").textContent).toContain(
      "this month, resets on the 1st (UTC)",
    );
  });
});
