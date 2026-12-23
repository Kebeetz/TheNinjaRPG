"use client";

import { Search, SlidersHorizontal, Tag } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { TUTORIAL_ITEM_ID } from "@/drizzle/constants";
import type { Item, ItemType } from "@/drizzle/schema";
import { useLocalStorage } from "@/hooks/localstorage";
import { useTutorialStep } from "@/hooks/tutorial";
import ContentBox from "@/layout/ContentBox";
import Image from "@/layout/Image";
import { CHOSEN, MAIN_ACTION } from "@/layout/items/controls";
import { FilterChips } from "@/layout/items/FilterChips";
import { ItemTile } from "@/layout/items/ItemTile";
import { rarityLabel } from "@/layout/items/rarity";
import { ScrollStrip } from "@/layout/items/ScrollStrip";
import Loader from "@/layout/Loader";
import { QueryError } from "@/layout/QueryError";
import type { ShopProps } from "@/layout/Shop";
import { BuyWindow } from "@/layout/shop/BuyWindow";
import { ShopFilterWindow } from "@/layout/shop/ShopFilterWindow";
import { ShopPriceTag } from "@/layout/shop/ShopPriceTag";
import { cn } from "@/libs/shadui";
import type { ShopCurrency } from "@/libs/shop";
import {
  getShopDiscounts,
  isItemAvailableInStore,
  missingForPrices,
  shopItemDiscountFactor,
  shopItemPrices,
} from "@/libs/shop";
import type { ShopSort } from "@/libs/shopCatalog";
import {
  matchesShopFilters,
  NO_SHOP_FILTERS,
  SHOP_ART_WIDTH,
  SHOP_CHOICES,
  SHOP_SORTS,
  shopTypeChips,
  sortShopItems,
  toggled,
} from "@/libs/shopCatalog";
import { showMutationToast } from "@/libs/toast";
import { isTutorialItemBuyStep, isTutorialPageMatch } from "@/libs/tutorial";
import { useAwake, usePublicPathname } from "@/utils/routing";

/** Catalog rows per request; the whole catalog loads so it can be counted and sorted. */
const SHOP_CATALOG_PAGE_SIZE = 100;

/**
 * A shop's items as large tiles on every screen size: a tab per item type with its count, a
 * search, the filter window and the buy window.
 */
