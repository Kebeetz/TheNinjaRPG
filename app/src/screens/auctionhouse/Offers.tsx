"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ChevronsUpDown, Plus, Search } from "lucide-react";
import { type ComponentProps, type ReactNode, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import type { z } from "zod";
import { api, type RouterInputs, type RouterOutputs } from "@/app/_trpc/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NumberInput } from "@/components/ui/number-input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  AUCTION_HOUSE_MIN_LEVEL,
  AUCTION_OFFER_MAX_RYO,
  type AuctionListingState,
  MAX_ITEM_STACK_SIZE,
} from "@/drizzle/constants";
import type { UserItemWithRelations } from "@/drizzle/schema";
import { useKessenCatalog } from "@/hooks/kessen/useKessenHub";
import { useKessenCardMoves } from "@/hooks/kessen/useKessenHubCache";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { MAIN_ACTION } from "@/layout/items/controls";
import { ItemRow } from "@/layout/items/ItemRow";
import { RyoAmount } from "@/layout/items/RyoAmount";
import Loader from "@/layout/Loader";
import { useInfinitePagination } from "@/libs/pagination";
import { showMutationToast } from "@/libs/toast";
import { formatUnitPrice } from "@/screens/auctionhouse/format";
import {
  ChosenStack,
  deliveryBlockReason,
  type ItemOption,
  ItemOptionList,
  offerBlockReason,
  StackRow,
  stackOptions,
  TradeItemDetails,
  TradeTile,
  tradeItemKind,
} from "@/screens/auctionhouse/TradeItems";
import { capitalizeFirstLetter } from "@/utils/string";
import { useRequiredUserDataSelector, useRequiredUserInfo } from "@/utils/UserContext";
import { createAuctionOfferSchema } from "@/validators/auction";

export function AuctionOffers({
  offerType,
  status,
}: {
  offerType: OfferType;
  status: AuctionListingState;
}) {
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(search);
  const [onlyMine, setOnlyMine] = useState(false);
  const [lastElement, setLastElement] = useState<HTMLDivElement | null>(null);
  const query = api.auction.getAuctionOffers.useInfiniteQuery(
    { offerType, status, search: debouncedSearch, onlyMine, limit: 10 },
    {
      getNextPageParam: (page) => page.nextCursor,
      refetchInterval: 10000,
      placeholderData: (previousData, previousQuery) => {
        const previousInput = previousQuery?.queryKey[1]?.input as
          | RouterInputs["auction"]["getAuctionOffers"]
          | undefined;
        return previousInput?.status === status && previousInput.onlyMine === onlyMine
          ? previousData
          : undefined;
      },
    },
  );
  const inventory = api.item.getUserItems.useQuery(undefined, {
    refetchOnMount: "always",
  });
  const offers = query.data?.pages.flatMap((page) => page.data) ?? [];
  const isUpdatingFilters = search !== debouncedSearch || query.isPlaceholderData;
  useInfinitePagination({
    fetchNextPage: query.fetchNextPage,
    hasNextPage: query.hasNextPage,
    lastElement: isUpdatingFilters ? null : lastElement,
  });
  return (
    <div>
      <div className="flex flex-wrap items-end gap-3 border-b py-3">
        <div className="min-w-0 flex-1">
          <Label htmlFor="offer-search">Search requested items</Label>
          <div className="relative mt-1">
            <Search
              aria-hidden="true"
              className="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              id="offer-search"
              placeholder="Search by item name…"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className="pl-10"
            />
          </div>
        </div>
        <Button
          variant={onlyMine ? "default" : "outline"}
          onClick={() => setOnlyMine(!onlyMine)}
          aria-pressed={onlyMine}
        >
          {offerType === "REQUEST" ? "My requests" : "My trades"}
        </Button>
      </div>
      <div className="space-y-4 pt-3" aria-busy={query.isLoading || isUpdatingFilters}>
        {isUpdatingFilters && offers.length > 0 && (
          <p role="status" className="text-muted-foreground text-sm">
            Updating offers…
          </p>
        )}
        {query.isLoading || (isUpdatingFilters && offers.length === 0) ? (
          <Loader
            explanation={query.isLoading ? "Loading offers" : "Updating offers…"}
          />
        ) : query.isError ? (
          <p role="alert">
            Could not load offers.{" "}
            <Button variant="outline" onClick={() => void query.refetch()}>
              Retry
            </Button>
          </p>
        ) : offers.length === 0 ? (
          <p className="py-8 text-center text-muted-foreground">
            No {status === "SOLD" ? "completed" : status.toLowerCase()}{" "}
            {offerType === "REQUEST" ? "requests" : "trades"} found.
          </p>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {offers.map((offer) => (
              <OfferCard
                key={offer.id}
                offer={offer}
                inventory={inventory.data ?? []}
                inventoryLoading={inventory.isPending}
                inventoryError={inventory.isError}
                retryInventory={() => void inventory.refetch()}
              />
            ))}
          </div>
        )}
        {query.hasNextPage && <div ref={setLastElement} className="h-4" />}
        {query.isFetchingNextPage && <Loader explanation="Loading more offers…" />}
      </div>
    </div>
  );
}

