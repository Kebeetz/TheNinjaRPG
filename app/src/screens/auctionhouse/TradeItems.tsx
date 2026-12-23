"use client";

import { X } from "lucide-react";
import { type ReactNode, type RefObject, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
} from "@/components/ui/dialog";
import type { Item, UserItemWithRelations } from "@/drizzle/schema";
import { WINDOW, WINDOW_BODY } from "@/layout/items/controls";
import { CardDetails, GoodDetails, PackDetails } from "@/layout/items/GoodDetails";
import { ItemDetails, ItemHeading } from "@/layout/items/ItemDetails";
import { ItemRow } from "@/layout/items/ItemRow";
import { ItemTile } from "@/layout/items/ItemTile";
import {
  finishedImbuementItems,
  isEquippableUserItem,
  isImbuing,
  showsItemLevelBadge,
} from "@/libs/item";
import {
  asUserItem,
  fortificationRows,
  isGoodsItem,
  itemKindWord,
  showsDurability,
} from "@/libs/itemStats";
import { isKessenPackId } from "@/libs/kessen/packs";
import { cn } from "@/libs/shadui";

/**
 * A searchable list of items to choose one from, for inside a popover. Items that cannot be
 * chosen stay in the list with their reason. The caller keeps the search text, as it decides
 * when to clear it.
 */
