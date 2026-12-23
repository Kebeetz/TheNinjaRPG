"use client";

import {
  Boxes,
  Diamond,
  FlaskConical,
  Gem,
  KeyRound,
  Lamp,
  Landmark,
  Layers,
  LayoutGrid,
  type LucideIcon,
  Search,
  Shapes,
  Shield,
  Shirt,
  SlidersHorizontal,
  Soup,
  Swords,
  Timer,
  TrendingDown,
  TrendingUp,
  Trophy,
  UserSearch,
  Wheat,
  XCircle,
} from "lucide-react";
import { useRef, useState } from "react";
import { api, type RouterInputs } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NumberInput } from "@/components/ui/number-input";
import {
  AUCTION_BIDDER_LEVEL_MAX,
  AUCTION_BIDDER_LEVEL_MIN,
  type AuctionListingState,
  ItemRarities,
  type ItemRarity,
  type ItemType,
  ItemTypes,
} from "@/drizzle/constants";
import { useLocalStorage } from "@/hooks/localstorage";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import Countdown from "@/layout/Countdown";
import { MAIN_ACTION } from "@/layout/items/controls";
import { FilterChips } from "@/layout/items/FilterChips";
import { FilterWindow } from "@/layout/items/FilterWindow";
import { ItemTile } from "@/layout/items/ItemTile";
import { rarityLabel } from "@/layout/items/rarity";
import Loader from "@/layout/Loader";
import { hasFortification } from "@/libs/fortify";
import { finishedImbuementItems, showsItemLevelBadge } from "@/libs/item";
import { itemKindWord } from "@/libs/itemStats";
import { isKessenGood } from "@/libs/kessen/cardSale";
import { isKessenPackId } from "@/libs/kessen/packs";
import { useInfinitePagination } from "@/libs/pagination";
import { cn } from "@/libs/shadui";
import {
  type AuctionListingRow,
  formatAuctionCurrency,
} from "@/screens/auctionhouse/format";
import {
  AuctionDetailsDialog,
  LotPrice,
  listedCopy,
  priceOfOne,
} from "@/screens/auctionhouse/ListingDetailsDialog";
import { capitalizeFirstLetter } from "@/utils/string";
import { useRequiredUserDataSelector } from "@/utils/UserContext";

