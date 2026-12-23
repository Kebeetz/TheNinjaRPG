import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import {
  QueryClient,
  QueryClientProvider,
  type UseMutationOptions,
  useMutation,
} from "@tanstack/react-query";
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
import * as client from "@/app/_trpc/client";
import { auctionHouseLevelMessage } from "@/drizzle/constants";
import * as AuctionBidCache from "@/hooks/useAuctionBidCacheUpdate";
import * as ItemDetails from "@/layout/ItemWithEffects";
import { formatAuctionPerUnitLine } from "@/screens/auctionhouse/format";
import { AuctionDetailsDialog } from "@/screens/auctionhouse/ListingDetailsDialog";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../../setup/browserGlobals";
import { mockUserContextValue } from "../../setup/userContext";

type Bid = { auctionId: string; amount: number };
const placeBid = vi.fn((_input: Bid) => new Promise<never>(() => undefined));
const bidSnapshot = { listing: "listing-snapshot" };
const prepareBidUpdate = vi.fn(() => bidSnapshot);
const updateBid = vi.fn(async (_result: unknown, _snapshot: unknown) => {});
const updateUser = vi.fn(async (..._args: unknown[]): Promise<unknown> => true);
let queryClient: QueryClient;

const listingFor = (overrides: object = {}) => ({
  id: "listing",
  sellerId: "seller",
  status: "ACTIVE",
  listingType: "AUCTION",
  currencyType: "MONEY",
  currentPrice: 100,
  buyoutPrice: 500,
  bidderMinLevel: 1,
  bidderMaxLevel: 100,
  targetUserId: null,
  targetUser: null,
  expiresAt: new Date(Date.now() + 3_600_000),
  bids: [
    {
      id: "bid",
      bidderId: "viewer",
      amount: 100,
      status: "ACTIVE",
      createdAt: new Date(),
      bidder: null,
    },
  ],
  seller: { userId: "seller", username: "Seller", avatar: "/seller.webp" },
  quantity: 4,
  item: ore,
  userItem: { level: 1, experience: 0, durability: 0, imbuements: [] },
  ...overrides,
});

const ore = {
  id: "ore",
  name: "Ore",
  image: null,
  description: "",
  rarity: "COMMON",
  itemType: "MATERIAL",
  slot: "NONE",
  canStack: true,
  maxDurability: 0,
  effects: [],
};

const damage = (power: number) => ({ type: "damage", power, calculation: "formula" });

const sword = {
  ...ore,
  id: "sword",
  name: "Moon Sword",
  rarity: "EPIC",
  itemType: "WEAPON",
  weaponType: "SWORD",
  slot: "HAND",
  target: "OPPONENT",
  method: "SINGLE",
  canStack: false,
  canBeImbued: true,
  maxDurability: 80,
  effects: [{ ...damage(20), powerPerLevel: 0.5 }],
};

/** A lot with one worn, levelled sword. */
const swordLot = (overrides: object = {}) =>
  listingFor({
    item: sword,
    quantity: 1,
    userItem: { level: 10, experience: 0, durability: 15, imbuements: [] },
    ...overrides,
  });

/** What the viewer carries, for the comparison. */
let carried: object[] = [];

const renderDialog = (
  listing: object | null | undefined,
  user: object = {},
  utils: object = {},
) => {
  mockUserContextValue({
    data: { userId: "viewer", level: 20, bank: 1000, reputationPoints: 0, ...user },
    prepareUserUpdate: () => 7,
    updateUser,
    timeDiff: 0,
  } as never);
  vi.spyOn(AuctionBidCache, "useAuctionBidCacheUpdate").mockReturnValue({
    prepareBidUpdate,
    updateBid,
  } as never);
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => utils,
    bloodline: { getAllNames: { useQuery: () => ({ data: [] }) } },
    sageMode: { getAllNames: { useQuery: () => ({ data: [] }) } },
    skillTree: { getAllNames: { useQuery: () => ({ data: [] }) } },
    jutsu: { getEvolutions: { useQuery: () => ({ data: undefined }) } },
    item: {
      getAllNames: { useQuery: () => ({ data: [] }) },
      getEvolutions: { useQuery: () => ({ data: undefined }) },
      getUserItemsWithVariants: {
        useQuery: (_input: unknown, { enabled }: { enabled: boolean }) => ({
          data: enabled ? carried : undefined,
        }),
      },
    },
    auction: {
      getAuctionListing: {
        useQuery: () => ({
          data: listing,
          isPending: listing === undefined,
          isLoading: false,
        }),
      },
      placeBid: {
        useMutation: (options: UseMutationOptions<never, Error, Bid>) =>
          useMutation({ ...options, mutationFn: placeBid }),
      },
      cancelAuction: { useMutation: () => ({ mutate: vi.fn(), isPending: false }) },
    },
  });
  return render(
    <AppRouterContext.Provider value={{} as never}>
      <QueryClientProvider client={queryClient}>
        <AuctionDetailsDialog auctionId="listing" isOpen setIsOpen={vi.fn()} />
      </QueryClientProvider>
    </AppRouterContext.Provider>,
  );
};

