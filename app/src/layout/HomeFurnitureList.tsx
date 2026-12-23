"use client";

import { X } from "lucide-react";
import { useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import type { UserItemWithRelations } from "@/drizzle/schema";
import { useHomeStorageToggle } from "@/hooks/useHomeStorageMove";
import { useSecondPressGuard } from "@/hooks/useSecondPressGuard";
import ItemWithEffects from "@/layout/ItemWithEffects";
import { BackpackList } from "@/layout/items/BackpackList";
import { WINDOW, WINDOW_BODY, WINDOW_FOOT } from "@/layout/items/controls";
import { ItemArt, rarityLabel, rarityTextClass } from "@/layout/items/ItemCard";
import type { HomeFurniture } from "@/libs/home";
import { homeStorageBlockReason } from "@/libs/itemsPage";
import { cn } from "@/libs/shadui";
import type { UserWithRelations } from "@/routers/profile";
import { parseHtml } from "@/utils/parse";

/**
 * Every piece of furniture the player owns, stored or carried, as item tiles. A tile opens
 * the piece with the one move the home keeps for itself: storing it or taking it out.
 * Placing pieces in rooms belongs to decorating.
 */
export function HomeFurnitureList({
  userItems,
  furniture,
  placedIds,
  userData,
}: {
  userItems: UserItemWithRelations[];
  /** The home's own view of the pieces, with the look chosen for each. */
  furniture: HomeFurniture[];
  /** The pieces standing in a room. */
  placedIds: string[];
  userData: NonNullable<UserWithRelations>;
}) {
  const [openedId, setOpenedId] = useState<string | undefined>(undefined);
  const listRef = useRef<HTMLDivElement>(null);
  // A piece stays open after a refused move, so the player can read why and try again.
  const { toggleStoreItem, isToggling } = useHomeStorageToggle({
    onToggled: (data) => {
      if (data.success) setOpenedId(undefined);
    },
  });

  const pieces = userItems
    .filter((ui) => ui.item.itemType === "FURNITURE" && ui.equipped === "NONE")
    .map((ui) => {
      const look = furniture.find((piece) => piece.id === ui.id);
      return look
        ? { ...ui, item: { ...ui.item, name: look.name, image: look.image } }
        : ui;
    });
  const storedCount = pieces.filter((ui) => ui.storedAtHome).length;
  const carriedCount = pieces.length - storedCount;
  const opened = pieces.find((ui) => ui.id === openedId);

  /**
   * Where a piece is, as the short tag on its tile; stored ones need none. A placed piece
   * keeps its spot when it is taken out, so being carried is named first.
   */
  const tagFor = (ui: UserItemWithRelations) =>
    !ui.storedAtHome ? "Carried" : placedIds.includes(ui.id) ? "Placed" : undefined;

  return (
    <div ref={listRef} className="@container">
      <div className="flex flex-col @min-[600px]:max-h-[440px]">
        <BackpackList
          title={
            <p className="text-muted-foreground text-scaled-13/18">
              {storedCount} in storage
              {carriedCount > 0 && `, ${carriedCount} carried`}
            </p>
          }
          note="Use Decorate to place furniture in a room."
          scope="furniture"
          label="Furniture"
          searchLabel="Search furniture"
          items={pieces}
          userData={userData}
          selectedId={openedId}
          onSelect={setOpenedId}
          tagFor={tagFor}
        />
      </div>
      {opened && (
        <FurnitureWindow
          piece={opened}
          isPlaced={placedIds.includes(opened.id)}
          blockedReason={
            homeStorageBlockReason(userData) ??
            (opened.isInAuction && !opened.storedAtHome
              ? "Reserved in an auction or trade offer"
              : null)
          }
          isMoving={isToggling}
          onMove={() => toggleStoreItem(opened.id)}
          onClose={() => setOpenedId(undefined)}
          onCloseAutoFocus={(event) => {
            // The window has no trigger of its own, so focus goes back to the tile.
            event.preventDefault();
            listRef.current
              ?.querySelector<HTMLElement>(
                `[data-user-item-id="${CSS.escape(opened.id)}"]`,
              )
              ?.focus();
          }}
        />
      )}
    </div>
  );
}

/** One piece of furniture with its details, where it is and the way in or out. */
function FurnitureWindow({
  piece,
  isPlaced,
  blockedReason,
  isMoving,
  onMove,
  onClose,
  onCloseAutoFocus,
}: {
  piece: UserItemWithRelations;
  isPlaced: boolean;
  /** Why it cannot move now, or null when it can. */
  blockedReason: string | null;
  isMoving: boolean;
  onMove: () => void;
  onClose: () => void;
  onCloseAutoFocus: (event: Event) => void;
}) {
  const reasonId = useId();
  // The move button may stand where the tile was pressed.
  const secondPressGuard = useSecondPressGuard();
  const { item } = piece;
  const place = piece.storedAtHome ? "In storage" : "In your backpack";
  return (
    <Dialog open onOpenChange={(open) => !open && !isMoving && onClose()}>
      <DialogContent
        className={WINDOW}
        showCloseButton={false}
        aria-busy={isMoving}
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <div className="flex shrink-0 items-start gap-[12px]">
          <ItemArt
            image={item.image}
            alt=""
            rarity={item.rarity}
            isShaded={false}
            className="isolate h-[96px] w-[96px] rounded-[12px]"
          />
          <div className="min-w-0 flex-1 pt-[4px]">
            <DialogTitle className="text-scaled-18/22 font-bold tracking-normal break-words">
              {item.name}
            </DialogTitle>
            <p
              className={cn(
                "mt-[2px] text-scaled-13/18 font-semibold",
                rarityTextClass[item.rarity],
              )}
            >
              {rarityLabel[item.rarity]}
            </p>
            <DialogDescription className="text-muted-foreground text-scaled-13/18">
              {isPlaced ? `${place}, placed in a room` : place}
            </DialogDescription>
          </div>
          <DialogClose asChild>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Close"
              disabled={isMoving}
              className="text-foreground -mt-[6px] -mr-[12px] h-[44px] w-[44px] shrink-0 rounded-[12px]"
            >
              <X className="h-[20px] w-[20px]" aria-hidden />
            </Button>
          </DialogClose>
        </div>
        <div className={cn(WINDOW_BODY, "py-[12px] text-scaled-13/19")}>
          {item.description && (
            <div data-reading-text>{parseHtml(item.description)}</div>
          )}
          <section aria-label="Item details" className="mt-[8px]">
            <ItemWithEffects
              // The description above stands on its own.
              item={{ ...item, description: "" }}
              hideTitle
              hideImage
              hideDates
            />
          </section>
          {blockedReason && (
            <p id={reasonId} className="text-muted-foreground mt-[8px]">
              {blockedReason}
            </p>
          )}
        </div>
        <div className={WINDOW_FOOT}>
          <Button
            {...secondPressGuard}
            disabled={isMoving || !!blockedReason}
            aria-describedby={blockedReason ? reasonId : undefined}
            aria-busy={isMoving}
            loading={isMoving}
            onClick={onMove}
          >
            {piece.storedAtHome ? "Take out" : "Store"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