/** Browse filtered auction lots and open details for the selected entry. */
export const AuctionListing: React.FC<AuctionListingProps> = ({
  selectedStatus,
  browseTab,
}) => {
  const [searchTerm, setSearchTerm] = useState("");
  const [sellerSearchTerm, setSellerSearchTerm] = useState("");
  const { timeDiff, data: userData } = useRequiredUserDataSelector((u) => ({
    userId: u.userId,
  }));

  // The kind, rarities and order are remembered per player, on every tab.
  const [storedFilters, setStoredFilters] = useLocalStorage<LotFilters>(
    `auction:filters:${userData?.userId}`,
    NO_FILTERS,
  );
  const filters = readLotFilters(storedFilters);
  const { sort, itemType, rarities } = filters;
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const filterButtonRef = useRef<HTMLButtonElement>(null);

  // State
  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const debouncedSearchTerm = useDebouncedValue(searchTerm);
  const debouncedSellerSearchTerm = useDebouncedValue(sellerSearchTerm);
  const debouncedMinPrice = useDebouncedValue(minPrice);
  const debouncedMaxPrice = useDebouncedValue(maxPrice);
  const isDebouncing =
    searchTerm !== debouncedSearchTerm ||
    sellerSearchTerm !== debouncedSellerSearchTerm ||
    minPrice !== debouncedMinPrice ||
    maxPrice !== debouncedMaxPrice;
  const [selectedAuction, setSelectedAuction] = useState<string | null>(null);
  const [showDialog, setShowDialog] = useState(false);
  const [lastElement, setLastElement] = useState<HTMLDivElement | null>(null);

  // Queries
  const parsedMinPrice = Number.parseFloat(debouncedMinPrice);
  const parsedMaxPrice = Number.parseFloat(debouncedMaxPrice);
  const search = {
    itemName: debouncedSearchTerm.trim() || undefined,
    sellerSearch: debouncedSellerSearchTerm.trim() || undefined,
    minPrice:
      debouncedMinPrice && Number.isFinite(parsedMinPrice)
        ? Math.max(0, parsedMinPrice)
        : undefined,
    maxPrice:
      debouncedMaxPrice && Number.isFinite(parsedMaxPrice)
        ? Math.max(0, parsedMaxPrice)
        : undefined,
    ...(browseTab === "MINE"
      ? { onlyMine: true as const, listingType: undefined, onlyBidOn: undefined }
      : browseTab === "MY_BIDS"
        ? { onlyBidOn: true as const, listingType: undefined, onlyMine: undefined }
        : {
            onlyMine: undefined,
            onlyBidOn: undefined,
            listingType: browseTab,
          }),
    itemType: itemType === "ALL" ? undefined : itemType,
    rarities: rarities.length > 0 ? rarities : undefined,
    // Ended lots have one order: the last to end first.
    sort: selectedStatus === "ACTIVE" ? sort : undefined,
    status: selectedStatus,
    limit: 10,
  };
  const {
    data: listings,
    isLoading,
    isPlaceholderData,
    isError,
    isFetching,
    isFetchNextPageError,
    refetch,
    fetchNextPage,
    hasNextPage,
  } = api.auction.getAuctionListings.useInfiniteQuery(search, {
    getNextPageParam: (lastPage) => lastPage.nextCursor,
    placeholderData: (previousData, previousQuery) => {
      const previousInput = previousQuery?.queryKey[1]?.input as
        | RouterInputs["auction"]["getAuctionListings"]
        | undefined;
      const isSameScope =
        browseTab === "MINE"
          ? previousInput?.onlyMine === true
          : browseTab === "MY_BIDS"
            ? previousInput?.onlyBidOn === true
            : previousInput?.listingType === browseTab;
      return previousInput?.status === selectedStatus && isSameScope
        ? previousData
        : undefined;
    },
    refetchInterval: 10000,
    refetchIntervalInBackground: false,
  });

  // Infinite pagination
  const isUpdatingFilters = isDebouncing || isPlaceholderData;
  useInfinitePagination({
    fetchNextPage,
    hasNextPage,
    lastElement: isUpdatingFilters ? null : lastElement,
  });

  // Flatten all pages data and filter out listings whose item no longer exists
  // (can happen if item was deleted between query time and render time). A lot that moved
  // to a later page while the pages loaded is shown once.
  const allListings = [
    ...new Map(
      listings?.pages
        .flatMap((page) => page.data)
        .filter((listing) => listing.item)
        .map((listing) => [listing.id, listing]),
    ).values(),
  ];

  // The kind and rarities that are on, each with a way to take it off
  const toggleRarity = (rarity: ItemRarity) =>
    setStoredFilters({
      ...filters,
      rarities: rarities.includes(rarity)
        ? rarities.filter((picked) => picked !== rarity)
        : [...rarities, rarity],
    });
  const clearFilters = () =>
    setStoredFilters({ ...filters, itemType: "ALL", rarities: [] });
  const chips = [
    ...LOT_KINDS.filter(({ value }) => value !== "ALL" && value === itemType).map(
      ({ value, label }) => ({
        key: value,
        label,
        onRemove: () => setStoredFilters({ ...filters, itemType: "ALL" }),
      }),
    ),
    ...rarities.map((rarity) => ({
      key: rarity,
      label: rarityLabel[rarity],
      onRemove: () => toggleRarity(rarity),
    })),
  ];

  // Only blame the filters for an empty result when one is actually set
  const hasFilters = Boolean(
    chips.length > 0 ||
      debouncedSearchTerm.trim() ||
      debouncedSellerSearchTerm.trim() ||
      debouncedMinPrice ||
      debouncedMaxPrice,
  );
  const emptyHeadline = hasFilters
    ? "No lots match your filters"
    : browseTab === "MINE"
      ? "You have no listings"
      : browseTab === "MY_BIDS"
        ? "You have no bids"
        : "No lots yet";

  return (
    <div>
      <div className="border-b py-3">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
          <div className="grid min-w-0 flex-1 gap-3 sm:grid-cols-2">
            <div className="min-w-0">
              <Label htmlFor="search">Search catalog</Label>
              <div className="relative mt-1">
                <Search className="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="search"
                  placeholder={
                    browseTab === "MINE"
                      ? "Search your listings by item…"
                      : "Search by item name…"
                  }
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="pl-10"
                />
              </div>
            </div>
            <div className="min-w-0">
              <Label htmlFor="search-seller">Search seller</Label>
              <div className="relative mt-1">
                <UserSearch className="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="search-seller"
                  placeholder="Seller username…"
                  value={sellerSearchTerm}
                  onChange={(e) => setSellerSearchTerm(e.target.value)}
                  className="pl-10"
                />
              </div>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2 sm:gap-3">
            <div className="w-[7.5rem]">
              <Label htmlFor="minPrice">Min</Label>
              <NumberInput
                id="minPrice"
                optional
                min={0}
                placeholder="0"
                value={minPrice}
                onTextChange={setMinPrice}
                className="mt-1"
              />
            </div>
            <div className="w-[7.5rem]">
              <Label htmlFor="maxPrice">Max</Label>
              <NumberInput
                id="maxPrice"
                optional
                min={0}
                placeholder="∞"
                value={maxPrice}
                onTextChange={setMaxPrice}
                className="mt-1"
              />
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-[8px] pt-3">
          <Button
            ref={filterButtonRef}
            variant="outline"
            aria-haspopup="dialog"
            onClick={() => setIsFilterOpen(true)}
            className={MAIN_ACTION}
          >
            <SlidersHorizontal className="h-[16px] w-[16px]" aria-hidden />
            Filter and sort
          </Button>
          {/* The wrapper lets a long row of chips break instead of widening the page. */}
          <div className="min-w-0">
            <FilterChips
              chips={chips}
              onClear={clearFilters}
              onTaken={() => filterButtonRef.current?.focus()}
            />
          </div>
        </div>
      </div>

      <div className="@container pt-3" aria-busy={isLoading || isUpdatingFilters}>
        {isUpdatingFilters && allListings.length > 0 && (
          <p role="status" className="text-muted-foreground text-sm">
            Updating lots…
          </p>
        )}
        {(isLoading || isUpdatingFilters) && allListings.length === 0 ? (
          <div className="flex min-h-[40vh] items-center justify-center">
            <Loader explanation={isLoading ? "Loading lots…" : "Updating lots…"} />
          </div>
        ) : allListings.length === 0 && !isError ? (
          <div className="flex min-h-[36vh] flex-col items-center justify-center rounded-xl border border-dashed bg-muted/20 px-6 py-16 text-center">
            <Landmark className="mb-3 h-12 w-12 text-muted-foreground opacity-60" />
            <p className="font-medium text-lg">{emptyHeadline}</p>
            <p className="mt-1 max-w-sm text-muted-foreground text-sm">
              {chips.length > 0
                ? "Try another item type or rarity, or clear the filters."
                : browseTab === "MINE"
                  ? debouncedSellerSearchTerm.trim()
                    ? "No listings match the seller search. Try clearing the seller filter."
                    : "You have no listings in this status. Use the + button to create one, or switch status above."
                  : browseTab === "MY_BIDS"
                    ? debouncedSellerSearchTerm.trim()
                      ? "No bids match the seller search. Try clearing the seller filter."
                      : "You have no bids in this status. Open Auctions and place a bid to see it here."
                    : debouncedSearchTerm.trim() || debouncedSellerSearchTerm.trim()
                      ? "Try clearing the item or seller search, widening the price range, or switch to another tab."
                      : hasFilters
                        ? "Try widening the price range, or switch to another tab."
                        : "Nothing is listed here in this status yet. Check another tab or come back later."}
            </p>
          </div>
        ) : allListings.length > 0 ? (
          <>
            {/* Two tiles on a phone, three in the classic centre column of about 650px,
                four where a layout is wider, so the art stays large in all of them. */}
            <ul className="grid list-none grid-cols-2 gap-[10px] @min-[480px]:grid-cols-3 @min-[600px]:gap-[14px] @min-[760px]:grid-cols-4">
              {allListings.map((listing) => (
                <li key={listing.id} className="flex min-h-0 min-w-0">
                  <AuctionLotCard
                    listing={listing}
                    timeDiff={timeDiff}
                    bidStanding={
                      browseTab === "MY_BIDS" && userData?.userId
                        ? getAuctionBidStanding(listing, userData.userId)
                        : undefined
                    }
                    onOpen={() => {
                      setSelectedAuction(listing.id);
                      setShowDialog(true);
                    }}
                  />
                </li>
              ))}
            </ul>
            <div ref={setLastElement} className="h-4" />
            {isLoading && allListings.length > 0 && (
              <div className="flex justify-center py-8">
                <Loader explanation="Loading more lots…" />
              </div>
            )}
          </>
        ) : null}
        {isError && !isUpdatingFilters && (
          <p role="alert">
            Could not load lots.{" "}
            <Button
              variant="outline"
              disabled={isFetching}
              onClick={() =>
                isFetchNextPageError ? void fetchNextPage() : void refetch()
              }
            >
              Retry
            </Button>
          </p>
        )}
      </div>

      {isFilterOpen && (
        <FilterWindow
          noun="lot"
          sorts={selectedStatus === "ACTIVE" ? LOT_SORTS : []}
          sort={sort}
          onSort={(value) => setStoredFilters({ ...filters, sort: value })}
          kinds={LOT_KINDS}
          kind={itemType}
          onKind={(value) => setStoredFilters({ ...filters, itemType: value })}
          rarities={LOT_RARITIES}
          pickedRarities={rarities}
          onRarity={toggleRarity}
          onClear={clearFilters}
          // Known once the last page is in.
          shownCount={
            listings && !hasNextPage && !isUpdatingFilters && !isError
              ? allListings.length
              : undefined
          }
          onClose={() => setIsFilterOpen(false)}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            filterButtonRef.current?.focus();
          }}
        />
      )}

      {selectedAuction && (
        <AuctionDetailsDialog
          key={selectedAuction}
          auctionId={selectedAuction}
          isOpen={showDialog}
          setIsOpen={setShowDialog}
          // A bid patches this search in place, which cannot move the lot to where its new
          // price belongs; without the search every list is read again.
          search={search.sort === "LOWEST_PRICE" ? undefined : search}
        />
      )}
    </div>
  );
};