export function ItemOptionList({
  options,
  value,
  onSelect,
  query,
  onQueryChange,
  placeholder,
  emptyText,
  inputRef,
}: {
  options: ItemOption[];
  /** The chosen option's id. */
  value: string | undefined;
  onSelect: (id: string) => void;
  query: string;
  onQueryChange: (query: string) => void;
  placeholder: string;
  emptyText: ReactNode;
  inputRef?: RefObject<HTMLInputElement | null>;
}) {
  const search = query.trim().toLowerCase();
  const matches = options.filter(
    (option) =>
      option.name.toLowerCase().includes(search) && (search || !option.isOnlyFound),
  );
  return (
    <Command shouldFilter={false}>
      <CommandInput
        autoFocus
        ref={inputRef}
        placeholder={placeholder}
        value={query}
        onValueChange={onQueryChange}
        className="h-9 pointer-coarse:h-[44px]"
      />
      <CommandList
        className="max-h-[min(26rem,calc(var(--radix-popover-content-available-height)-3.5rem))] overscroll-contain"
        // The dialog around the popover blocks scrolling outside itself at the document.
        onWheel={(event) => event.stopPropagation()}
        onTouchMove={(event) => event.stopPropagation()}
      >
        {matches.length === 0 ? (
          <CommandEmpty>{emptyText}</CommandEmpty>
        ) : (
          <CommandGroup>
            {matches.slice(0, MAX_OPTIONS).map((option) => (
              <CommandItem
                key={option.id}
                value={option.id}
                // Arrow keys skip disabled options, whose reasons would then go unread.
                onSelect={() => !option.isBlocked && onSelect(option.id)}
                className={cn(
                  "block py-0",
                  // Grey and red text is too faint on the highlight in dark mode.
                  "data-[selected=true]:[&_.text-destructive]:text-inherit data-[selected=true]:[&_.text-muted-foreground]:text-inherit",
                  option.isBlocked && "[&_img]:grayscale",
                )}
              >
                {option.render(option.id === value)}
                {option.isBlocked && <span className="sr-only">Cannot be chosen</span>}
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {matches.length > MAX_OPTIONS && (
          <p className="text-muted-foreground px-3 pb-3 text-sm">
            {MAX_OPTIONS} of {matches.length.toLocaleString()} items shown. Search by
            name to find the others.
          </p>
        )}
      </CommandList>
    </Command>
  );
}

/** Rows drawn at once: the list of everything tradeable is long and every row has art. */
const MAX_OPTIONS = 100;

/** Options for the player's own stacks: usable ones first, then the rest with their reason. */
export const stackOptions = (
  stacks: UserItemWithRelations[],
  getReason: (stack: UserItemWithRelations) => string | null,
): ItemOption[] =>
  stacks
    .map((stack) => {
      const reason = getReason(stack);
      return {
        id: stack.id,
        name: stack.item.name,
        isBlocked: !!reason,
        isOnlyFound: !stack.item.canBeTraded,
        render: (isChosen: boolean) => (
          <StackRow stack={stack} reason={reason} isOpen={isChosen} />
        ),
      };
    })
    .sort((a, b) => Number(a.isBlocked) - Number(b.isBlocked));

/**
 * One of the player's stacks as a row that tells it from another of the same item: its
 * level, stack size, durability, upgrades and imbuements.
 */
export function StackRow({
  stack,
  reason,
  isOpen,
  onOpen,
  children,
}: {
  stack: UserItemWithRelations;
  reason?: string | null;
  isOpen?: boolean;
  onOpen?: () => void;
  children?: ReactNode;
}) {
  const { item, durability } = stack;
  const imbuements = finishedImbuementItems(stack);
  return (
    <ItemRow
      item={item}
      kind={tradeItemKind(item)}
      {...stackBadges(stack)}
      reason={reason}
      isOpen={isOpen}
      onOpen={onOpen}
    >
      {showsDurability(stack) && durability < item.maxDurability && (
        // The strip on the art already reads the durability out.
        <span aria-hidden className="text-muted-foreground">
          Durability {durability} / {item.maxDurability}
        </span>
      )}
      <Upgrades stack={stack} />
      {imbuements.length > 0 && (
        <span className="wrap-break-word">
          Imbued with {imbuements.map(({ name }) => name).join(", ")}
        </span>
      )}
      {stack.storedAtHome && !reason && (
        <span className="text-muted-foreground">In Storage</span>
      )}
      {children}
    </ItemRow>
  );
}

/** What fortifying gave a copy, one line for each effect: "Fortified damage +3". */
function Upgrades({ stack }: { stack: UserItemWithRelations }) {
  return (
    <>
      {fortificationRows(stack).map(({ label, value }, index) => (
        // Two upgrades that are not in use can carry the same name.
        <span key={`${label}-${index}`} className="block wrap-break-word">
          {label} {value}
        </span>
      ))}
    </>
  );
}

/**
 * The stack chosen in a picker; pressing it shows everything about it. It stays with the
 * reason when it can no longer be used, such as after equipping it in another tab.
 */
export function ChosenStack({
  stack,
  reason,
}: {
  stack: UserItemWithRelations;
  reason: string | null;
}) {
  const [openedId, setOpenedId] = useState<string>();
  const isOpen = openedId === stack.id;
  return (
    <div className="bg-card text-card-foreground rounded-[12px] border px-[12px] py-[2px]">
      <StackRow
        stack={stack}
        reason={reason}
        onOpen={() => setOpenedId(isOpen ? undefined : stack.id)}
      >
        <span className="text-muted-foreground underline underline-offset-2">
          {isOpen ? "Hide details" : "Show details"}
        </span>
      </StackRow>
      {isOpen && (
        <div className="border-t py-[12px]">
          <TradeItemDetails item={stack.item} stack={stack} />
        </div>
      )}
    </div>
  );
}

/** Everything about an item in a trade; goods, cards and packs tell their own facts. */
export function TradeItemDetails({
  item,
  stack,
  isCompared,
}: {
  item: Item;
  stack?: UserItemWithRelations;
  isCompared?: boolean;
}) {
  return (
    <ItemDetails
      item={item}
      owned={stack}
      isCompared={isCompared}
      facts={
        item.itemType === "CARD" ? (
          <CardDetails item={item} />
        ) : isKessenPackId(item.id) ? (
          <PackDetails item={item} />
        ) : isGoodsItem(item) ? (
          <GoodDetails item={item} evolutions={[]} />
        ) : undefined
      }
    />
  );
}

/**
 * One side of a trade as a tile. With `hasDetails` it opens a window about the item; with
 * `isCompared` that window also compares it with what the viewer wears.
 */
export function TradeTile({
  item,
  stack,
  isAnyCopy = false,
  quantity,
  hasDetails = false,
  isCompared = false,
}: {
  item: Item;
  /** The copy that changes hands, as far as it is known. */
  stack?: UserItemWithRelations;
  /** Any copy will do, whatever its level. */
  isAnyCopy?: boolean;
  quantity: number;
  hasDetails?: boolean;
  isCompared?: boolean;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const tileRef = useRef<HTMLDivElement>(null);
  const imbued = stack ? finishedImbuementItems(stack).length : 0;
  const kind = tradeItemKind(item);
  const openFacts = stack ? [] : copyFacts(item);
  return (
    <div ref={tileRef} className="w-full max-w-[200px]">
      <ItemTile
        item={item}
        {...(stack && stackBadges(stack))}
        quantity={quantity}
        note={
          <>
            {isAnyCopy && hasLevel(item) ? `${kind}, any level` : kind}
            {stack && <Upgrades stack={stack} />}
            {imbued > 0 && (
              <span className="block">
                {imbued === 1 ? "1 imbuement" : `${imbued} imbuements`}
              </span>
            )}
          </>
        }
        onClick={hasDetails ? () => setIsOpen(true) : undefined}
      />
      <Dialog open={isOpen} onOpenChange={setIsOpen}>
        <DialogContent
          className={WINDOW}
          showCloseButton={false}
          aria-describedby={undefined}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            tileRef.current?.querySelector("button")?.focus();
          }}
        >
          <div className="flex shrink-0 items-start gap-[4px] pb-[12px]">
            <div className="min-w-0 flex-1">
              <ItemHeading
                item={item}
                level={hasLevel(item) ? stack?.level : undefined}
                titleAs={DialogTitle}
              />
            </div>
            <DialogClose asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Close"
                className="text-foreground -mt-[6px] -mr-[8px] h-[44px] w-[44px] shrink-0 rounded-[12px]"
              >
                <X className="h-[20px] w-[20px]" aria-hidden />
              </Button>
            </DialogClose>
          </div>
          <div className={cn(WINDOW_BODY, "pb-[4px]")}>
            {openFacts.length > 0 && (
              <p className="text-muted-foreground pb-[12px] text-sm">
                {isAnyCopy
                  ? `Any ${openFacts.join(" and ")} will do. The item is shown as new.`
                  : `The ${openFacts.join(" and ")} this copy had ${openFacts.length > 1 ? "are" : "is"} no longer known, so the item is shown as new.`}
              </p>
            )}
            <TradeItemDetails item={item} stack={stack} isCompared={isCompared} />
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** The kind of an item beside its name; Kessen cards name what sets their prices apart. */
export const tradeItemKind = (
  item: Pick<Item, "id" | "itemType"> & Partial<Pick<Item, "weaponType" | "cardData">>,
) => {
  if (item.itemType === "CARD") {
    return item.cardData?.variant === "FORBIDDEN" ? "Forbidden card" : "Kessen card";
  }
  return itemKindWord({ ...item, isPack: isKessenPackId(item.id) });
};

/**
 * Why a stack cannot be listed at auction, or null. Like the server, it accepts stacks that
 * are stored at home.
 */
export const listingBlockReason = (stack: UserItemWithRelations) => {
  if (!stack.item.canBeTraded) return "Cannot be traded";
  if (stack.equipped !== "NONE") return "Unequip it first";
  if (stack.isInAuction) return "Already listed or offered";
  if (!isEquippableUserItem({ ...stack, storedAtHome: false })) {
    return "Still being crafted";
  }
  if (isImbuing(stack)) return "Still being imbued";
  return null;
};

/** Why a stack cannot change hands in a request or trade, or null. */
export const offerBlockReason = (stack: UserItemWithRelations) => {
  if (stack.item.itemType === "CARD") return "Kessen cards trade through auctions";
  const reason = listingBlockReason(stack);
  if (reason) return reason;
  return stack.storedAtHome ? "In Storage, take it out first" : null;
};

/** Why a stack cannot be delivered for an offer that wants `quantity` of it, or null. */
export const deliveryBlockReason = (stack: UserItemWithRelations, quantity: number) => {
  const reason = offerBlockReason(stack);
  if (reason) return reason;
  if (stack.quantity < quantity) {
    return `${quantity.toLocaleString()} needed in one stack`;
  }
  if (stack.quantity > quantity && stack.imbuements.length > 0) {
    return "An imbued stack cannot be split";
  }
  return null;
};

/** What stands on a stack's art. */
const stackBadges = (stack: UserItemWithRelations) => {
  const { item, level, quantity, durability } = stack;
  return {
    level: hasLevel(item) ? level : undefined,
    quantity,
    wear: showsDurability(stack)
      ? { current: durability, max: item.maxDurability }
      : undefined,
  };
};

/** Whether a copy's level says something: goods never gain one, whatever their type. */
const hasLevel = (item: Item) => showsItemLevelBadge(item) && !isGoodsItem(item);

/** What the details state of a copy, and only a known copy can tell. */
const copyFacts = (item: Item) => [
  ...(hasLevel(item) ? ["level"] : []),
  ...(showsDurability(asUserItem(item)) ? ["wear"] : []),
];

export interface ItemOption {
  id: string;
  name: string;
  /** It cannot be chosen; its row says why. */
  isBlocked?: boolean;
  /** Listed only once a search finds it, such as the player's many untradeable items. */
  isOnlyFound?: boolean;
  /** The option's row, marked when it is the chosen one. */
  render: (isChosen: boolean) => ReactNode;
}
