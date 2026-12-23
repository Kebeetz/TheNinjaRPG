"use client";

import { useRef, useState } from "react";
import { Label } from "@/components/ui/label";
import { MultiSelect } from "@/components/ui/multi-select";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { focusListOnRemoval, useShopCatalog } from "@/hooks/useShopCatalog";
import ContentBox from "@/layout/ContentBox";
import Image from "@/layout/Image";
import {
  getShopFilter,
  ItemShopFiltering,
  useShopFiltering,
} from "@/layout/ItemShopFiltering";
import Loader from "@/layout/Loader";
import { QueryError } from "@/layout/QueryError";
import type { ShopProps } from "@/layout/Shop";
import { ShopInspector } from "@/layout/shop/ShopInspector";
import { ShopItemCard } from "@/layout/shop/ShopItemCard";
import type { ShopSort } from "@/libs/shopCatalog";
import { SHOP_SORTS } from "@/libs/shopCatalog";
import { useAwake } from "@/utils/routing";

/** Mobile shop catalog with local search, category counts and a purchase sheet. */
export const MobileShop: React.FC<ShopProps> = (props) => {
  const { userData, defaultType, catalog } = props;
  const returnFocusRef = useRef<HTMLButtonElement | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const categoryId = `${catalog?.searchId ?? "shop-catalog-search"}-category`;
  const [searchIds, setSearchIds] = useState<string[]>([]);
  const filteringState = useShopFiltering(defaultType);
  const {
    name: _name,
    itemType: _itemType,
    ...queryFilter
  } = getShopFilter(filteringState);
  const {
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
    wallet,
    silverCopy,
    isStarterPurchase,
    onPurchased,
    listId,
    rowId,
  } = useShopCatalog(props, queryFilter);
  const isAwake = useAwake(userData, { onUnavailable: props.onBack });
  if (!isAwake) return <Loader explanation="Redirecting because not awake" />;

  const search = filteringState.name.trim().toLowerCase();
  const selectedIds = new Set(searchIds);
  const shown = withTutorialItem(
    categoryRows.filter(({ item }) =>
      selectedIds.size
        ? selectedIds.has(item.id)
        : item.name.toLowerCase().includes(search),
    ),
  );

  const inspector = selected && (
    <ShopInspector
      key={selected.id}
      item={selected}
      wallet={wallet}
      villageId={userData.villageId}
      discounts={discountsFor(selected)}
      silverCopy={silverCopy}
      silverRoutes={catalog?.silverRoutes}
      isStarterPurchase={isStarterPurchase}
      onClose={() => setSelectedId(undefined)}
      onPurchased={onPurchased}
    />
  );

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
      <div>
        <div className="flex flex-col gap-2 border-b p-2">
          <div className="flex items-center gap-3">
            <Label htmlFor={categoryId}>Category</Label>
            <Select
              value={activeCategory}
              onValueChange={(value) => {
                setCategory(value);
                setSearchIds([]);
              }}
            >
              <SelectTrigger
                id={categoryId}
                className="min-w-0 flex-1 pointer-coarse:h-[44px]"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {categories.map(({ value, label, count }) => (
                  <SelectItem key={value} value={value}>
                    {label} ({count})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex gap-2">
            <MultiSelect
              aria-label="Search items"
              placeholder="Search"
              compactSearch={{
                id: catalog?.searchId,
                value: filteringState.name,
                onChange: filteringState.setName,
              }}
              options={categoryRows.map(({ item }) => ({
                label: item.name,
                value: item.id,
              }))}
              selected={searchIds}
              onChange={setSearchIds}
            />
            <label className="text-muted-foreground flex items-center gap-1.5 text-xs">
              Sort
              <select
                value={sort}
                onChange={(event) => setSort(event.target.value as ShopSort)}
                className="bg-background text-foreground h-9 rounded-md border px-1.5 text-sm pointer-coarse:h-[44px]"
              >
                {SHOP_SORTS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <ItemShopFiltering
              state={filteringState}
              filterTriggerId={catalog?.filterTriggerId}
            />
          </div>
        </div>
        <p role="status" className="sr-only">
          {isFetching
            ? "Loading catalog…"
            : `${shown.length} ${shown.length === 1 ? "item" : "items"} shown`}
        </p>
        {isError && (
          <QueryError
            message="Some items could not load."
            onRetry={retry}
            isRetrying={isFetching}
            className="border-b px-3 py-2 text-sm"
          />
        )}
        <div>
          <ul
            ref={listRef}
            tabIndex={-1}
            id={listId}
            aria-label="Shop items"
            className="grid min-w-0 list-none grid-cols-[repeat(auto-fill,minmax(min(100%,13rem),1fr))] content-start gap-2 p-2"
          >
            {shown.map((row) => (
              <li key={row.item.id} ref={focusListOnRemoval} id={rowId(row.item)}>
                <ShopItemCard
                  item={row.item}
                  prices={row.prices}
                  missing={row.missing}
                  silverLabel={silverCopy.catalog}
                  isSelected={row.item.id === selected?.id}
                  onSelect={(event) => {
                    returnFocusRef.current = event.currentTarget;
                    setSelectedId(
                      row.item.id === selected?.id ? undefined : row.item.id,
                    );
                  }}
                />
              </li>
            ))}
            {shown.length === 0 && (
              <li
                aria-hidden={isFetching}
                className="text-muted-foreground col-span-full py-10 text-center text-sm"
              >
                {isFetching ? (
                  <Loader explanation="Loading catalog" />
                ) : isError ? (
                  "Please retry loading the catalog."
                ) : Object.keys(queryFilter).length > 0 ? (
                  "No items match. Try clearing or changing your filters."
                ) : !hasStock ? (
                  "Nothing for sale here right now."
                ) : (
                  "No items match. Try another category or clear the search."
                )}
              </li>
            )}
          </ul>
        </div>
      </div>
      <Sheet
        open={!!selected}
        onOpenChange={(open) => !open && setSelectedId(undefined)}
      >
        <SheetContent
          side="bottom"
          // The inspector draws its own close button in its header.
          showCloseButton={false}
          className="max-h-[85dvh] overflow-y-auto rounded-t-2xl p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] outline-none"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            (event.currentTarget as HTMLElement | null)?.focus();
          }}
          onCloseAutoFocus={(event) => {
            // A purchase can remove its own card from the Affordable list.
            const target = returnFocusRef.current?.isConnected
              ? returnFocusRef.current
              : listRef.current;
            if (!target) return;
            event.preventDefault();
            target.focus();
          }}
          // The sheet's strict containment would ignore the inspector's height; keep it
          // content-sized up to the maximum.
          style={{ contain: "layout paint" }}
        >
          {inspector}
        </SheetContent>
      </Sheet>
    </ContentBox>
  );
};
