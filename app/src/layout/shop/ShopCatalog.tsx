"use client";

import { Search, SlidersHorizontal, Tag } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { focusListOnRemoval, useShopCatalog } from "@/hooks/useShopCatalog";
import ContentBox from "@/layout/ContentBox";
import Image from "@/layout/Image";
import { focusFilterTool } from "@/layout/items/BackpackList";
import { FilterChips } from "@/layout/items/BagHeader";
import { CHOSEN, MAIN_ACTION } from "@/layout/items/controls";
import { rarityLabel } from "@/layout/items/ItemCard";
import { ItemTile } from "@/layout/items/ItemTile";
import Loader from "@/layout/Loader";
import { QueryError } from "@/layout/QueryError";
import type { ShopProps } from "@/layout/Shop";
import { BuyWindow } from "@/layout/shop/BuyWindow";
import { ShopFilterWindow } from "@/layout/shop/ShopFilterWindow";
import { ShopPriceTag } from "@/layout/shop/ShopPriceTag";
import { toggleRarity } from "@/libs/itemsPage";
import { cn } from "@/libs/shadui";
import {
  matchesShopFilters,
  NO_SHOP_FILTERS,
  SHOP_ART_WIDTH,
  SHOP_CHOICES,
  toggled,
} from "@/libs/shopCatalog";
import { useAwake } from "@/utils/routing";

/**
 * The wide shop: its goods as large tiles, a tab per item type with its count, a search, the
 * filter window and the buy window. Phones have a list of their own in `MobileShop`.
 */