/**
 * A lot as a tile: the listed copy's level, wear and stack size on its art, then what else
 * sets the copy apart, its prices, who sells it and how long it runs.
 */
const AuctionLotCard: React.FC<AuctionLotCardProps> = ({
  listing,
  timeDiff,
  bidStanding,
  onOpen,
}) => {
  const { item, quantity, bidderMinLevel, bidderMaxLevel, currencyType } = listing;
  const copy = listedCopy(listing);
  const isStack = item.canStack && quantity > 1;
  const imbuementCount = copy ? finishedImbuementItems(copy).length : 0;
  const extras = [
    imbuementCount > 0 &&
      `${imbuementCount} ${imbuementCount === 1 ? "imbuement" : "imbuements"}`,
    copy && hasFortification(copy) && "fortified",
  ].filter(Boolean);
  const showBidderLevelHint =
    listing.listingType === "AUCTION" &&
    (bidderMinLevel > AUCTION_BIDDER_LEVEL_MIN ||
      bidderMaxLevel < AUCTION_BIDDER_LEVEL_MAX);
  /** What one of a stack costs at this price. */
  const perUnit = (price: number) =>
    isStack && (
      <span className="block tabular-nums">
        {priceOfOne(price, quantity, currencyType)}
      </span>
    );

  return (
    <ItemTile
      item={item}
      level={copy && showsItemLevelBadge(item) ? copy.level : undefined}
      quantity={isStack ? quantity : undefined}
      wear={
        copy && item.maxDurability > 0 && !isKessenGood(item)
          ? { current: copy.durability, max: item.maxDurability }
          : undefined
      }
      onClick={onOpen}
      note={
        <>
          {bidStanding && <BidStandingBadge standing={bidStanding} />}
          <span className="block">
            {/* The tile itself reads the rarity out. */}
            <span aria-hidden>{rarityLabel[item.rarity]} </span>
            {lotKind(item)}
          </span>
          {extras.length > 0 && (
            <span className="block font-semibold">
              {capitalizeFirstLetter(extras.join(", "))}
            </span>
          )}
          {showBidderLevelHint && (
            <span className="block">
              Bidders: levels {bidderMinLevel}–{bidderMaxLevel}
            </span>
          )}
          <span className="mt-[5px] block">
            <LotPrice
              label="Current price"
              amount={listing.currentPrice}
              currencyType={currencyType}
              className="text-card-foreground text-[1.083rem]"
            />
          </span>
          {perUnit(listing.currentPrice)}
          {listing.buyoutPrice != null && (
            <>
              <span className="block tabular-nums">
                Buyout {formatAuctionCurrency(listing.buyoutPrice, currencyType)}
              </span>
              {perUnit(listing.buyoutPrice)}
            </>
          )}
          <span className="mt-[5px] block truncate">
            From {listing.seller?.username ?? "Unknown"}
          </span>
          {listing.listingType === "DIRECT" && (
            <span className="block truncate">
              Offered to {listing.targetUser?.username ?? "Unknown buyer"}
            </span>
          )}
          <span className="block tabular-nums">
            {listing.status === "ACTIVE" ? (
              <>
                <Timer
                  className="mr-[3px] inline h-[12px] w-[12px] align-[-2px]"
                  aria-hidden
                />
                <span className="sr-only">Ends in </span>
                <Countdown targetDate={listing.expiresAt} timeDiff={timeDiff} />
              </>
            ) : (
              capitalizeFirstLetter(listing.status)
            )}
          </span>
        </>
      }
    />
  );
};

