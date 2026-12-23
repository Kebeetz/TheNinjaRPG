"use client";

import { Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { UserItemWithRelations } from "@/drizzle/schema";
import { OwnedItemRow } from "@/layout/crafting/OwnedItemRow";
import { MAIN_ACTION } from "@/layout/items/controls";
import { RyoAmount } from "@/layout/items/RyoAmount";
import { calcItemRepairCost } from "@/libs/item";

/**
 * The player's damaged items, each with its durability, what its repair costs and a Repair
 * button. A repair the player cannot pay says how much is missing instead, and while
 * nothing can be repaired (`isBlocked`) no row has a button.
 */
export function RepairList({
  items,
  money,
  isBusy,
  isBlocked,
  pendingId,
  onRepair,
}: {
  items: {
    userItem: UserItemWithRelations;
    /** The crystals its details name. */
    imbuements: UserItemWithRelations["imbuements"];
  }[];
  money: number;
  /** While any repair runs. */
  isBusy: boolean;
  isBlocked: boolean;
  /** The item being repaired, unless all of them are. */
  pendingId: string | undefined;
  onRepair: (userItemId: string) => void;
}) {
  return (
    <ul aria-label="Damaged items" className="flex flex-col">
      {items.map(({ userItem, imbuements }) => {
        const cost = calcItemRepairCost(userItem);
        const missing = cost - money;
        // A repair is paid before the inventory shows it, so its row stays as it was.
        const isRepairing = isBusy && (!pendingId || pendingId === userItem.id);
        const canPay = missing <= 0 || isRepairing;
        return (
          <li key={userItem.id}>
            <OwnedItemRow
              userItem={userItem}
              imbuements={imbuements}
              reason={
                canPay ? undefined : `You need ${missing.toLocaleString()} more ryo`
              }
              action={
                canPay &&
                !isBlocked && (
                  <Button
                    className={MAIN_ACTION}
                    aria-label={`Repair ${userItem.item.name}`}
                    onClick={() => onRepair(userItem.id)}
                    disabled={isBusy}
                    loading={pendingId === userItem.id}
                  >
                    <Wrench className="h-4 w-4" aria-hidden />
                    Repair
                  </Button>
                )
              }
            >
              <span className="text-muted-foreground">
                {userItem.durability} of {userItem.item.maxDurability} durability
              </span>
              <RyoAmount
                amount={cost}
                label="Repair cost"
                isSmall
                className="mt-[2px]"
              />
            </OwnedItemRow>
          </li>
        );
      })}
    </ul>
  );
}