const confirmation = () => screen.getByRole("alertdialog");

beforeEach(() => {
  installBrowserGlobals({ resizeObserver: true });
  vi.clearAllMocks();
  carried = [];
  queryClient = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  vi.spyOn(ItemDetails, "default").mockImplementation((() => null) as never);
});

afterEach(async () => {
  cleanup();
  await flushRadixFocus();
  queryClient.clear();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

it("keeps the loader visible while the initial listing request is paused", () => {
  renderDialog(undefined);
  expect(screen.getByRole("status", { name: "Loading" })).toBeDefined();
  expect(screen.queryByText("This auction is no longer available.")).toBeNull();
});

it("shows an unavailable auction when the viewer cannot access the listing", () => {
  renderDialog(null);
  expect(screen.getByText("This auction is no longer available.")).toBeDefined();
});

it("explains when a returned auction is missing its item", () => {
  renderDialog(listingFor({ item: null }));
  expect(screen.getByText("This auction is no longer available.")).toBeDefined();
  expect(
    screen.getByText("The item associated with this auction could not be found."),
  ).toBeDefined();
});

describe("bid and buyout confirmations", () => {
  it("confirms a raised bid with its per-unit price and the bid it replaces", async () => {
    renderDialog(listingFor());
    fireEvent.input(screen.getByPlaceholderText("Bid amount (whole numbers)"), {
      target: { value: "200" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Raise to" }));
    expect(within(confirmation()).getByRole("heading").textContent).toBe("Confirm Bid");
    expect(within(confirmation()).getByText(/Are you sure/).textContent).toBe(
      "Are you sure you want to place a bid of 200 ryo on this auction?50 ryo/unit · ×4Your current bid of 100 will be replaced.",
    );
    expect(
      within(confirmation()).getByRole("button", { name: "Cancel" }),
    ).toBeDefined();
    await act(async () => {
      fireEvent.click(
        within(confirmation()).getByRole("button", { name: "Confirm Bid" }),
      );
    });
    expect(placeBid.mock.calls.map((call) => call[0])).toEqual([
      { auctionId: "listing", amount: 200 },
    ]);
    await waitFor(() =>
      expect(within(confirmation()).getByRole("status").textContent).toBe("Submitting"),
    );
    const pending = within(confirmation()).getByRole("button", {
      name: "Submitting",
    }) as HTMLButtonElement;
    expect(pending.disabled).toBe(true);
    expect(pending.getAttribute("aria-busy")).toBe("true");
    expect(
      (
        within(confirmation()).getByRole("button", {
          name: "Cancel",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    fireEvent.keyDown(confirmation(), { key: "Escape" });
    expect(confirmation()).toBeDefined();
  });

  it("confirms a buyout at the listed price", async () => {
    renderDialog(listingFor({ bids: [] }));
    fireEvent.click(screen.getByRole("button", { name: "Buy it now — 500 ryo" }));
    expect(within(confirmation()).getByRole("heading").textContent).toBe(
      "Confirm Buyout",
    );
    expect(within(confirmation()).getByText(/Are you sure/).textContent).toBe(
      "Are you sure you want to buyout this auction for 500 ryo? This will immediately complete the auction and transfer the item to you.125 ryo/unit · ×4",
    );
    await act(async () => {
      fireEvent.click(
        within(confirmation()).getByRole("button", { name: "Confirm Buyout" }),
      );
    });
    expect(placeBid.mock.calls.map((call) => call[0])).toEqual([
      { auctionId: "listing", amount: 500 },
    ]);
    await waitFor(() =>
      expect(within(confirmation()).getByRole("status").textContent).toBe("Purchasing"),
    );
    expect(
      (
        within(confirmation()).getByRole("button", {
          name: "Purchasing",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
  });

  it("closes the confirmation once the bid lands, without waiting for caches to reconcile", async () => {
    const neverSettles = () => new Promise<void>(() => undefined);
    const inventory = vi.fn(neverSettles);
    updateBid.mockImplementationOnce(neverSettles);
    updateUser.mockImplementationOnce(neverSettles);
    const result = {
      success: true,
      message: "Buyout successful - auction completed",
      userDelta: { bank: -500 },
    };
    placeBid.mockImplementationOnce(() => Promise.resolve(result) as never);
    renderDialog(
      listingFor({ bids: [] }),
      {},
      { item: { getUserItems: { invalidate: inventory } } },
    );
    fireEvent.click(screen.getByRole("button", { name: "Buy it now — 500 ryo" }));
    await act(async () => {
      fireEvent.click(
        within(confirmation()).getByRole("button", { name: "Confirm Buyout" }),
      );
    });
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    await waitFor(() =>
      expect(queryClient.getMutationCache().getAll()[0]?.state.status).toBe("success"),
    );
    // The balance and both listing views reconcile against the snapshots taken at submit.
    expect(updateUser).toHaveBeenCalledWith(result, { revision: 7 });
    expect(updateBid).toHaveBeenCalledWith(result, bidSnapshot);
    // A buyout delivers the item, so the inventory reads it again.
    expect(inventory).toHaveBeenCalledTimes(1);
  });

  it("keeps the inventory cached after a bid that does not deliver the item", async () => {
    const inventory = vi.fn(async () => {});
    const result = {
      success: true,
      message: "Bid raised successfully",
      amountToDeduct: 100,
      userDelta: { bank: -100 },
      placedBid: { listingId: "listing", previousPrice: 100, currentPrice: 200 },
    };
    placeBid.mockImplementationOnce(() => Promise.resolve(result) as never);
    renderDialog(
      listingFor(),
      {},
      { item: { getUserItems: { invalidate: inventory } } },
    );
    fireEvent.input(screen.getByPlaceholderText("Bid amount (whole numbers)"), {
      target: { value: "200" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Raise to" }));
    await act(async () => {
      fireEvent.click(
        within(confirmation()).getByRole("button", { name: "Confirm Bid" }),
      );
    });
    await waitFor(() => expect(updateBid).toHaveBeenCalledWith(result, bidSnapshot));
    expect(updateUser).toHaveBeenCalledWith(result, { revision: 7 });
    expect(inventory).not.toHaveBeenCalled();
  });

  it("closes an idle confirmation on cancel", () => {
    renderDialog(listingFor({ currencyType: "REPUTATION" }), {
      reputationPoints: 1000,
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Buy it now — 500 reputation" }),
    );
    expect(within(confirmation()).getByText(/Are you sure/).textContent).toContain(
      "for 500 reputation?",
    );
    fireEvent.click(within(confirmation()).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(placeBid).not.toHaveBeenCalled();
  });
});

describe("viewer eligibility", () => {
  const notices = () => ({
    bidCard: screen.queryByText("Raise your bid") !== null,
    directLot: screen.queryByText(/You are not eligible to/) !== null,
    minLevel: screen.queryByText(auctionHouseLevelMessage) !== null,
    levelRange: screen.queryByText(/This auction only accepts/) !== null,
  });
  const none = { bidCard: false, directLot: false, minLevel: false, levelRange: false };

  it("lets an eligible viewer bid", () => {
    renderDialog(listingFor());
    expect(notices()).toEqual({ ...none, bidCard: true });
  });

  it("lets the targeted buyer of a direct lot bid", () => {
    renderDialog(
      listingFor({
        listingType: "DIRECT",
        targetUserId: "viewer",
        targetUser: { username: "Viewer", avatar: null },
      }),
    );
    expect(notices()).toEqual({ ...none, bidCard: true });
  });

  it("tells other viewers a direct lot is not theirs", () => {
    renderDialog(
      listingFor({
        listingType: "DIRECT",
        targetUserId: "other",
        targetUser: { username: "Other", avatar: null },
      }),
    );
    expect(notices()).toEqual({ ...none, directLot: true });
    expect(screen.getByText(/You are not eligible to/).textContent).toBe(
      "Direct lot for Other. You are not eligible to bid.",
    );
  });

  it("explains the auction house level requirement", () => {
    renderDialog(listingFor(), { level: 5 });
    expect(notices()).toEqual({ ...none, minLevel: true });
  });

  it("explains an auction's level range", () => {
    renderDialog(listingFor({ bidderMinLevel: 30, bidderMaxLevel: 40 }));
    expect(notices()).toEqual({ ...none, levelRange: true });
  });

  it("shows sellers, expired and closed lots no bidding controls", () => {
    renderDialog(listingFor({ sellerId: "viewer" }));
    expect(notices()).toEqual(none);
    cleanup();
    renderDialog(listingFor({ expiresAt: new Date(Date.now() - 1000) }));
    expect(notices()).toEqual(none);
    cleanup();
    renderDialog(listingFor({ status: "SOLD" }));
    expect(notices()).toEqual(none);
  });
});

describe("what the lot sells", () => {
  it("shows the listed copy at its level, beside the gear worn in its place", () => {
    carried = [
      {
        id: "kunai",
        equipped: "HAND_1",
        level: 1,
        experience: 0,
        durability: 80,
        imbuements: [],
        item: { ...sword, name: "Kunai", effects: [damage(10)] },
      },
    ];
    renderDialog(swordLot());
    expect(screen.getByRole("heading", { name: "Moon Sword" })).toBeTruthy();
    expect(screen.getByText("Epic sword")).toBeTruthy();
    expect(screen.getByText("Lv 10")).toBeTruthy();
    expect(screen.getByText("15 / 80")).toBeTruthy();
    expect(
      screen.getByRole("region", { name: "Compared with Kunai" }).textContent,
    ).toContain("better: 25");
  });

  it("puts the bid box above the details", () => {
    renderDialog(swordLot());
    const bid = screen.getByPlaceholderText("Bid amount (whole numbers)");
    const details = screen.getByRole("region", { name: "Details" });
    expect(
      bid.compareDocumentPosition(details) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("claims no level, wear or comparison for a lot that has ended", () => {
    carried = [{ ...swordLot().userItem, equipped: "HAND_1", item: sword }];
    renderDialog(swordLot({ status: "SOLD" }));
    expect(screen.queryByText("Lv 10")).toBeNull();
    expect(screen.queryByText("15 / 80")).toBeNull();
    expect(screen.queryByRole("region", { name: /^Compared with/ })).toBeNull();
    expect(screen.getByText(/are no longer known/)).toBeTruthy();
  });

  it("speaks of no lost level for an ended lot of something without levels", () => {
    renderDialog(listingFor({ status: "SOLD", item: { ...ore, maxDurability: 100 } }));
    expect(screen.queryByText(/are no longer known/)).toBeNull();
  });

  it("names no level or battle use for a thing without effects", () => {
    const scroll = { ...sword, itemType: "OTHER", weaponType: "NONE", effects: [] };
    renderDialog(swordLot({ item: scroll }));
    expect(screen.queryByText("Lv 10")).toBeNull();
    expect(screen.queryByText("Battle type")).toBeNull();
    cleanup();
    renderDialog(swordLot({ item: scroll, status: "SOLD" }));
    expect(screen.queryByText(/are no longer known/)).toBeNull();
  });

  it("names only what an ended lot's copy could have", () => {
    const lost = (item: object) => {
      renderDialog(swordLot({ item: { ...sword, ...item }, status: "SOLD" }));
      const text = screen.queryByText(/no longer known/)?.textContent;
      cleanup();
      return text;
    };
    expect(lost({})).toStartWith("The level and wear this lot had are no longer known");
    expect(lost({ slot: "THROWN" })).toStartWith(
      "The wear this lot had is no longer known",
    );
    expect(lost({ itemType: "CONSUMABLE", slot: "ITEM" })).toStartWith(
      "The wear this lot had is no longer known",
    );
    expect(lost({ maxDurability: 0 })).toStartWith(
      "The level this lot had is no longer known",
    );
    expect(lost({ slot: "THROWN", maxDurability: 0 })).toBeUndefined();
  });

  it("names the item in the window's title", () => {
    renderDialog(swordLot());
    expect(
      screen.getByRole("dialog", { name: "Auction Details: Moon Sword" }),
    ).toBeTruthy();
  });

  it("gives a cheap stack's price of one as exactly as the confirmation", () => {
    renderDialog(listingFor({ currentPrice: 1, buyoutPrice: null, quantity: 2500 }));
    const lot = screen.getByRole("region", { name: "Lot and pricing" });
    expect(within(lot).getByText("0.0004 ryo each")).toBeTruthy();
    expect(formatAuctionPerUnitLine(1, 2500, "MONEY")).toStartWith("0.0004 ryo/unit");
    expect(formatAuctionPerUnitLine(1, 9_999, "MONEY")).toStartWith("0.0001 ryo/unit");
  });

  it("gives the price of one beside a stack's size", () => {
    renderDialog(listingFor());
    const lot = screen.getByRole("region", { name: "Lot and pricing" });
    expect(within(lot).getByText("25 ryo each")).toBeTruthy();
    expect(within(lot).getByText("125 ryo each")).toBeTruthy();
    expect(screen.getAllByText(/×4/)).toHaveLength(1);
  });

  it("keeps the sheet of items with facts of their own", () => {
    renderDialog(listingFor({ item: { ...ore, isFarmSeed: true } }));
    expect(ItemDetails.default).toHaveBeenCalled();
    cleanup();
    vi.clearAllMocks();
    renderDialog(listingFor());
    expect(ItemDetails.default).not.toHaveBeenCalled();
  });

  it("starts that sheet without an empty head", () => {
    vi.spyOn(ItemDetails, "default").mockRestore();
    renderDialog(
      listingFor({
        item: { ...ore, isFarmSeed: true, description: "Grows into rice." },
      }),
    );
    const sheet = screen.getByText("Grows into rice.").parentElement;
    expect(sheet?.querySelector("hr, br")).toBeNull();
  });
});
