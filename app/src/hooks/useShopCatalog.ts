import { useEffect, useState } from "react";
import { api } from "@/app/_trpc/client";
import { TUTORIAL_ITEM_ID } from "@/drizzle/constants";
import type { Item } from "@/drizzle/schema";
import { useLocalStorage } from "@/hooks/localstorage";
import { useTutorialStep } from "@/hooks/tutorial";
import type { ShopProps } from "@/layout/Shop";
import { itemTypeChips } from "@/libs/itemsPage";
import type { ShopCurrency } from "@/libs/shop";
import {
  getShopDiscounts,
  getShopWallet,
  isItemAvailableInStore,
  missingForPrices,
  shopItemDiscountFactor,
  shopItemPrices,
} from "@/libs/shop";
import type { ShopSort } from "@/libs/shopCatalog";
import { SHOP_SORTS, SILVER_COPY, sortShopItems } from "@/libs/shopCatalog";
import { isTutorialItemBuyStep, isTutorialPageMatch } from "@/libs/tutorial";
import { usePublicPathname } from "@/utils/routing";

/** Catalog rows per request; category counts include every page. */
const SHOP_CATALOG_PAGE_SIZE = 100;

/**
 * A shop's goods for the phone's list and the wide shop's tiles: every page of the catalog
 * with prices and what the player is short of, the categories with their counts, the
 * remembered order, the opened item and the tutorial's purchase.
 */