/** The remembered choice, without anything this version of the game does not offer. */
const readLotFilters = (stored: unknown): LotFilters => {
  const saved = (stored ?? {}) as Partial<Record<keyof LotFilters, unknown>>;
  const savedRarities = Array.isArray(saved.rarities) ? saved.rarities : [];
  return {
    sort: LOT_SORTS.find(({ value }) => value === saved.sort)?.value ?? NO_FILTERS.sort,
    itemType:
      LOT_KINDS.find(({ value }) => value === saved.itemType)?.value ??
      NO_FILTERS.itemType,
    // In one order, so the same picks are the same search.
    rarities: ItemRarities.filter((rarity) => savedRarities.includes(rarity)),
  };
};

/** "sword", "card pack"; cards by the set they belong to. */
const lotKind = (item: AuctionListingRow["item"]) => {
  if (item.itemType === "CARD")
    return item.cardData?.variant === "FORBIDDEN" ? "Forbidden card" : "Kessen card";
  return itemKindWord({ ...item, isPack: isKessenPackId(item.id) }).toLowerCase();
};

/** How the viewer's own bid on a lot stands. */
const BidStandingBadge = ({ standing }: { standing: BidStanding }) => {
  const { label, Icon, className } = BID_STANDINGS[standing];
  return (
    <span
      className={cn(
        "text-card-foreground my-[3px] flex w-fit items-center gap-[4px] rounded-[6px] border px-[7px] font-bold",
        className,
      )}
    >
      <Icon className="h-[12px] w-[12px]" aria-hidden />
      {label}
    </span>
  );
};

