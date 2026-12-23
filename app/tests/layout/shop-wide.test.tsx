import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import {
  onlineManager,
  QueryClient,
  QueryClientProvider,
  useMutation,
} from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, within } from "@testing-library/react";
import { getMutationKey } from "@trpc/react-query";
import type { ReactNode } from "react";
import * as client from "@/app/_trpc/client";
import { EXPRESS_TRIALS_SHURIKEN, TUTORIAL_ITEM_ID } from "@/drizzle/constants";
import * as tutorial from "@/hooks/tutorial";
import * as ContentBox from "@/layout/ContentBox";
import * as ContentImage from "@/layout/ContentImage";
import * as Image from "@/layout/Image";
import * as ItemShopFiltering from "@/layout/ItemShopFiltering";
import * as ItemWithEffects from "@/layout/ItemWithEffects";
import Shop from "@/layout/Shop";
import { getSpotlightPanel } from "@/layout/tutorial/Spotlight";
import * as pagination from "@/libs/pagination";
import * as shop from "@/libs/shop";
import * as toast from "@/libs/toast";
import type { UserWithRelations } from "@/server/api/routers/profile";
import * as routing from "@/utils/routing";
import * as UserContext from "@/utils/UserContext";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
  swapProperty,
} from "../setup/browserGlobals";
import { deferred } from "../setup/deferred";
import { stopClocks, waitOutSecondPress } from "../setup/secondPress";
import { mockUserContextValue } from "../setup/userContext";

const noOptions = { useQuery: () => ({ data: undefined }) };