export function NewOfferDialog({
  offerType,
  onCreated,
  onShowAuctions,
}: {
  offerType: OfferType;
  onCreated: () => void;
  /** Switches the page to its Auctions tab, where Kessen cards are traded. */
  onShowAuctions?: () => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [error, setError] = useState("");
  const catalog = api.auction.getAuctionOfferItems.useQuery(undefined, {
    enabled: isOpen,
  });
  // Card names, to explain why a searched card is not among the wanted items.
  const kessenCatalog = useKessenCatalog(isOpen);
  const cardNames = kessenCatalog.data?.cards.map((card) => card.name.toLowerCase());
  const wantedEmpty = (query: string) => {
    const search = query.trim().toLowerCase();
    if (!search || !cardNames?.some((name) => name.includes(search))) {
      return "No items found.";
    }
    return (
      <span className="flex flex-col items-center gap-2 px-2">
        <span>Kessen cards are not traded here; they trade through auctions.</span>
        {onShowAuctions && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setIsOpen(false);
              onShowAuctions();
            }}
          >
            Browse auctions
          </Button>
        )}
      </span>
    );
  };
  const inventory = api.item.getUserItems.useQuery(undefined, { enabled: isOpen });
  const utils = api.useUtils();
  const form = useForm<z.infer<typeof createAuctionOfferSchema>>({
    resolver: zodResolver(createAuctionOfferSchema),
    defaultValues:
      offerType === "REQUEST"
        ? { offerType, requestedItemId: "", requestedQuantity: 1, ryo: 1 }
        : {
            offerType,
            requestedItemId: "",
            requestedQuantity: 1,
            offeredUserItemId: "",
            offeredQuantity: 1,
          },
  });
  const requestedId = useWatch({ control: form.control, name: "requestedItemId" });
  const offeredId = useWatch({ control: form.control, name: "offeredUserItemId" });
  const { prepareUserUpdate, updateUser } = useRequiredUserInfo();
  const { reconcileCardMoves } = useKessenCardMoves();
  const create = api.auction.createAuctionOffer.useMutation({
    onMutate: (input) => ({
      revision: prepareUserUpdate(),
      itemType:
        input.offerType === "TRADE"
          ? inventory.data?.find((row) => row.id === input.offeredUserItemId)?.item
              ?.itemType
          : undefined,
    }),
    onSuccess: async (result, _variables, context) => {
      showMutationToast(result, { hideSuccess: true });
      if (result.success) {
        setIsOpen(false);
        setError("");
        form.reset();
        onCreated();
        await Promise.all([
          utils.auction.getAuctionOffers.invalidate(),
          utils.item.getUserItems.invalidate(),
          updateUser(result, { revision: context.revision, delta: result.userDelta }),
          reconcileCardMoves([context.itemType]),
        ]);
      } else setError(result.message);
    },
    onError: (error) => setError(error.message),
  });
  const requested = catalog.data?.find((row) => row.id === requestedId);
  const offered = inventory.data?.find((row) => row.id === offeredId);
  const requestedOptions: ItemOption[] =
    catalog.data
      ?.filter((row) => offerType === "TRADE" || row.itemType === "MATERIAL")
      .map((row) => ({
        id: row.id,
        name: row.name,
        render: (isChosen: boolean) => (
          <ItemRow item={row} kind={tradeItemKind(row)} isOpen={isChosen} />
        ),
      })) ?? [];
  const offeredOptions = stackOptions(
    inventory.data?.filter((row) => row.quantity > 0) ?? [],
    offerBlockReason,
  );
  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        // Re-read the inventory on open; it may have changed since it was last cached.
        if (open) void utils.item.getUserItems.invalidate();
        setIsOpen(open);
      }}
    >
      <DialogTrigger asChild>
        <Button
          size="icon"
          aria-label={offerType === "REQUEST" ? "New request" : "New trade"}
          hoverText={offerType === "REQUEST" ? "New request" : "New trade"}
        >
          <Plus aria-hidden="true" className="h-4 w-4" />
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {offerType === "REQUEST" ? "Request materials" : "Offer an item trade"}
          </DialogTitle>
          <DialogDescription>
            {offerType === "REQUEST"
              ? "The total ryo payment is reserved from your bank."
              : "The offered quantity is reserved from your inventory."}{" "}
            Offers remain open until accepted or cancelled. Acceptance exchanges the
            entire quantity from one available inventory stack.
            {offerType === "TRADE" &&
              " Requested equipment can be supplied at any level or durability."}
          </DialogDescription>
        </DialogHeader>
        {catalog.isPending || inventory.isPending ? (
          <Loader explanation="Loading items" />
        ) : catalog.isError || inventory.isError ? (
          <p role="alert">
            Could not load items.{" "}
            <Button
              onClick={() => {
                void catalog.refetch();
                void inventory.refetch();
              }}
            >
              Retry
            </Button>
          </p>
        ) : (
          <Form {...form}>
            <form
              onSubmit={form.handleSubmit((values) => {
                setError("");
                create.mutate(values);
              })}
              className="space-y-4"
            >
              <FormField
                control={form.control}
                name="requestedItemId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Wanted item</FormLabel>
                    <FormControl>
                      <OfferItemPicker
                        label="Choose wanted item"
                        value={field.value}
                        onChange={field.onChange}
                        options={requestedOptions}
                        emptyText={wantedEmpty}
                      />
                    </FormControl>
                    {requested && (
                      <div className="bg-card text-card-foreground rounded-[12px] border px-[12px] py-[2px]">
                        <ItemRow item={requested} kind={tradeItemKind(requested)} />
                      </div>
                    )}
                    <FormMessage aria-live="polite" />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="requestedQuantity"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Wanted quantity</FormLabel>
                    <FormControl>
                      <NumberInput
                        {...field}
                        onValueChange={field.onChange}
                        min={1}
                        max={requested?.canStack === false ? 1 : MAX_ITEM_STACK_SIZE}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              {offerType === "REQUEST" ? (
                <FormField
                  control={form.control}
                  name="ryo"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Total payment (ryo)</FormLabel>
                      <FormControl>
                        <NumberInput
                          {...field}
                          onValueChange={field.onChange}
                          min={1}
                          max={AUCTION_OFFER_MAX_RYO}
                        />
                      </FormControl>
                      <FormMessage />
                      {requested &&
                        (requested.auctionMinPrice != null ||
                          requested.auctionMaxPrice != null) && (
                          <p className="text-muted-foreground text-xs">
                            Price per unit: {requested.auctionMinPrice ?? 0}–
                            {requested.auctionMaxPrice ?? "unlimited"} ryo.
                          </p>
                        )}
                    </FormItem>
                  )}
                />
              ) : (
                <>
                  <FormField
                    control={form.control}
                    name="offeredUserItemId"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Offered item</FormLabel>
                        <FormControl>
                          <OfferItemPicker
                            label="Choose offered item"
                            value={field.value}
                            onChange={field.onChange}
                            options={offeredOptions}
                            emptyText="No tradeable items found. Kessen cards trade through auctions."
                          />
                        </FormControl>
                        {offered && (
                          <ChosenStack
                            stack={offered}
                            reason={offerBlockReason(offered)}
                          />
                        )}
                        <FormMessage aria-live="polite" />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="offeredQuantity"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Offered quantity</FormLabel>
                        <FormControl>
                          <NumberInput
                            {...field}
                            onValueChange={field.onChange}
                            min={1}
                            max={
                              offered?.item.canStack === false
                                ? 1
                                : Math.min(
                                    offered?.quantity ?? MAX_ITEM_STACK_SIZE,
                                    MAX_ITEM_STACK_SIZE,
                                  )
                            }
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </>
              )}
              {error && (
                <p role="alert" className="text-destructive text-sm">
                  {error}
                </p>
              )}
              <Button type="submit" className={MAIN_ACTION} disabled={create.isPending}>
                {create.isPending
                  ? "Posting…"
                  : offerType === "REQUEST"
                    ? "Post request"
                    : "Post trade"}
              </Button>
            </form>
          </Form>
        )}
      </DialogContent>
    </Dialog>
  );
}

