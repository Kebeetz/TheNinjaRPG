"use client";

import { X } from "lucide-react";
import type { ReactNode } from "react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import type { UserItemWithRelations } from "@/drizzle/schema";
import { WINDOW, WINDOW_BODY } from "@/layout/items/controls";
import { ItemDetails, ItemHeading } from "@/layout/items/ItemDetails";
import { ItemRow } from "@/layout/items/ItemRow";
import { showsItemLevelBadge } from "@/libs/item";
import { isGoodsItem, itemKindWord } from "@/libs/itemStats";
import { cn } from "@/libs/shadui";

/** A row's art where the player picks by the picture: larger where there is room. */
export const LARGE_ART = "sm:h-[80px] sm:w-[80px]";

/**
 * One of the player's own items as a row, with its level, stack size and wear on the art. A
 * tap on the row opens everything about it in a window, and closing that returns the focus.
 */
export function OwnedItemRow({
  userItem,
  imbuements,
  children,
  reason,
  action,
  isLargeArt,
}: {
  userItem: UserItemWithRelations;
  /** The finished crystals its details name, where that is not all of the item's own. */
  imbuements?: UserItemWithRelations["imbuements"];
  children?: ReactNode;
  /** Why it cannot be used here. */
  reason?: string | null;
  action?: ReactNode;
  isLargeArt?: boolean;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const rowRef = useRef<HTMLDivElement>(null);
  const { item } = userItem;
  // Goods never gain a level, whatever their type.
  const level =
    showsItemLevelBadge(item) && !isGoodsItem(item) ? userItem.level : undefined;
  return (
    <div ref={rowRef}>
      <ItemRow
        item={item}
        kind={itemKindWord(item)}
        level={level}
        quantity={userItem.quantity}
        wear={{ current: userItem.durability, max: item.maxDurability }}
        reason={reason}
        action={action}
        onOpen={() => setIsOpen(true)}
        isOpen={isOpen}
        artClassName={isLargeArt ? LARGE_ART : undefined}
      >
        {children}
      </ItemRow>
      <Dialog open={isOpen} onOpenChange={setIsOpen}>
        <DialogContent
          className={WINDOW}
          showCloseButton={false}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            // The row's first button is the one that opened the window.
            rowRef.current?.querySelector("button")?.focus();
          }}
        >
          <DialogDescription className="sr-only">Item details</DialogDescription>
          <div className={cn(WINDOW_BODY, "flex flex-col gap-[14px] pb-[8px]")}>
            <div className="flex items-start gap-[8px]">
              <div className="min-w-0 flex-1">
                <ItemHeading item={item} level={level} titleAs={DialogTitle} />
              </div>
              <DialogClose asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Close"
                  className="text-foreground -mt-[8px] -mr-[12px] h-[44px] w-[44px] shrink-0 rounded-[12px]"
                >
                  <X className="h-[20px] w-[20px]" aria-hidden />
                </Button>
              </DialogClose>
            </div>
            <ItemDetails
              item={item}
              owned={{
                ...userItem,
                // Finished by the server's time, which the player's clock can lag behind.
                imbuements:
                  imbuements?.map((imbuement) => ({
                    ...imbuement,
                    craftingFinishedAt: null,
                  })) ?? userItem.imbuements,
              }}
            />
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