type Purchase = { itemId: string; stack: number; villageId?: string | null };
type PurchaseResult = {
  success: boolean;
  message: string;
  userDelta?: { money: number };
};
type PurchaseOptions = {
  onMutate: (input: Purchase) => unknown;
  onSuccess: (result: PurchaseResult, input: Purchase, snapshot: unknown) => void;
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
let isAllowanceError = false;
let isListed = true;
let period = "DAILY";
const refetchAllowance = vi.fn();
const invalidateAllowance = vi.fn();
const invalidateItems = vi.fn();
const updateUser = vi.fn();
let tutorialStep: { id: string; page: string } | null = null;
const catalogQuery = vi.fn((_input: Record<string, unknown>, _options?: unknown) => ({
  data: { pages: [{ data: pageItems }] },
  isFetching: false,
  hasNextPage: false,
  fetchNextPage: vi.fn(),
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
let isPhone = false;
const widthListeners = new Set<(event: { matches: boolean }) => void>();
let restoreMatchMedia: () => void;
/** Resizes the screen across the width where the phone's shop takes over. */
const turn = (toPhone: boolean) => {
  isPhone = toPhone;
  act(() => {
    for (const listener of [...widthListeners]) listener({ matches: toPhone });
  });
};
const purchase = vi.fn((input: Purchase) => {
  const snapshot = purchaseOptions.onMutate(input);
  purchaseOptions.onSuccess(purchaseResult, input, snapshot);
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

const renderShop = (props: Partial<Parameters<typeof Shop>[0]> = {}) => {
  const queryClient = new QueryClient();
  const shopWith = (changed: Partial<Parameters<typeof Shop>[0]> = {}) => (
    <Shop userData={user} defaultType="WEAPON" {...props} {...changed} />
  );
  const view = render(shopWith(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  });
  return {
    ...view,
    /** Reads the mocked queries again, with other props where given. */
    update: (changed?: Partial<Parameters<typeof Shop>[0]>) =>
      view.rerender(shopWith(changed)),
  };
};
/** Opens an item's window and waits until a press no longer belongs to the one on the tile. */
const open = (view: ReturnType<typeof render>, name: string) => {
  fireEvent.click(view.getByRole("button", { name: new RegExp(`^${name}`) }));
  waitOutSecondPress();
  return view.getByRole("dialog");
};
const buyWindow = (view: ReturnType<typeof render>, name: string) =>
  view.getByRole("dialog", { name });
const buyButton = (view: ReturnType<typeof render>) =>
  within(view.getByRole("dialog")).getByRole<HTMLButtonElement>("button", {
    name: /^(Buy( for .*|ing…)?|Need .* more|Limit reached.*)$/,
  });
const quantityField = (view: ReturnType<typeof render>) =>
  view.getByRole("spinbutton", { name: "How many to buy" }) as HTMLInputElement;

/** Sends Bow's purchase and holds its reply. */
const startBowPurchase = (view: ReturnType<typeof render>) => {
  purchase.mockImplementationOnce(() => {});
  open(view, "Bow");
  fireEvent.click(buyButton(view));
  const options = purchaseOptions;
  const [input] = purchase.mock.calls[0]!;
  const snapshot = options.onMutate(input);
  return (result: PurchaseResult) => {
    act(() => options.onSuccess(result, input, snapshot));
  };
};
/** Runs purchases through the real mutation, as its pending state is shared by the shops. */
const sendPurchasesWith = (send: () => Promise<PurchaseResult>) =>
  Object.assign(client.api.item.buy, {
    useMutation: (options: PurchaseOptions) =>
      useMutation({
        ...options,
        mutationKey: getMutationKey(client.api.item.buy),
        mutationFn: send,
      } as never),
  });

beforeEach(() => {
  installBrowserGlobals({ resizeObserver: true, scrollIntoView: true });
  isPhone = false;
  widthListeners.clear();
  restoreMatchMedia = swapProperty(window, "matchMedia", () => ({
    matches: isPhone,
    addEventListener: (_: string, listener: (event: { matches: boolean }) => void) =>
      widthListeners.add(listener),
    removeEventListener: (_: string, listener: (event: { matches: boolean }) => void) =>
      widthListeners.delete(listener),
  }));
  vi.clearAllMocks();
  purchaseResult = { success: true, message: "Purchased" };
  remaining = null;
  period = "DAILY";
  isAllowanceError = false;
  isListed = true;
  tutorialStep = null;
  pageItems = catalog;
  carried = [];
  owned = undefined;
  rollOdds = {};
  localStorage.clear();
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({
      item: {
        getUserItems: { invalidate: invalidateItems },
        getPurchaseAllowance: { invalidate: invalidateAllowance },
        getPurchaseAllowances: { setData: patchAllowances },
      },
      kessen: { getHub: { invalidate: vi.fn() } },
      home: { getUserHome: { invalidate: vi.fn() } },
    }),
    bloodline: { getAllNames: noOptions },
    skillTree: { getAllNames: noOptions },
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
      getAllNames: { useQuery: () => ({ data: undefined }) },
      getUserItems: { useQuery: ownedQuery },
      getUserItemsWithVariants: { useQuery: inventoryQuery },
      getBloodlineRollOdds: { useQuery: () => rollOdds },
      getPurchaseAllowance: {
        useQuery: () => ({
          data: isListed
            ? { remaining, period, purchased: 0, limit: remaining === null ? null : 1 }
            : null,
          isError: isAllowanceError,
          refetch: refetchAllowance,
        }),
      },
      getPurchaseAllowances: { useQuery: () => ({ data: undefined }) },
      buy: {
        _def: () => ({ path: ["item", "buy"] }),
        useMutation: (options: PurchaseOptions) => {
          purchaseOptions = options;
          return { mutate: purchase, isPending: false };
        },
      },
    },
  });
  mockUserContextValue({
    prepareUserUpdate: () => 17,
    updateUser,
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
  // The phone's sheet lists an item's details with it.
  vi.spyOn(ItemWithEffects, "default").mockImplementation(() => null);
  vi.spyOn(ItemShopFiltering, "ItemShopFiltering").mockImplementation(() => null);
  vi.spyOn(pagination, "useInfinitePagination").mockImplementation(() => undefined);
});
afterEach(async () => {
  cleanup();
  await flushRadixFocus();
  onlineManager.setOnline(true);
  vi.restoreAllMocks();
  restoreMatchMedia();
  restoreBrowserGlobals();
});

describe("buy window", () => {
  it("says when a limited-time item leaves the shop", () => {
    pageItems = [
      item({ id: "fan", name: "Fan", expireFromStoreAt: "2999-12-31" }),
      item({ id: "bow", name: "Bow" }),
    ];
    const view = renderShop();
    open(view, "Fan");
    expect(buyWindow(view, "Fan").textContent).toContain(
      "Leaves the shop on 2999-12-31 (UTC)",
    );
    fireEvent.click(view.getByRole("button", { name: "Close item" }));
    open(view, "Bow");
    expect(buyWindow(view, "Bow").textContent).not.toContain("Leaves the shop");
  });

  it("links an item's details to its statistics, and staff to its editor", () => {
    const view = renderShop();
    open(view, "Bow");
    expect(view.getByRole("link", { name: "Statistics" }).getAttribute("href")).toBe(
      "/manual/item/statistics/bow",
    );
    expect(view.queryByRole("link", { name: /Edit|Suggest/ })).toBeNull();
    view.update({ userData: { ...user, role: "CONTENT" } });
    expect(view.getByRole("link", { name: "Edit item" }).getAttribute("href")).toBe(
      "/manual/item/edit/bow",
    );
  });

  it("says what is missing and does not offer to buy it", () => {
    const view = renderShop();
    open(view, "Axe");
    expect(buyButton(view).textContent).toBe("Need 8,000 ryo more");
    expect(buyButton(view).disabled).toBe(true);
    expect(view.getByRole("dialog").textContent).not.toContain("You will have");
  });

  it("only finishes the typed quantity on Enter, so the price is seen before buying", () => {
    const view = renderShop({ defaultType: "CONSUMABLE" });
    open(view, "Pill");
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

  it("keeps the window open with the server's message when a purchase is refused", async () => {
    purchaseResult = { success: false, message: "Inventory is full" };
    const view = renderShop({ defaultType: "CONSUMABLE" });
    open(view, "Pill");
    await act(async () => fireEvent.click(buyButton(view)));
    expect(within(buyWindow(view, "Pill")).getByRole("alert").textContent).toBe(
      "Inventory is full",
    );
    // The message stays beside the controls, so no toast repeats it.
    expect(toast.showMutationToast).toHaveBeenCalledWith(purchaseResult, {
      hideError: true,
    });
    // The limit may be what changed, so it is read again.
    expect(refetchAllowance).toHaveBeenCalledTimes(1);
    // Another quantity is another purchase, which the message says nothing about.
    fireEvent.click(view.getByRole("button", { name: "One more" }));
    expect(view.queryByText("Inventory is full")).toBeNull();
    expect(purchase).toHaveBeenCalledTimes(1);
  });

  it.each(["refused", "lost"])(
    "keeps the focus in the window when a purchase is %s, and the next Enter waits",
    async (outcome) => {
      const reply = deferred<PurchaseResult>();
      const send = vi.fn(() => reply.promise);
      sendPurchasesWith(send);
      const view = renderShop();
      const opened = open(view, "Bow");
      buyButton(view).focus();
      await act(async () => fireEvent.click(buyButton(view)));
      await act(flushRadixFocus);
      expect(buyButton(view).disabled).toBe(true);
      // The reply takes longer than a second press.
      waitOutSecondPress();
      await act(async () => {
        if (outcome === "lost") reply.reject(new Error("Failed to fetch"));
        else reply.resolve({ success: false, message: "Inventory is full" });
      });
      await act(flushRadixFocus);
      expect(buyButton(view).disabled).toBe(false);
      expect(document.activeElement).toBe(opened);
      await act(async () => fireEvent.keyDown(opened, { key: "Enter" }));
      expect(send).toHaveBeenCalledTimes(1);
      waitOutSecondPress();
      await act(async () => fireEvent.keyDown(opened, { key: "Enter" }));
      expect(send).toHaveBeenCalledTimes(2);
    },
  );

  it("buys several of a stackable item at once", async () => {
    const view = renderShop({ defaultType: "CONSUMABLE" });
    open(view, "Pill");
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
    open(view, "Pill");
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
    open(view, "Pill");
    fireEvent.click(view.getByRole("button", { name: "Max, 25" }));
    expect(view.getAllByRole("button", { pressed: true, name: /25/ })).toHaveLength(1);
  });

  it("keeps quick amounts within the purchase limit", () => {
    remaining = 12;
    const view = renderShop({ defaultType: "CONSUMABLE" });
    open(view, "Pill");
    expect(view.getByRole("button", { name: "10" })).toBeTruthy();
    expect(view.queryByRole("button", { name: "25" })).toBeNull();
    expect(view.getByRole("button", { name: "Max, 12" })).toBeTruthy();
    expect(buyWindow(view, "Pill").textContent).toContain("Bought 0 of 1 today (UTC)");
  });

  it("points to the store when the player is short of reputation", () => {
    pageItems = [item({ id: "ring", name: "Ring", repsCost: 5 })];
    const view = renderShop();
    open(view, "Ring");
    expect(buyButton(view).textContent).toBe("Need 5 reputation points more");
    expect(
      view.getByRole("link", { name: "Get reputation points" }).getAttribute("href"),
    ).toBe("/points");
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
    const refetch = vi.fn();
    rollOdds = { isError: true, refetch };
    const view = renderShop({ defaultType: "CONSUMABLE" });
    const opened = within(open(view, "Scroll"));
    expect(buyWindow(view, "Scroll").textContent).toContain("Could not load the odds.");
    expect(buyButton(view).disabled).toBe(true);
    fireEvent.click(opened.getByRole("button", { name: "Retry" }));
    expect(refetch).toHaveBeenCalledTimes(1);
    const emptyRoll = { rank: "A", successChance: 5, outcomes: [] };
    rollOdds = { data: [emptyRoll, { ...emptyRoll, rank: "S" }], refetch };
    view.update();
    expect(
      opened.getAllByText(/^No bloodlines are currently available for this roll\./),
    ).toHaveLength(3);
    expect(buyButton(view).disabled).toBe(true);
    // One reading brings every roll, so one button beside Buy is enough.
    fireEvent.click(opened.getByRole("button", { name: "Retry" }));
    expect(refetch).toHaveBeenCalledTimes(2);
    rollOdds = {
      data: [
        {
          rank: "A",
          successChance: 64,
          outcomes: [{ id: "lava", name: "Lava", chance: 64 }],
        },
      ],
    };
    view.update();
    expect(buyWindow(view, "Scroll").textContent).toContain("No new bloodline: 36%");
    expect(opened.queryByRole("button", { name: "Retry" })).toBeNull();
    expect(buyButton(view).disabled).toBe(false);
    // Retry is gone and the window has the focus, so a second Enter lands on it.
    fireEvent.keyDown(buyWindow(view, "Scroll"), { key: "Enter" });
    expect(purchase).not.toHaveBeenCalled();
    waitOutSecondPress();
    fireEvent.keyDown(buyWindow(view, "Scroll"), { key: "Enter" });
    expect(purchase).toHaveBeenCalledTimes(1);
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
    open(view, "Bow");
    const opened = buyWindow(view, "Bow");
    expect(opened.textContent).toContain("300 ryo");
    expect(opened.textContent).not.toMatch(/Shop price|Purchase limit/);
  });

  it("keeps every paragraph of a long description readable", () => {
    pageItems = [
      item({
        id: "manual",
        name: "Manual",
        description:
          "<p>First instruction.</p><p>Second instruction.</p><p>Third instruction.</p><p>Final instruction.</p>",
      }),
    ];
    const view = renderShop();
    open(view, "Manual");
    const description = buyWindow(view, "Manual").querySelector("[data-reading-text]");
    expect(description?.querySelectorAll("p")).toHaveLength(4);
    expect(description?.className).not.toContain("line-clamp");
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
    open(view, "Shuriken");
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
    open(view, "Shuriken");
    const buy = buyButton(view);
    const inspector = buyWindow(view, "Shuriken");
    const place = (element: Element, height: number) => {
      element.getBoundingClientRect = () =>
        new DOMRect(16, 100, window.innerWidth - 32, height);
    };
    // The lesson leaves a marked dialog undimmed and stands clear of its words.
    expect(buy.closest("[data-modal]")).toBe(inspector);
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

  it("shows the ryo discount the price actually gets", () => {
    vi.spyOn(shop, "getShopDiscounts").mockReturnValue([
      { label: "village structures", value: 60 },
      { label: "ANBU membership", value: 50 },
    ]);
    const view = renderShop();
    open(view, "Bow");
    const inspector = buyWindow(view, "Bow");
    expect(inspector.textContent).toContain(
      "Ryo discount −95% · village structures, ANBU membership",
    );
    expect(inspector.textContent).toContain("Buy for 15 ryo");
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
    const view = renderShop({
      cardStall: true,
      defaultType: "CONSUMABLE",
      restrictTypes: ["CONSUMABLE", "CARD"],
    });
    open(view, "Paper Bundle");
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

  it("offers to try on gear from its details", () => {
    pageItems = [item({ id: "sword", name: "Sword", characterProfile: "katana" })];
    const view = renderShop();
    open(view, "Sword");
    const tryOn = view.getByRole("button", { name: "Try on Sword" });
    expect(tryOn.className).toContain("h-[36px]");
    expect(tryOn.className).toContain("pointer-coarse:h-[44px]");
    expect(tryOn.className).not.toContain("text-xs");
  });

  it("buys with one press, closes the window and refreshes what changed", async () => {
    purchaseResult = { ...purchaseResult, userDelta: { money: -300 } };
    const view = renderShop();
    const opened = open(view, "Bow");
    expect(opened.textContent).toContain("You have 1,000 ryo");
    // The window is the confirmation, so it says what one says.
    expect(opened.textContent).toContain(
      "You will have 700 ryo left. Purchases cannot be undone.",
    );
    expect(buyButton(view).textContent).toBe("Buy for 300 ryo");
    await act(async () => fireEvent.click(buyButton(view)));
    expect(purchase).toHaveBeenCalledWith({
      itemId: "bow",
      stack: 1,
      villageId: "village",
    });
    expect(updateUser).toHaveBeenCalledWith(undefined, {
      revision: 17,
      delta: { money: -300 },
    });
    expect(invalidateItems).toHaveBeenCalledTimes(1);
    expect(invalidateAllowance).not.toHaveBeenCalled();
    expect(view.queryByRole("dialog")).toBeNull();
  });

  it("ignores a double tap or held Enter on the tile, then sends one purchase", () => {
    stopClocks();
    purchase.mockImplementationOnce(() => {});
    const view = renderShop();
    fireEvent.click(view.getByRole("button", { name: /^Bow/ }));
    const opened = view.getByRole("dialog");
    expect(document.activeElement).toBe(opened);
    fireEvent.click(buyButton(view));
    fireEvent.keyDown(opened, { key: "Enter" });
    waitOutSecondPress();
    fireEvent.keyDown(opened, { key: "Enter", repeat: true });
    expect(fireEvent.keyDown(buyButton(view), { key: "Enter", repeat: true })).toBe(
      false,
    );
    expect(purchase).not.toHaveBeenCalled();
    fireEvent.click(buyButton(view));
    fireEvent.click(buyButton(view));
    expect(purchase).toHaveBeenCalledTimes(1);
  });

  it("buys on Enter once open, unless a control has the focus", () => {
    const view = renderShop();
    const opened = open(view, "Bow");
    fireEvent.keyDown(view.getByRole("button", { name: "Close item" }), {
      key: "Enter",
    });
    expect(purchase).not.toHaveBeenCalled();
    fireEvent.keyDown(opened, { key: "Enter" });
    expect(purchase).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["the wide shop", {}],
    ["the Card Master", { cardStall: true, defaultType: "CONSUMABLE" as const }],
  ])(
    "sends a purchase at once without a connection instead of queueing it: %s",
    async (_, props) => {
      const send = vi.fn(() => Promise.reject(new Error("Failed to fetch")));
      sendPurchasesWith(send);
      const view = renderShop(props);
      open(view, "Bow");
      onlineManager.setOnline(false);
      await act(async () => fireEvent.click(buyButton(view)));
      await act(flushRadixFocus);
      expect(send).toHaveBeenCalledTimes(1);
      // The window can be used again; the provider's own handler reports the failure.
      expect(buyButton(view).textContent).toBe("Buy for 300 ryo");
      expect(buyButton(view).disabled).toBe(false);
    },
  );

  it("keeps a window that reopened in the same shop when the first one's purchase succeeds", () => {
    const awake = vi.spyOn(routing, "useAwake");
    const view = renderShop();
    const finish = startBowPurchase(view);
    awake.mockReturnValue(false);
    view.update();
    expect(view.queryByRole("dialog")).toBeNull();
    awake.mockReturnValue(true);
    view.update();
    finish(purchaseResult);
    expect(buyWindow(view, "Bow")).toBeTruthy();
  });

  it("blocks a second purchase of a reopened item until the first settles", async () => {
    const reply = deferred<PurchaseResult>();
    const send = vi.fn(() => reply.promise);
    sendPurchasesWith(send);
    const view = renderShop();
    open(view, "Bow");
    await act(async () => fireEvent.click(buyButton(view)));
    view.rerender(<p>Elsewhere</p>);
    await act(flushRadixFocus);
    view.update();
    open(view, "Bow");
    expect(buyButton(view).textContent).toBe("Buying…");
    expect(buyButton(view).disabled).toBe(true);
    await act(async () => reply.resolve(purchaseResult));
    await act(flushRadixFocus);
    expect(buyButton(view).textContent).toBe("Buy for 300 ryo");
    expect(buyButton(view).disabled).toBe(false);
    expect(send).toHaveBeenCalledTimes(1);
    expect(invalidateItems).toHaveBeenCalledTimes(1);
    expect(toast.showMutationToast).toHaveBeenCalledWith(purchaseResult, {
      hideError: false,
    });
  });

  it("stays open while its purchase runs, so a refusal stands beside Buy", async () => {
    const reply = deferred<PurchaseResult>();
    sendPurchasesWith(() => reply.promise);
    const view = renderShop();
    const opened = open(view, "Bow");
    await act(async () => fireEvent.click(buyButton(view)));
    await act(flushRadixFocus);
    const close = within(opened).getByRole<HTMLButtonElement>("button", {
      name: "Close item",
    });
    expect(close.disabled).toBe(true);
    fireEvent.keyDown(opened, { key: "Escape" });
    expect(buyWindow(view, "Bow")).toBeTruthy();
    await act(async () => reply.resolve({ success: false, message: "Sold out" }));
    await act(flushRadixFocus);
    expect(within(opened).getByRole("alert").textContent).toBe("Sold out");
    fireEvent.keyDown(opened, { key: "Escape" });
    expect(view.queryByRole("dialog")).toBeNull();
  });

  it("says when an item is no longer sold", () => {
    isListed = false;
    const view = renderShop();
    const opened = within(open(view, "Bow"));
    expect(opened.getByRole("alert").textContent).toBe(
      "This item is no longer available.",
    );
    expect(buyButton(view).disabled).toBe(true);
  });

  it("offers to read a purchase limit again that could not be read", () => {
    isAllowanceError = true;
    const view = renderShop();
    const opened = within(open(view, "Bow"));
    expect(opened.getByRole("alert").textContent).toContain(
      "Could not load purchase limits.",
    );
    expect(buyButton(view).disabled).toBe(true);
    fireEvent.click(opened.getByRole("button", { name: "Retry" }));
    expect(refetchAllowance).toHaveBeenCalledTimes(1);
    isAllowanceError = false;
    view.update();
    expect(buyButton(view).disabled).toBe(false);
    // Retry is gone and the window has the focus, so a second Enter lands on it.
    fireEvent.keyDown(buyWindow(view, "Bow"), { key: "Enter" });
    expect(purchase).not.toHaveBeenCalled();
    waitOutSecondPress();
    fireEvent.keyDown(buyWindow(view, "Bow"), { key: "Enter" });
    expect(purchase).toHaveBeenCalledTimes(1);
  });

  it("follows the balance while open", () => {
    const view = renderShop();
    open(view, "Bow");
    view.update({ userData: { ...user, money: 250 } });
    expect(buyButton(view).textContent).toBe("Need 50 ryo more");
    fireEvent.click(buyButton(view));
    expect(purchase).not.toHaveBeenCalled();
  });

  it("asks for a balance above zero even for an item sold for reputation", () => {
    pageItems = [item({ id: "ring", name: "Ring", repsCost: 5 })];
    const view = renderShop({
      userData: { ...user, money: -50, reputationPoints: 5 },
      minRepsCost: 1,
    });
    open(view, "Ring");
    expect(buyButton(view).textContent).toBe("Need 50 ryo more");
    expect(buyButton(view).disabled).toBe(true);
  });

  it("says how many of a stackable item the player owns, once that is known", () => {
    const stack = { itemId: "pill", quantity: 7, craftingFinishedAt: null };
    const view = renderShop();
    expect(ownedQuery).not.toHaveBeenCalled();
    const opened = open(view, "Pill");
    expect(opened.textContent).not.toContain("You own");
    owned = [stack, { ...stack, quantity: 5 }, { ...stack, itemId: "bow" }];
    view.update();
    expect(opened.textContent).toContain("You own 12");
    fireEvent.click(view.getByRole("button", { name: "Close item" }));
    expect(open(view, "Bow").textContent).not.toContain("You own");
  });

  it("reads the inventory once for a stackable weapon's owned amount and comparison", () => {
    pageItems = [item({ id: "kunai", name: "Kunai", canStack: true, stackSize: 50 })];
    carried = [
      { itemId: "kunai", quantity: 7, craftingFinishedAt: null, equipped: "NONE" },
    ];
    const view = renderShop();
    expect(open(view, "Kunai").textContent).toContain("You own 7");
    expect(ownedQuery.mock.calls.some(([, { enabled }]) => enabled)).toBe(false);
  });

  it("compares gear with the gear worn in its place, and only once it is opened", () => {
    const power = (amount: number) => [
      { type: "damage", power: amount, calculation: "formula" },
    ];
    pageItems = [
      item({
        id: "coat",
        name: "Coat",
        itemType: "ARMOR",
        slot: "CHEST",
        effects: power(20),
      }),
    ];
    carried = [
      {
        id: "worn",
        equipped: "CHEST",
        level: 1,
        experience: 0,
        durability: 0,
        imbuements: [],
        item: item({ id: "vest", name: "Old Vest", effects: power(10) }),
      },
    ];
    const view = renderShop();
    expect(inventoryQuery).not.toHaveBeenCalled();
    open(view, "Coat");
    const comparison = view.getByRole("region", { name: "Compared with Old Vest" });
    const [, damage] = within(comparison).getAllByRole("row");
    expect(damage?.textContent).toBe("Damage2010");
  });

  it("points to the bank, or to missions, when the player is short of ryo", () => {
    const view = renderShop({ userData: { ...user, bank: 50_000 } });
    expect(open(view, "Axe").textContent).toContain("50,000 ryo in your bank.");
    expect(view.getByRole("link", { name: "Open the bank" }).getAttribute("href")).toBe(
      "/bank",
    );
    view.update({ userData: user });
    expect(view.getByRole("link", { name: "Open the Mission Hall" })).toBeTruthy();
    fireEvent.click(view.getByRole("button", { name: "Close item" }));
    open(view, "Bow");
    expect(view.queryByRole("link", { name: /^Open the/ })).toBeNull();
  });

  it("shows how to earn silver with an item the player is short for", () => {
    pageItems = [
      item({ id: "cheap", name: "Charm", seichiSilverCost: 5 }),
      item({ id: "dear", name: "Relic", seichiSilverCost: 50 }),
    ];
    const view = renderShop({
      userData: { ...user, seichiSilver: 10 },
      minSeichiSilverCost: 1,
      catalog: { silverLabel: "silver", silverRoutes: <p>How to earn silver</p> },
    });
    const routes = within(open(view, "Relic")).getByText("How to earn silver");
    expect(buyButton(view).textContent).toBe("Need 40 silver more");
    // Unfolded they are long, so they scroll with the details and leave Buy in view.
    const foot = buyButton(view).closest("[data-spotlight-panel]");
    expect(foot?.contains(routes)).toBe(false);
    expect(foot?.previousElementSibling?.lastElementChild).toBe(routes);
    fireEvent.click(view.getByRole("button", { name: "Close item" }));
    expect(within(open(view, "Charm")).queryByText("How to earn silver")).toBeNull();
  });

  it("keeps the chosen quantity and blocks buying when the allowance drops", () => {
    remaining = 3;
    const view = renderShop();
    const opened = within(open(view, "Pill"));
    fireEvent.click(view.getByRole("button", { name: "One more" }));
    fireEvent.click(view.getByRole("button", { name: "One more" }));
    remaining = 1;
    view.update();
    expect(opened.getByRole("alert").textContent).toBe(
      "Quantity exceeds the current limit of 1.",
    );
    expect(quantityField(view).value).toBe("3");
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

  it("keeps an invalid draft and names no price for it", () => {
    const view = renderShop({ userData: { ...user, money: 10 } });
    const opened = open(view, "Pill");
    const less = view.getByRole("button", { name: "One less" }) as HTMLButtonElement;
    const more = view.getByRole("button", { name: "One more" }) as HTMLButtonElement;
    for (const value of ["51", "1.5", ""]) {
      fireEvent.input(quantityField(view), { target: { value } });
      expect(quantityField(view).value).toBe(value);
      expect(less.disabled).toBe(true);
      expect(more.disabled).toBe(true);
      expect(within(opened).getByRole("alert").textContent).toBe(
        "Enter a whole number from 1 to 50.",
      );
      expect(opened.textContent).not.toMatch(/NaN|20|Need|Mission Hall/);
      expect(buyButton(view).textContent).toBe("Buy");
      expect(buyButton(view).disabled).toBe(true);
    }
    fireEvent.input(quantityField(view), { target: { value: "3" } });
    fireEvent.click(more);
    expect(quantityField(view).value).toBe("4");
    expect(buyButton(view).textContent).toBe("Need 70 ryo more");
  });

  it("gives touch players full-size controls", () => {
    const view = renderShop();
    const opened = within(open(view, "Pill"));
    for (const control of [
      opened.getByRole("button", { name: "One less" }),
      opened.getByRole("spinbutton"),
      opened.getByRole("button", { name: "One more" }),
      opened.getByRole("button", { name: "10" }),
      opened.getByRole("button", { name: /^Max/ }),
    ])
      expect(control.className).toContain("pointer-coarse:h-[44px]");
    expect(opened.getByRole("button", { name: "Close item" }).className).toContain(
      "h-[44px]",
    );
    expect(buyButton(view).className).toContain("min-h-[44px]");
  });

  it("shows the item's full details straight away", () => {
    const view = renderShop();
    const opened = within(open(view, "Pill"));
    expect(opened.getByText("Common consumable")).toBeTruthy();
    expect(opened.getByRole("region", { name: "Details" }).textContent).toContain(
      "Stack size",
    );
    expect(opened.getByText("Restores a little chakra.")).toBeTruthy();
  });

  it.each([
    ["MATERIAL", "A material for crafting."],
    ["FURNITURE", "A decoration for your home."],
    ["OTHER", ""],
  ])("shows %s as a good, without battle facts or a level", (itemType, use) => {
    pageItems = [
      item({
        id: "good",
        name: "Good",
        itemType,
        slot: "NONE",
        canBeTraded: true,
        inShop: true,
      }),
    ];
    const view = renderShop();
    const details = within(open(view, "Good")).getByRole("region", { name: "Details" });
    expect(details.textContent).toContain(use);
    expect(details.textContent).toContain("Tradeable");
    expect(view.getByRole("dialog").textContent).not.toMatch(
      /Range|Target|Battle type|Lv |Shop price/,
    );
  });

  it("gives the focus back to the tile that opened the window last", async () => {
    const view = renderShop();
    open(view, "Bow");
    fireEvent.click(view.getByRole("button", { name: "Close item" }));
    await act(flushRadixFocus);
    open(view, "Axe");
    fireEvent.click(view.getByRole("button", { name: "Close item" }));
    await act(flushRadixFocus);
    expect(document.activeElement).toBe(view.getByRole("button", { name: /^Axe/ }));
  });

  it("keeps the Shuriken lesson off other items' Buy", () => {
    tutorialStep = { id: "tools-buy-shuriken", page: "/itemshop" };
    const view = renderShop();
    open(view, "Bow");
    expect(
      view.baseElement.querySelector("#tutorial-itemshop-confirmPurchase-proceed"),
    ).toBeNull();
    expect(
      view.baseElement.querySelector("#tutorial-itemshop-item")?.textContent,
    ).toContain("Shuriken");
  });

  it("reports a refusal at the Card Master stall in a toast once the shop is gone", () => {
    pageItems = [
      item({
        id: "kessen-pack-paper",
        name: "Bow Bundle",
        itemType: "CONSUMABLE",
        cost: 250,
      }),
    ];
    const view = renderShop({
      cardStall: true,
      defaultType: "CONSUMABLE",
      restrictTypes: ["CONSUMABLE", "CARD"],
    });
    const finish = startBowPurchase(view);
    expect(purchaseOptions).not.toHaveProperty("onError");
    view.rerender(<p>Elsewhere</p>);
    const refusal = { success: false, message: "Inventory is full" };
    finish(refusal);
    expect(toast.showMutationToast).toHaveBeenCalledWith(refusal, { hideError: false });
  });
});

describe("turning across the phone's width", () => {
  const starterBuy = (view: ReturnType<typeof render>) =>
    view.baseElement.querySelector<HTMLButtonElement>(
      isPhone ? "#tutorial-itemshop-buy" : "#tutorial-itemshop-confirmPurchase-proceed",
    )!;

  it.each([
    ["wide to phone", false],
    ["phone to wide", true],
  ])(
    "buys once, reports it and completes the lesson from %s",
    async (_name, startsOnPhone) => {
      tutorialStep = { id: "tools-buy-shuriken", page: "/itemshop" };
      const reply = deferred<PurchaseResult>();
      const send = vi.fn(() => reply.promise);
      sendPurchasesWith(send);
      isPhone = startsOnPhone;
      const view = renderShop();
      open(view, "Shuriken");
      fireEvent.click(starterBuy(view));
      if (startsOnPhone) {
        waitOutSecondPress();
        fireEvent.click(
          view.baseElement.querySelector("#tutorial-itemshop-confirmPurchase-proceed")!,
        );
      }
      await act(flushRadixFocus);
      expect(send).toHaveBeenCalledTimes(1);

      turn(!startsOnPhone);
      await act(flushRadixFocus);
      expect(view.queryByRole("dialog")).toBeNull();
      // The running purchase also blocks the item in the other layout.
      open(view, "Shuriken");
      expect(starterBuy(view).textContent).toBe("Buying…");
      expect(starterBuy(view).disabled).toBe(true);
      fireEvent.click(starterBuy(view));

      await act(async () => reply.resolve(purchaseResult));
      await act(flushRadixFocus);
      expect(send).toHaveBeenCalledTimes(1);
      expect(toast.showMutationToast).toHaveBeenCalledWith(purchaseResult, {
        hideError: false,
      });
      expect(completeTutorialAction).toHaveBeenCalledTimes(1);
      // Only the window that sent the purchase closes with it.
      expect(view.getByRole("dialog")).toBeTruthy();
      expect(starterBuy(view).disabled).toBe(false);
    },
  );

  it.each([
    ["wide to phone", false],
    ["phone to wide", true],
  ])("closes an open window and frees the page from %s", async (_name, onPhone) => {
    isPhone = onPhone;
    const view = renderShop({ defaultType: "CONSUMABLE" });
    open(view, "Pill");
    fireEvent.input(quantityField(view), { target: { value: "" } });
    turn(!onPhone);
    await act(flushRadixFocus);
    expect(view.queryByRole("dialog")).toBeNull();
    expect(document.body.style.pointerEvents).not.toBe("none");
    open(view, "Pill");
    expect(quantityField(view).value).toBe("1");
    expect(purchase).not.toHaveBeenCalled();
  });
});