function OfferCard({
  offer,
  inventory,
  inventoryLoading,
  inventoryError,
  retryInventory,
}: {
  offer: Offer;
  inventory: InventoryItem[];
  inventoryLoading: boolean;
  inventoryError: boolean;
  retryInventory: () => void;
}) {
  const { data: user } = useRequiredUserDataSelector((u) => ({
    userId: u.userId,
    level: u.level,
  }));
  const utils = api.useUtils();
  const [isOpen, setIsOpen] = useState(false);
  const [suppliedId, setSuppliedId] = useState("");
  const [error, setError] = useState("");
  const { prepareUserUpdate, updateUser } = useRequiredUserInfo();
  const { reconcileCardMoves } = useKessenCardMoves();
  const refresh = async () => {
    await Promise.all([
      utils.auction.getAuctionOffers.invalidate(),
      utils.item.getUserItems.invalidate(),
      reconcileCardMoves([offer.requestedItem?.itemType, offer.offeredItem?.itemType]),
    ]);
  };
  const accept = api.auction.acceptAuctionOffer.useMutation({
    onMutate: prepareUserUpdate,
    onSuccess: async (result, _variables, revision) => {
      showMutationToast(result);
      if (result.success) {
        setIsOpen(false);
        setError("");
        await Promise.all([
          refresh(),
          updateUser(result, { revision, delta: result.userDelta }),
        ]);
      } else setError(result.message);
    },
    onError: (error) => setError(error.message),
  });
  const cancel = api.auction.cancelAuctionOffer.useMutation({
    onMutate: prepareUserUpdate,
    onSuccess: async (result, _variables, revision) => {
      showMutationToast(result, { hideSuccess: true });
      if (result.success) {
        setError("");
        await Promise.all([
          refresh(),
          updateUser(result, { revision, delta: result.userDelta }),
        ]);
      } else setError(result.message);
    },
    onError: (error) => setError(error.message),
  });
  const matching = inventory.filter(
    (row) => row.itemId === offer.requestedItemId && row.quantity > 0,
  );
  const getReason = (row: UserItemWithRelations) =>
    deliveryBlockReason(row, offer.requestedQuantity);
  const available = matching.filter((row) => !getReason(row));
  const selected = matching.find((row) => row.id === suppliedId);
  const selectedReason = selected ? getReason(selected) : null;
  const isOwner = offer.ownerId === user?.userId;
  const offered = offer.offeredUserItem;
  const offeredName = (offer.offeredItem ?? offered?.item)?.name ?? "Unavailable item";
  return (
    <Card>
      <CardHeader className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="min-w-0 text-base/[1.25] wrap-break-word">
            Posted by {offer.owner?.username ?? "Unknown player"}
          </CardTitle>
          <Badge variant="outline">
            {offer.status === "SOLD"
              ? "Completed"
              : capitalizeFirstLetter(offer.status)}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <OfferSides
          offer={offer}
          wantedLabel="Wanted"
          paymentLabel={offer.offerType === "REQUEST" ? "Payment" : "Offered"}
          hasDetails
          isCompared={offer.status === "ACTIVE" && !isOwner}
        />
        {error && (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        )}
        {offer.status === "ACTIVE" &&
          (isOwner ? (
            <Button
              variant="outline"
              className={MAIN_ACTION}
              disabled={cancel.isPending}
              onClick={() => cancel.mutate({ offerId: offer.id })}
            >
              {cancel.isPending
                ? "Cancelling…"
                : offer.offerType === "REQUEST"
                  ? "Cancel request"
                  : "Cancel trade"}
            </Button>
          ) : (
            <Dialog open={isOpen} onOpenChange={setIsOpen}>
              <DialogTrigger asChild>
                <Button
                  className={MAIN_ACTION}
                  disabled={(user?.level ?? 0) < AUCTION_HOUSE_MIN_LEVEL}
                >
                  {offer.offerType === "REQUEST"
                    ? "Review & fulfil"
                    : "Review & accept"}
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>
                    {offer.offerType === "REQUEST" ? "Fulfil request" : "Accept trade"}
                  </DialogTitle>
                  <DialogDescription>
                    Deliver {offer.requestedQuantity.toLocaleString()} ×{" "}
                    {offer.requestedItem?.name}. You receive{" "}
                    {offer.offerType === "REQUEST"
                      ? `${offer.ryo.toLocaleString()} ryo in your bank`
                      : `${offer.offeredQuantity} × ${offeredName}`}
                    .
                  </DialogDescription>
                </DialogHeader>
                <OfferSides
                  offer={offer}
                  wantedLabel="You give"
                  paymentLabel="You receive"
                />
                {offered && (
                  <section className="space-y-3">
                    <h3 className="text-sm font-semibold">
                      Details of what you receive
                    </h3>
                    <TradeItemDetails item={offered.item} stack={offered} isCompared />
                  </section>
                )}
                {inventoryLoading ? (
                  <Loader explanation="Loading inventory" />
                ) : inventoryError ? (
                  <p role="alert">
                    Could not load your inventory.{" "}
                    <Button variant="outline" onClick={retryInventory}>
                      Retry
                    </Button>
                  </p>
                ) : available.length === 0 ? (
                  <>
                    <p>
                      You need the full quantity in one stack that you carry and have
                      not equipped.
                    </p>
                    {matching.length > 0 && (
                      <ul aria-label="Your stacks of this item">
                        {matching.map((row) => (
                          <li key={row.id}>
                            <StackRow stack={row} reason={getReason(row)} />
                          </li>
                        ))}
                      </ul>
                    )}
                  </>
                ) : (
                  <>
                    <Label htmlFor={`supply-${offer.id}`}>Item to deliver</Label>
                    <OfferItemPicker
                      id={`supply-${offer.id}`}
                      label="Choose your item"
                      value={suppliedId}
                      onChange={setSuppliedId}
                      emptyText="No matching items found. Kessen cards trade through auctions."
                      options={stackOptions(matching, getReason)}
                    />
                    {selected && (
                      <ChosenStack stack={selected} reason={selectedReason} />
                    )}
                    {error && (
                      <p role="alert" className="text-destructive text-sm">
                        {error}
                      </p>
                    )}
                    <Button
                      className={MAIN_ACTION}
                      disabled={!selected || !!selectedReason || accept.isPending}
                      onClick={() =>
                        accept.mutate({ offerId: offer.id, userItemId: suppliedId })
                      }
                    >
                      {accept.isPending
                        ? "Accepting…"
                        : offer.offerType === "REQUEST"
                          ? "Deliver items & collect ryo"
                          : "Confirm trade"}
                    </Button>
                  </>
                )}
              </DialogContent>
            </Dialog>
          ))}
      </CardContent>
    </Card>
  );
}

