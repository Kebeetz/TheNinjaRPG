"use client";

import {
  BarChartBig,
  ChartCandlestick,
  ChartPie,
  FilePlus,
  ListChecks,
  MessageSquarePlus,
  PackagePlus,
  Search,
  SlidersHorizontal,
  SquarePen,
} from "lucide-react";
import { useRef, useState } from "react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useContentListActions } from "@/hooks/useContentListActions";
import ContentBox from "@/layout/ContentBox";
import ItemDeleteControl from "@/layout/ItemDeleteControl";
import { getFilter, useFiltering } from "@/layout/ItemFiltering";
import { ItemCloneControl } from "@/layout/ItemWithEffects";
import { FilterChips } from "@/layout/items/BagHeader";
import { MAIN_ACTION } from "@/layout/items/controls";
import { ItemTile } from "@/layout/items/ItemTile";
import Link from "@/layout/Link";
import ListLoader from "@/layout/ListLoader";
import { QueryError } from "@/layout/QueryError";
import { itemKindWord } from "@/libs/itemStats";
import { isKessenPackId } from "@/libs/kessen/packs";
import { useInfinitePagination } from "@/libs/pagination";
import { cn } from "@/libs/shadui";
import {
  clearItemFilters,
  ItemFilterWindow,
  itemFilterChips,
} from "@/screens/manual/item/ItemFilterWindow";
import { canChangeContent, isStaffRole } from "@/utils/permissions";
import { useUserDataSelector } from "@/utils/UserContext";

