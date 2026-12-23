"use client";

import { Button } from "@/components/ui/button";
import type { UserItemWithRelations } from "@/drizzle/schema";
import { OwnedItemRow } from "@/layout/crafting/OwnedItemRow";
import { MAIN_ACTION } from "@/layout/items/controls";
import { ItemArt } from "@/layout/items/ItemArt";
import { getPlaceBlockReason } from "@/libs/imbue";

/**
 * The player's items with crystals in them, each crystal with its Remove button. An item
 * that has to come off or out of storage first says so instead.
 */
export function ImbuedItems({
  items,
  pendingId,
  onRemove,
}: {
  items: { userItem: UserItemWithRelations; imbuements: Imbuement[] }[];
  /** The imbuement being removed. */
  pendingId: string | undefined;
  /** `opener` gets the focus back when the confirmation closes. */
  onRemove: (
    userItem: UserItemWithRelations,
    imbuement: Imbuement,
    opener: HTMLElement,
  ) => void;
}) {
  return (
    <ul aria-label="Imbued items" className="divide-input flex flex-col divide-y">
      {items.map(({ userItem, imbuements }) => {
        const reason = getPlaceBlockReason(userItem);
        return (
          <li key={userItem.id} className="py-[6px]">
            <OwnedItemRow
              userItem={userItem}
              imbuements={imbuements}
              reason={reason && `Crystals cannot be removed now. ${reason}`}
            />
            <ul
              aria-label={`Crystals in ${userItem.item.name}`}
              className="flex flex-col gap-[6px] pb-[6px]"
            >
              {imbuements.map((imbuement) => (
                <li key={imbuement.id} className="flex items-center gap-[10px]">
                  <ItemArt
                    image={imbuement.item.image}
                    alt=""
                    rarity={imbuement.item.rarity}
                    isShaded={false}
                    className="ml-[20px] h-[40px] w-[40px] rounded-[10px]"
                  />
                  <span className="min-w-0 flex-1 font-semibold wrap-break-word">
                    {imbuement.item.name}
                  </span>
                  {!reason && (
                    <Button
                      variant="secondary"
                      className={MAIN_ACTION}
                      aria-label={`Remove ${imbuement.item.name}`}
                      disabled={pendingId === imbuement.id}
                      onClick={(event) =>
                        onRemove(userItem, imbuement, event.currentTarget)
                      }
                    >
                      Remove
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </li>
        );
      })}
    </ul>
  );
}

type Imbuement = UserItemWithRelations["imbuements"][number];