/** What an offer asks for and what it gives for it, side by side. */
function OfferSides({
  offer,
  wantedLabel,
  paymentLabel,
  hasDetails,
  isCompared,
}: {
  offer: Offer;
  wantedLabel: string;
  paymentLabel: string;
  /** The tiles open a window about their item. */
  hasDetails?: boolean;
  /** That window compares the offered item with what the viewer wears. */
  isCompared?: boolean;
}) {
  // Once the offer has ended, its copy is back in play and no longer tells what was offered.
  const offered = offer.status === "ACTIVE" ? offer.offeredUserItem : null;
  const offeredItem = offer.offeredItem ?? offer.offeredUserItem?.item;
  return (
    <dl className="grid grid-cols-2 gap-[12px]">
      <div className="flex min-w-0 flex-col gap-[6px]">
        <dt className="text-sm font-semibold">{wantedLabel}</dt>
        <dd className="flex-1">
          {offer.requestedItem ? (
            <TradeTile
              item={offer.requestedItem}
              isAnyCopy
              quantity={offer.requestedQuantity}
              hasDetails={hasDetails}
            />
          ) : (
            "Unavailable item"
          )}
        </dd>
      </div>
      <div className="flex min-w-0 flex-col gap-[6px]">
        <dt className="text-sm font-semibold">{paymentLabel}</dt>
        <dd className="flex-1">
          {offer.offerType === "REQUEST" ? (
            <>
              <RyoAmount
                amount={offer.ryo}
                className="min-w-0 shrink flex-wrap text-lg wrap-anywhere"
              />
              {offer.requestedQuantity > 1 && (
                <p className="text-muted-foreground text-sm">
                  {formatUnitPrice(offer.ryo, offer.requestedQuantity)} ryo each
                </p>
              )}
            </>
          ) : offeredItem ? (
            <TradeTile
              item={offeredItem}
              stack={offered ?? undefined}
              quantity={offer.offeredQuantity ?? 1}
              hasDetails={hasDetails}
              isCompared={isCompared}
            />
          ) : (
            "Unavailable item"
          )}
        </dd>
      </div>
    </dl>
  );
}