/** Render the manual item screen independently of its route adapter. */
export function ManualItemsScreen() {
  // Settings
  const { data: role } = useUserDataSelector((u) => u.role);
  const canEdit = !!role && canChangeContent(role);
  const [isFiltering, setIsFiltering] = useState(false);
  const filterRef = useRef<HTMLButtonElement>(null);
  const [lastElement, setLastElement] = useState<HTMLLIElement | null>(null);

  const utils = api.useUtils();

  //Two-Way Filtering
  const state = useFiltering({ allShopStatus: true, persistKey: "manual-item" });

  // Data
  const {
    data: items,
    isFetching,
    isPending,
    errorUpdateCount,
    isError,
    isFetchNextPageError,
    refetch,
    fetchNextPage,
    hasNextPage,
  } = api.item.getAll.useInfiniteQuery(
    {
      limit: PAGE_SIZE,
      ...getFilter(state),
    },
    {
      enabled: state.cf.isReady,
      getNextPageParam: (lastPage) => lastPage.nextCursor,
    },
  );
  const allItems = items?.pages.flatMap((page) => page.data);
  useInfinitePagination({ fetchNextPage, hasNextPage, lastElement });

  const { onCreated, isOpeningCreated } = useContentListActions(
    refetch,
    "/manual/item/edit",
  );

  // Mutations
  const { mutate: create, isPending: load1 } = api.item.create.useMutation({
    onSuccess: onCreated,
  });

  // Remove deleted unlock tokens and their variants from content selectors.
  const onDeleted = () =>
    Promise.all([
      refetch(),
      utils.item.getAllNames.invalidate(),
      utils.item.getVariantNames.invalidate(),
    ]);

  // Derived
  const chips = itemFilterChips(state, canEdit);
  // A failed load that is tried again counts as pending, but keeps its notice. A list cleared
  // for another player view is pending too, without an error, and shows as loading.
  const isFirstLoad = !state.cf.isReady || (isPending && errorUpdateCount === 0);
  const hasFailed = isError || (isPending && errorUpdateCount > 0);
  const totalLoading = !state.cf.isReady || isFetching || load1;

  return (
    <>
      <ContentBox
        title="Items"
        subtitle="Content"
        defaultBackHref="/manual"
        topRightContent={
          <div className="flex flex-row gap-1">
            <Link href="/manual/item/balance">
              <Button id="item-statistics" hoverText="Balance Statistics">
                <ChartCandlestick className="h-6 w-6" />
              </Button>
            </Link>
            <Link href="/manual/item/completeness">
              <Button id="item-completeness" hoverText="Content Completeness">
                <ChartPie className="h-6 w-6" />
              </Button>
            </Link>
          </div>
        }
      >
        <p>
          In the treacherous world of ninja warfare, the mastery of jutsu alone is not
          enough to ensure victory. To become a truly formidable force, ninjas must
          harness the power of a diverse array of tools, weapons, and armor. These
          essential implements are instrumental in enhancing their combat prowess,
          aiding their strategic maneuvers, and providing crucial defense in the face of
          danger.
        </p>
      </ContentBox>
      <br />
      <ContentBox
        title="Database"
        initialBreak={true}
        subtitle="All known items"
        topRightContent={
          canEdit && (
            <div className="flex flex-row gap-2">
              <Button
                id={`create-${state.itemType}`}
                className="w-full"
                disabled={!state.cf.isReady || load1 || isOpeningCreated}
                loading={load1 || isOpeningCreated}
                onClick={() =>
                  create({
                    type: state.itemType !== "ANY" ? state.itemType : "WEAPON",
                  })
                }
              >
                <FilePlus className="mr-2 h-6 w-6" />
                New
              </Button>
              {/* Kessen card packs are consumables the Card Hall and its stall list. */}
              <Button
                id="create-kessen-pack"
                className="w-full"
                hoverText="New Kessen card pack"
                disabled={!state.cf.isReady || load1 || isOpeningCreated}
                onClick={() => create({ type: "CONSUMABLE", kessenPack: true })}
              >
                <PackagePlus className="mr-2 h-6 w-6" />
                Pack
              </Button>
              <Link href="/manual/item/mass_edit">
                <Button id="mass-edit-items" className="w-full">
                  <ListChecks className="mr-2 h-6 w-6" />
                  Edit
                </Button>
              </Link>
            </div>
          )
        }
      >
        <div className="@container flex flex-col gap-[12px]">
          <div className="flex items-center gap-[8px]">
            <label className="border-input bg-background text-muted-foreground focus-within:ring-ring flex h-[36px] min-w-0 flex-1 items-center gap-[8px] rounded-[10px] border px-[10px] focus-within:ring-2 pointer-coarse:h-[44px]">
              <Search className="h-[16px] w-[16px] shrink-0" aria-hidden />
              <span className="sr-only">Search items</span>
              <input
                type="search"
                value={state.name}
                onChange={(event) => state.cf.setters.name(event.target.value)}
                placeholder="Search items..."
                className="text-foreground h-full min-w-0 flex-1 bg-transparent text-[1.083rem] outline-none pointer-coarse:text-[16px]"
              />
            </label>
            <Button
              ref={filterRef}
              id="filter-item"
              type="button"
              variant="outline"
              aria-haspopup="dialog"
              aria-label={chips.length > 0 ? `Filter, ${chips.length} on` : "Filter"}
              disabled={!state.cf.isReady}
              onClick={() => setIsFiltering(true)}
              className={cn(MAIN_ACTION, "bg-card shrink-0")}
            >
              <SlidersHorizontal className="h-[16px] w-[16px]" aria-hidden />
              Filter
            </Button>
          </div>
          <FilterChips
            chips={chips}
            onClear={() => clearItemFilters(state)}
            onTaken={() => filterRef.current?.focus({ preventScroll: true })}
          />
          {isFirstLoad ? (
            <div role="status" aria-label="Loading items" className={GRID}>
              {SKELETON_TILES.map((key) => (
                <Skeleton
                  key={key}
                  className="bg-foreground/15 aspect-[4/5] rounded-[12px]"
                />
              ))}
            </div>
          ) : (
            <ul aria-label="Items" className={cn(GRID, "list-none")}>
              {allItems?.map((item, i) => (
                <li
                  key={item.id}
                  ref={i === allItems.length - 1 ? setLastElement : null}
                  className="flex min-w-0 flex-col"
                >
                  <div className="flex flex-1">
                    <ItemTile
                      item={item}
                      note={itemKindWord({ ...item, isPack: isKessenPackId(item.id) })}
                      tag={item.hidden ? "Hidden" : undefined}
                      href={`/manual/item/${item.id}`}
                      artRenditionWidth={ART_WIDTH}
                      isArtShaded={false}
                    />
                  </div>
                  {isStaffRole(role) && (
                    <StaffActions item={item} canEdit={canEdit} onDeleted={onDeleted} />
                  )}
                </li>
              ))}
            </ul>
          )}
          {hasFailed && (
            <QueryError
              message="Some items could not load."
              onRetry={() => void (isFetchNextPageError ? fetchNextPage() : refetch())}
              isRetrying={isFetching}
            />
          )}
          {!hasFailed && !isFetching && allItems?.length === 0 && (
            <p className="text-muted-foreground py-[24px] text-center">
              No items match. Try another search or fewer filters.
            </p>
          )}
        </div>
        <ListLoader
          initialLoading={false}
          loading={totalLoading && !isFirstLoad}
          explanation="Loading data"
        />
        {isFiltering && (
          <ItemFilterWindow
            state={state}
            canEdit={canEdit}
            // Known once the last page is in.
            shownCount={
              allItems && !hasNextPage && !isFetching && !isError
                ? allItems.length
                : undefined
            }
            onClose={() => setIsFiltering(false)}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              filterRef.current?.focus();
            }}
          />
        )}
      </ContentBox>
    </>
  );
}