export const ShopCatalog: React.FC<ShopProps> = (props) => {
  const { userData, catalog } = props;
  const returnFocusRef = useRef<HTMLButtonElement | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState(NO_SHOP_FILTERS);
  const [isFiltering, setIsFiltering] = useState(false);
  const {
    isLoaded,
    hasNextPage,
    isFetching,
    isError,
    retry,
    hasStock,
    categories,
    activeCategory,
    setCategory,
    categoryRows,
    withTutorialItem,
    sort,
    setSort,
    selected,
    setSelectedId,
    discountsFor,
    silverCopy,
    isStarterPurchase,
    onPurchased,
    listId,
    rowId,
  } = useShopCatalog(props);
  const isAwake = useAwake(userData, { onUnavailable: props.onBack });
  if (!isAwake) return <Loader explanation="Redirecting because not awake" />;

  // Loading goes on between two pages, and while the first one waits for a connection.
  const isLoading = isFetching || (!isError && (!isLoaded || hasNextPage));
  const query = search.trim().toLowerCase();
  const found = categoryRows.filter((row) =>
    row.item.name.toLowerCase().includes(query),
  );
  const shown = withTutorialItem(
    found.filter((row) => matchesShopFilters(row.item, filters)),
  );
  const filterChips = [
    ...filters.rarities.map((rarity) => ({
      key: rarity,
      label: rarityLabel[rarity],
      onRemove: () =>
        setFilters({ ...filters, rarities: toggleRarity(filters.rarities, rarity) }),
    })),
    ...SHOP_CHOICES.flatMap(({ key, labelOf }) =>
      filters[key].map((value) => ({
        key: `${key}:${value}`,
        label: labelOf(value),
        onRemove: () => setFilters({ ...filters, [key]: toggled(filters[key], value) }),
      })),
    ),
  ];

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
        value={activeCategory}
        onValueChange={(value) => {
          setCategory(value);
          setSelectedId(undefined);
        }}
        className="@container/shop flex flex-col gap-[12px] p-3"
      >
        <div ref={toolbarRef} className="flex items-center gap-[8px]">
          <label className="border-input bg-background text-muted-foreground focus-within:ring-ring flex h-[36px] min-w-0 flex-1 items-center gap-[8px] rounded-[10px] border px-[10px] focus-within:ring-2 pointer-coarse:h-[44px]">
            <Search className="h-[16px] w-[16px] shrink-0" aria-hidden />
            <span className="sr-only">Search items</span>
            <input
              id={catalog?.searchId ?? "shop-catalog-search"}
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search items..."
              // The frame around it shows the focus, also where a layout outlines fields.
              className="text-foreground text-scaled-13 h-full min-w-0 flex-1 bg-transparent outline-none! pointer-coarse:text-[max(16px,calc(16px*var(--font-scale)))]"
            />
          </label>
          <Button
            data-filter-tool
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
        <TabsList
          aria-label="Item category"
          className="justify-start gap-[2px] bg-transparent p-0"
        >
          {categories.map(({ value, label, count }) => (
            <TabsTrigger
              key={value}
              value={value}
              className={cn(
                "hover:text-foreground data-[state=active]:bg-muted/55 text-scaled-13 h-[36px] gap-[6px] rounded-[10px] px-[12px] font-semibold underline-offset-4 focus-visible:underline focus-visible:ring-offset-0 focus-visible:ring-inset data-[state=active]:shadow-none pointer-coarse:h-[44px]",
                value === activeCategory && CHOSEN,
              )}
            >
              {label} {/* Nothing is counted before anything has loaded. */}
              {isLoaded && (
                <span className="text-scaled-12 font-medium tabular-nums">{count}</span>
              )}
            </TabsTrigger>
          ))}
        </TabsList>
        <FilterChips
          chips={filterChips}
          onClear={() => setFilters(NO_SHOP_FILTERS)}
          onTaken={() => focusFilterTool(toolbarRef.current)}
        />
        {isError && (
          <QueryError
            message="Some items could not load."
            onRetry={retry}
            isRetrying={isFetching}
          />
        )}
        <TabsContent value={activeCategory} className="mt-0 flex flex-col gap-[10px]">
          <div className="text-muted-foreground flex flex-wrap items-center justify-between gap-x-[12px]">
            <p role="status">
              {isLoading
                ? "Loading items..."
                : isError && shown.length === 0
                  ? ""
                  : `${shown.length} ${shown.length === 1 ? "item" : "items"}`}
            </p>
            {shown.some(({ item, prices }) =>
              prices.some(
                ({ currency, amount }) => currency === "ryo" && amount < item.cost,
              ),
            ) && (
              <p className="flex items-center gap-[5px]">
                <Tag className="h-[14px] w-[14px]" aria-hidden />
                Prices include your discounts
              </p>
            )}
          </div>
          {/* Two or four to a row, and never so wide that pictures outgrow SHOP_ART_WIDTH. */}
          {/* @xl is 432px (rem is 12px): narrower panels keep two, the 650px centre column has four. */}
          <ul
            ref={listRef}
            tabIndex={-1}
            id={listId}
            aria-label="Shop items"
            className="mx-auto grid w-full max-w-4xl list-none grid-cols-2 gap-3 @xl/shop:grid-cols-4"
          >
            {shown.map((row) => (
              <li
                key={row.item.id}
                ref={focusListOnRemoval}
                id={rowId(row.item)}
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
                    setSelectedId(row.item.id);
                  }}
                  note={
                    <ShopPriceTag
                      prices={row.prices}
                      missing={row.missing}
                      silverLabel={silverCopy.catalog}
                    />
                  }
                />
              </li>
            ))}
            {shown.length === 0 && (
              <li
                aria-hidden={isLoading}
                className="text-muted-foreground col-span-full py-10 text-center"
              >
                {isLoading ? (
                  <Loader explanation="Loading catalog" />
                ) : isError ? (
                  "Please retry loading the catalog."
                ) : !hasStock ? (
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
          rows={found}
          sort={sort}
          onSort={setSort}
          filters={filters}
          onFilters={setFilters}
          shownCount={shown.length}
          onClose={() => setIsFiltering(false)}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            focusFilterTool(toolbarRef.current);
          }}
        />
      )}
      {selected && (
        <BuyWindow
          key={selected.id}
          item={selected}
          userData={userData}
          discounts={discountsFor(selected)}
          silverCopy={silverCopy}
          silverRoutes={catalog?.silverRoutes}
          isStarterPurchase={isStarterPurchase}
          returnFocusRef={returnFocusRef}
          fallbackFocusRef={listRef}
          onClose={() => setSelectedId(undefined)}
          onPurchased={onPurchased}
        />
      )}
    </ContentBox>
  );
};

/** Square art, so the picture is as wide as its tile. */
const SHOP_ART = "aspect-square @min-[600px]:aspect-square";