/** A button that names the chosen item and opens the list to choose it from. */
function OfferItemPicker({
  label,
  value,
  onChange,
  options,
  emptyText = "No items found.",
  ...props
}: Omit<ComponentProps<typeof Button>, "value" | "onChange"> & {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: ItemOption[];
  /** Shown when nothing matches the search, e.g. where cards are excluded. */
  emptyText?: string | ((query: string) => ReactNode);
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const chosen = options.find((option) => option.id === value)?.name;
  return (
    <Popover open={isOpen} onOpenChange={setIsOpen}>
      <PopoverTrigger asChild>
        <Button
          {...props}
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={isOpen}
          aria-label={chosen ? `${label}, chosen: ${chosen}` : label}
          className="w-full justify-between pointer-coarse:h-[44px]"
        >
          <span className="truncate">{chosen ?? label}</span>
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[var(--radix-popover-trigger-width)] min-w-[min(18rem,85vw)] p-0">
        <ItemOptionList
          options={options}
          value={value}
          placeholder="Search items…"
          emptyText={typeof emptyText === "function" ? emptyText(query) : emptyText}
          query={query}
          onQueryChange={setQuery}
          onSelect={(id) => {
            onChange(id);
            setQuery("");
            setIsOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

type OfferType = "REQUEST" | "TRADE";
type Offer = RouterOutputs["auction"]["getAuctionOffers"]["data"][number];
type InventoryItem = RouterOutputs["item"]["getUserItems"][number];