export const useShopCatalog = (
  {
    userData,
    defaultType,
    restrictTypes,
    minCost,
    minRepsCost,
    minSeichiSilverCost,
    eventItems,
    tutorialPage,
    catalog,
  }: ShopProps,
  /** What the server narrows the catalog to; a layout that filters the rows leaves it out. */
  serverFilter: Record<string, unknown> = {},
) => {
  const [selectedId, setSelectedId] = useState<string | undefined>(undefined);
  const [category, setCategory] = useState<string>(defaultType);
  const [storedSort, setSort] = useLocalStorage<ShopSort>(
    `shop:sort:${userData.userId}`,
    "rarity",
  );
  const sort = SHOP_SORTS.some((option) => option.value === storedSort)
    ? storedSort
    : "rarity";
  const pathname = usePublicPathname();
  const { currentStep, completeTutorialAction } = useTutorialStep();
  // Shop also renders the souvenir and black-market catalogs; the tutorial pin
  // belongs only on the page its step points at, also when a host shows it elsewhere.
  const isItemBuyStep =
    isTutorialItemBuyStep(currentStep) &&
    isTutorialPageMatch(currentStep?.page, tutorialPage ?? pathname);

  const { data: tutorialItem } = api.item.get.useQuery(
    { id: TUTORIAL_ITEM_ID },
    { enabled: isItemBuyStep },
  );
  const {
    data: pages,
    isFetching,
    isError,
    refetch,
    fetchNextPage,
    hasNextPage,
    isFetchNextPageError,
  } = api.item.getAll.useInfiniteQuery(
    {
      minCost,
      minRepsCost,
      minSeichiSilverCost,
      eventItems,
      ...serverFilter,
      onlyInShop: true,
      // Cards and packs sell only at the Card Master stall.
      kessenGoods: "exclude",
      excludeExpiredFromStore: true,
      limit: SHOP_CATALOG_PAGE_SIZE,
      hidden: false,
      maxLevel: userData.level,
    },
    {
      staleTime: Infinity,
      getNextPageParam: (lastPage) => lastPage.nextCursor,
    },
  );

  // Load the rest of the catalog so category counts and sorting cover every item. A failed
  // page stops here; the player retries from the message under the toolbar.
  useEffect(() => {
    if (hasNextPage && !isFetching && !isError) void fetchNextPage();
  }, [hasNextPage, isFetching, isError, fetchNextPage]);

  const discountsFor = (item: Item) =>
    getShopDiscounts(userData, userData.village?.structures, item);
  const wallet = getShopWallet(userData);
  const loaded = (pages?.pages.flatMap((page) => page.data) ?? []).filter(
    (row) =>
      isItemAvailableInStore(row.expireFromStoreAt) &&
      (!restrictTypes?.length || restrictTypes.includes(row.itemType)),
  );
  // An item may also cost ryo. Sort by the currency this shop sells for.
  const sortCurrency: ShopCurrency = minSeichiSilverCost
    ? "silver"
    : minRepsCost
      ? "rep"
      : "ryo";
  const rowFor = (item: Item) => {
    const prices = shopItemPrices(item, shopItemDiscountFactor(discountsFor(item)));
    return {
      item,
      prices,
      price: prices.find((price) => price.currency === sortCurrency)?.amount ?? 0,
      missing: missingForPrices(prices, wallet),
    };
  };
  const rows = loaded.map(rowFor);
  const categories = [
    { value: "ALL", label: "All", count: rows.length },
    ...itemTypeChips(rows),
    {
      value: "AFFORDABLE",
      label: "Affordable",
      count: rows.filter((row) => row.missing.length === 0).length,
    },
  ];
  const activeCategory = categories.some((entry) => entry.value === category)
    ? category
    : "ALL";
  const categoryRows = sortShopItems(
    rows.filter((row) =>
      activeCategory === "AFFORDABLE"
        ? row.missing.length === 0
        : activeCategory === "ALL" || row.item.itemType === activeCategory,
    ),
    sort,
  );
  /** Leads a narrowed list with the tutorial's item while its step is open. */
  const withTutorialItem = (list: typeof rows) => {
    if (!isItemBuyStep || !tutorialItem) return list;
    const pinned = list.find((row) => row.item.id === TUTORIAL_ITEM_ID);
    return [
      pinned ?? rowFor(tutorialItem),
      ...list.filter((row) => row.item.id !== TUTORIAL_ITEM_ID),
    ];
  };

  const selected =
    loaded.find((row) => row.id === selectedId) ??
    (tutorialItem?.id === selectedId ? tutorialItem : undefined);
  // An item that left the catalog must not reopen when it returns.
  if (selectedId && !selected) setSelectedId(undefined);

  return {
    isLoaded: !!pages,
    hasNextPage,
    isFetching,
    isError,
    retry: () => void (isFetchNextPageError ? fetchNextPage() : refetch()),
    /** Whether anything is for sale before the player narrows the list. */
    hasStock: loaded.length > 0,
    categories,
    activeCategory,
    setCategory,
    /** The open category's goods in the chosen order. */
    categoryRows,
    withTutorialItem,
    sort,
    setSort,
    selected,
    setSelectedId,
    discountsFor,
    wallet,
    silverCopy: SILVER_COPY[catalog?.silverLabel ?? "seichi"],
    isStarterPurchase: isItemBuyStep && selected?.id === TUTORIAL_ITEM_ID,
    /** Completes the tutorial's step once its item is bought. */
    onPurchased: (itemId: string) => {
      if (isItemBuyStep && itemId === TUTORIAL_ITEM_ID)
        void completeTutorialAction("buyItem");
    },
    listId:
      catalog?.listId === false
        ? undefined
        : (catalog?.listId ?? (eventItems ? undefined : "tutorial-itemshop")),
    /** Where the lesson points until its item is open. */
    rowId: (item: Item) =>
      item.id === TUTORIAL_ITEM_ID && selectedId !== TUTORIAL_ITEM_ID
        ? "tutorial-itemshop-item"
        : undefined,
  };
};

/**
 * Ref for a row of the list: a delayed balance refresh can remove the focused Affordable
 * item after its window closes, which then hands the focus to the list.
 */
export const focusListOnRemoval = (row: HTMLLIElement | null) => {
  if (!row) return;
  return () => {
    if (row.contains(document.activeElement))
      row.parentElement?.focus({ preventScroll: true });
  };
};