function getAuctionBidStanding(
  listing: AuctionListingRow,
  userId: string,
): BidStanding {
  if (listing.listingType !== "AUCTION") {
    return "lost";
  }
  if (listing.status === "ACTIVE") {
    const lead = listing.bids[0];
    return lead?.bidderId === userId ? "winning" : "outbid";
  }
  if (listing.buyerId === userId) {
    return "won";
  }
  return "lost";
}

type BidStanding = "winning" | "outbid" | "won" | "lost";

const BID_STANDINGS: Record<
  BidStanding,
  { label: string; Icon: LucideIcon; className: string }
> = {
  winning: {
    label: "Winning",
    Icon: TrendingUp,
    className:
      "border-emerald-500/50 bg-emerald-500/10 text-emerald-900 dark:text-emerald-100",
  },
  outbid: {
    label: "Outbid",
    Icon: TrendingDown,
    className: "border-amber-500/50 bg-amber-500/10 text-amber-950 dark:text-amber-100",
  },
  won: {
    label: "Won",
    Icon: Trophy,
    className: "border-primary/40 bg-primary/10",
  },
  lost: {
    label: "Lost",
    Icon: XCircle,
    className: "border-muted-foreground/30 bg-muted/50",
  },
};

const LOT_SORTS: { value: LotFilters["sort"]; label: string }[] = [
  { value: "NEWEST", label: "Newest" },
  { value: "ENDING_SOON", label: "Ending soon" },
  { value: "LOWEST_PRICE", label: "Lowest price" },
  { value: "HIGHEST_LEVEL", label: "Highest level" },
];