/** What staff can do with an item, below its tile: editors change it, others suggest. */
const StaffActions = ({
  item,
  canEdit,
  onDeleted,
}: {
  item: { id: string; name: string; hidden: boolean };
  canEdit: boolean;
  onDeleted: () => unknown;
}) => (
  <div className="flex flex-wrap justify-center pt-[4px] [&>a]:flex [&>a]:h-[32px] [&>a]:w-[32px] [&>a]:items-center [&>a]:justify-center pointer-coarse:[&>a]:h-[44px] pointer-coarse:[&>a]:w-[44px] [&>button]:mr-0 [&>button]:h-[32px] [&>button]:w-[32px] [&>button]:justify-center pointer-coarse:[&>button]:h-[44px] pointer-coarse:[&>button]:w-[44px]">
    <Link
      href={`/manual/item/statistics/${item.id}`}
      aria-label={`Statistics of ${item.name}`}
    >
      <BarChartBig className="hover:text-foreground/50 h-6 w-6" />
    </Link>
    {canEdit ? (
      <>
        <ItemCloneControl source={{ id: item.id, name: item.name }} />
        <Link href={`/manual/item/edit/${item.id}`} aria-label={`Edit ${item.name}`}>
          <SquarePen className="hover:text-foreground/50 h-6 w-6" />
        </Link>
        <ItemDeleteControl
          item={{ id: item.id, name: item.name, hidden: item.hidden }}
          onDeleted={onDeleted}
        />
      </>
    ) : (
      <Link
        href={`/manual/item/edit/${item.id}`}
        aria-label={`Suggest a change to ${item.name}`}
        title="Suggest a change"
      >
        <MessageSquarePlus className="hover:text-foreground/50 h-6 w-6" />
      </Link>
    )}
  </div>
);

/** Rows of two, three or four tiles, so a load fills several of them. */
const PAGE_SIZE = 24;

/**
 * Two tiles to a row on phones, three in the classic centre column (about 630px inside the
 * box) and four where it is wider. The art is largest, some 235px high, where two tiles
 * share a box of just under 600px.
 */
const GRID =
  "grid grid-cols-2 gap-[12px] @min-[600px]:grid-cols-3 @min-[840px]:grid-cols-4";

/** Pixel width of the tiles' picture files, close to the largest art's on sharp screens. */
const ART_WIDTH = 400;

const SKELETON_TILES = Array.from({ length: 6 }, (_, index) => `tile-${index}`);