export const ShopCatalog: React.FC<ShopProps> = (props) => {
  const { userData, defaultType, minCost, minRepsCost, minSeichiSilverCost, catalog } =
    props;
  const silverCopy = SILVER_COPY[catalog?.silverLabel ?? "seichi"];
  const [selectedId, setSelectedId] = useState<string | undefined>(undefined);
  const returnFocusRef = useRef<HTMLButtonElement | null>(null);
  const filterRef = useRef<HTMLButtonElement>(null);
  const [tab, setTab] = useState<ShopTab>(defaultType);
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState(NO_SHOP_FILTERS);
  const [isFiltering, setIsFiltering] = useState(false);
  const [storedSort, setSort] = useLocalStorage<ShopSort>(
    `shop:sort:${userData.userId}`,
    "rarity",
  );
  const sort = SHOP_SORTS.some((option) => option.value === storedSort)
    ? storedSort
    : "rarity";
  const isAwake = useAwake(userData, { onUnavailable: props.onBack });
  const pathname = usePublicPathname();
  const { currentStep, completeTutorialAction } = useTutorialStep();
  // Shop also renders the souvenir and black-market catalogs; the tutorial pin
  // belongs only on the page its step points at, also when a host shows it elsewhere.
  const isItemBuyStep =
    isTutorialItemBuyStep(currentStep) &&
    isTutorialPageMatch(currentStep?.page, props.tutorialPage ?? pathname);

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
      eventItems: props.eventItems,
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
      placeholderData: (previousData) => previousData,
    },
  );

  // Load the rest of the catalog so tabs, counts and sorting cover every item. A failed
  // page stops here; the player retries from the message under the toolbar.
  useEffect(() => {
    if (hasNextPage && !isFetching && !isError && !isFetchNextPageError)
      void fetchNextPage();
  }, [hasNextPage, isFetching, isError, isFetchNextPageError, fetchNextPage]);

  if (!isAwake) return <Loader explanation="Redirecting because not awake" />;

  const discountsFor = (item: Pick<Item, "effects"> | null | undefined) =>
    getShopDiscounts(userData, userData.village?.structures, item);
  const wallet: Record<ShopCurrency, number> = {
    ryo: userData.money,
    rep: userData.reputationPoints,
    silver: userData.seichiSilver,
  };

  const loaded = (pages?.pages.flatMap((page) => page.data) ?? []).filter(
    (row) =>
      isItemAvailableInStore(row.expireFromStoreAt) &&
      (!props.restrictTypes?.length || props.restrictTypes.includes(row.itemType)),
  );
  const toRow = (item: Item) => {
    const factor = shopItemDiscountFactor(discountsFor(item));
    const prices = shopItemPrices(item, factor);
    return {
      item,
      prices,
      canAfford: missingForPrices(prices, wallet).length === 0,
      isDiscounted: item.cost > 0 && factor < 1,
      name: item.name,
      rarity: item.rarity,
      itemType: item.itemType,
    };
  };
  const rows = loaded.map(toRow);
  // Price sorting uses the currency this shop sells for; an item may also cost ryo.
  const sortCurrency: ShopCurrency = minSeichiSilverCost
    ? "silver"
    : minRepsCost
      ? "rep"
      : "ryo";
  const isLoadingMore =
    isFetching || (hasNextPage && !isError && !isFetchNextPageError);
  const tabs: { value: ShopTab; label: string; count: number }[] = [
    ...shopTypeChips(loaded),
    {
      value: "AFFORDABLE",
      label: "Affordable",
      count: rows.filter((row) => row.canAfford).length,
    },
  ];
  // A type that turns out to have nothing for sale falls back to everything.
  const activeTab =
    isLoadingMore || tabs.some((entry) => entry.value === tab) ? tab : "ALL";
  const query = search.trim().toLowerCase();
  const inTab = rows.filter(
    (row) =>
      row.name.toLowerCase().includes(query) &&
      (activeTab === "ALL" ||
        (activeTab === "AFFORDABLE" ? row.canAfford : row.itemType === activeTab)),
  );
  const shown = sortShopItems(
    inTab.filter((row) => matchesShopFilters(row.item, filters)),
    sort,
    (row) => row.prices.find((price) => price.currency === sortCurrency)?.amount ?? 0,
  );
  // The tutorial's item leads the list while its step is open.
  if (isItemBuyStep && tutorialItem) {
    const index = shown.findIndex((row) => row.item.id === TUTORIAL_ITEM_ID);
    const pinned = index >= 0 ? shown.splice(index, 1)[0] : toRow(tutorialItem);
    if (pinned) shown.unshift(pinned);
  }
  const filterChips = [
    ...filters.rarities.map((rarity) => ({
      key: rarity,
      label: rarityLabel[rarity],
      onRemove: () =>
        setFilters({ ...filters, rarities: toggled(filters.rarities, rarity) }),
    })),
    ...SHOP_CHOICES.flatMap(({ key, labelOf }) =>
      filters[key].map((value) => ({
        key: `${key}:${value}`,
        label: labelOf(value),
        onRemove: () => setFilters({ ...filters, [key]: toggled(filters[key], value) }),
      })),
    ),
  ];

  const selected =
    shown.find((row) => row.item.id === selectedId)?.item ??
    loaded.find((row) => row.id === selectedId) ??
    (tutorialItem?.id === selectedId ? tutorialItem : undefined);
  const discounts = discountsFor(selected);
  const listId =
    catalog?.listId === false
      ? undefined
      : (catalog?.listId ?? (props.eventItems ? undefined : "tutorial-itemshop"));

  return (
    <ContentBox
      title={props.title ?? "Item Shop"}
      subtitle={props.subtitle ?? "Gear and supplies"}
      defaultBackHref={props.defaultBackHref}
      onBack={props.onBack}
      initialBreak={props.initialBreak}
      padding={false}
      topRightContent={catalog?.headerExtra}
    >
      {catalog?.silverRoutes}
      {props.image && (
        <Image
          alt="page-image"
          src={props.image}
          width={512}
          height={195}
          className="w-full"
          priority={true}
        />
      )}
      <Tabs
        value={activeTab}
        onValueChange={(value) => {
          setTab(value as ShopTab);
          setSelectedId(undefined);
        }}
        className="@container/shop flex flex-col gap-[12px] p-3"
      >
        <div className="flex items-center gap-[8px]">
          <label className="border-input bg-background text-muted-foreground focus-within:ring-ring flex h-[36px] min-w-0 flex-1 items-center gap-[8px] rounded-[10px] border px-[10px] focus-within:ring-2 pointer-coarse:h-[44px]">
            <Search className="h-[16px] w-[16px] shrink-0" aria-hidden />
            <span className="sr-only">Search items</span>
            <input
              id={catalog?.searchId ?? "shop-catalog-search"}
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search items..."
              className="text-foreground h-full min-w-0 flex-1 bg-transparent text-[1.083rem] outline-none pointer-coarse:text-[16px]"
            />
          </label>
          <Button
            ref={filterRef}
            id={catalog?.filterTriggerId ?? "filter-item"}
            type="button"
            variant="outline"
            aria-haspopup="dialog"
            aria-label={`Filter and sort${filterChips.length ? `, ${filterChips.length} on` : ""}`}
            onClick={() => setIsFiltering(true)}
            className={cn(MAIN_ACTION, "bg-card shrink-0")}
          >
            <SlidersHorizontal className="h-[16px] w-[16px]" aria-hidden />
            Filter
          </Button>
        </div>
        {/* One row that scrolls on phones; where there is room the types wrap instead. */}
        {/* The open tab may arrive with the items, so their number counts as a change too. */}
        <ScrollStrip active={`${activeTab}:${tabs.length}`} noun="item types">
          <TabsList
            aria-label="Item category"
            className="w-max shrink-0 flex-nowrap justify-start gap-[2px] bg-transparent p-0 @xl/shop:w-full @xl/shop:shrink @xl/shop:flex-wrap"
          >
            {tabs.map(({ value, label, count }) => (
              <TabsTrigger
                key={value}
                value={value}
                className={cn(
                  "hover:text-foreground data-[state=active]:bg-muted/55 h-[36px] gap-[6px] rounded-[10px] px-[12px] text-[1.083rem] font-semibold underline-offset-4 focus-visible:underline focus-visible:ring-offset-0 focus-visible:ring-inset data-[state=active]:shadow-none pointer-coarse:h-[44px]",
                  value === activeTab && CHOSEN,
                )}
              >
                {label}{" "}
                <span className="text-[1rem] font-medium tabular-nums">{count}</span>
              </TabsTrigger>
            ))}
          </TabsList>
        </ScrollStrip>
        <FilterChips
          chips={filterChips}
          onClear={() => setFilters(NO_SHOP_FILTERS)}
          onTaken={() => filterRef.current?.focus()}
        />
        {(isError || isFetchNextPageError) && (
          <QueryError
            message="Some items could not load."
            onRetry={() => void (isFetchNextPageError ? fetchNextPage() : refetch())}
            isRetrying={isFetching}
          />
        )}
        <TabsContent value={activeTab} className="mt-0 flex flex-col gap-[10px]">
          <div className="text-muted-foreground flex flex-wrap items-center justify-between gap-x-[12px]">
            <p role="status">
              {isLoadingMore
                ? "Loading items..."
                : `${shown.length} ${shown.length === 1 ? "item" : "items"}`}
            </p>
            {shown.some((row) => row.isDiscounted) && (
              <p className="flex items-center gap-[5px]">
                <Tag className="h-[14px] w-[14px]" aria-hidden />
                Prices include your discounts
              </p>
            )}
          </div>
          {/* Two or four to a row, and never so wide that pictures outgrow SHOP_ART_WIDTH. */}
          {/* @xl is 432px (rem is 12px): phones keep two, the 650px centre column has four. */}
          <ul
            id={listId}
            aria-label="Shop items"
            className="mx-auto grid w-full max-w-4xl list-none grid-cols-2 gap-3 @xl/shop:grid-cols-4"
          >
            {shown.map((row) => (
              <li
                key={row.item.id}
                id={
                  row.item.id === TUTORIAL_ITEM_ID && selectedId !== TUTORIAL_ITEM_ID
                    ? "tutorial-itemshop-item"
                    : undefined
                }
                className="flex min-w-0"
              >
                <ItemTile
                  item={row.item}
                  artClassName={SHOP_ART}
                  artRenditionWidth={SHOP_ART_WIDTH}
                  isArtShaded={false}
                  opensWindow
                  onClick={(event) => {
                    returnFocusRef.current = event.currentTarget;
                    setSelectedId(row.item.id === selectedId ? undefined : row.item.id);
                  }}
                  note={
                    <ShopPriceTag
                      prices={row.prices}
                      wallet={wallet}
                      silverLabel={silverCopy.catalog}
                    />
                  }
                />
              </li>
            ))}
            {shown.length === 0 && (
              <li className="text-muted-foreground col-span-full py-10 text-center">
                {isLoadingMore ? (
                  <Loader explanation="Loading catalog" />
                ) : isError ? (
                  "Please retry loading the catalog."
                ) : loaded.length === 0 ? (
                  "Nothing for sale here right now."
                ) : (
                  "No items match. Try another category, or clear the search and filters."
                )}
              </li>
            )}
          </ul>
        </TabsContent>
      </Tabs>
      {isFiltering && (
        <ShopFilterWindow
          items={inTab.map((row) => row.item)}
          sort={sort}
          onSort={setSort}
          filters={filters}
          onFilters={setFilters}
          shownCount={shown.length}
          onClose={() => setIsFiltering(false)}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            filterRef.current?.focus();
          }}
        />
      )}
      {selected && (
        <BuyWindow
          key={selected.id}
          item={selected}
          userData={userData}
          ryoFactor={shopItemDiscountFactor(discounts)}
          discounts={discounts}
          silverName={silverCopy.purchase}
          silverRoutes={catalog?.silverRoutes}
          isStarterPurchase={isItemBuyStep && selected.id === TUTORIAL_ITEM_ID}
          returnFocusRef={returnFocusRef}
          onClose={() => setSelectedId(undefined)}
          onPurchased={(result, itemId) => {
            // The list scrolls far below the page's top, so the result is a toast here.
            showMutationToast(result);
            setSelectedId(undefined);
            if (isItemBuyStep && itemId === TUTORIAL_ITEM_ID)
              void completeTutorialAction("buyItem");
          }}
        />
      )}
    </ContentBox>
  );
};

/** Square art, so the picture is as wide as its tile. */
const SHOP_ART = "aspect-square @min-[600px]:aspect-square";

/** An item type with something for sale, everything, or what the player can pay for. */
type ShopTab = ItemType | "ALL" | "AFFORDABLE";

const SILVER_COPY = {
  seichi: { catalog: "seichi", purchase: "seichi silver" },
  silver: { catalog: "silver", purchase: "silver" },
} as const;