/** Every item type, so a new one cannot be missing from the filter. */
const ITEM_TYPES: Record<ItemType, { label: string; icon: LucideIcon }> = {
  WEAPON: { label: "Weapons", icon: Swords },
  CONSUMABLE: { label: "Consumables", icon: FlaskConical },
  ARMOR: { label: "Armor", icon: Shield },
  ACCESSORY: { label: "Accessories", icon: Gem },
  MATERIAL: { label: "Materials", icon: Boxes },
  COOKING: { label: "Cooking", icon: Wheat },
  MEAL: { label: "Meals", icon: Soup },
  KEYSTONE: { label: "Keystones", icon: KeyRound },
  CRYSTAL: { label: "Crystals", icon: Diamond },
  FURNITURE: { label: "Furniture", icon: Lamp },
  COSMETIC: { label: "Cosmetics", icon: Shirt },
  CARD: { label: "Cards", icon: Layers },
  OTHER: { label: "Other", icon: Shapes },
};

const LOT_KINDS: { value: LotFilters["itemType"]; label: string; icon: LucideIcon }[] =
  [
    { value: "ALL", label: "All types", icon: LayoutGrid },
    ...ItemTypes.map((value) => ({ value, ...ITEM_TYPES[value] })),
  ];

/** Every rarity; lots load page by page, so none has a count. */
const LOT_RARITIES = ItemRarities.map((rarity) => ({ rarity }));

const NO_FILTERS: LotFilters = { sort: "NEWEST", itemType: "ALL", rarities: [] };

export type BrowseTab = "AUCTION" | "DIRECT" | "REQUEST" | "TRADE" | "MINE" | "MY_BIDS";

/** What the filter window sets. */
interface LotFilters {
  sort: NonNullable<RouterInputs["auction"]["getAuctionListings"]["sort"]>;
  itemType: ItemType | "ALL";
  rarities: ItemRarity[];
}

interface AuctionListingProps {
  selectedStatus: AuctionListingState;
  browseTab: Exclude<BrowseTab, "REQUEST" | "TRADE">;
}

type AuctionLotCardProps = {
  listing: AuctionListingRow;
  timeDiff: number;
  bidStanding?: BidStanding;
  onOpen: () => void;
};
