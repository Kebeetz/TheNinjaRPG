"use client";

import { Gem } from "lucide-react";
import { Children, type ReactNode, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { UserItemWithRelations } from "@/drizzle/schema";
import { OwnedItemRow } from "@/layout/crafting/OwnedItemRow";
import { MAIN_ACTION } from "@/layout/items/controls";
import { ItemEffects } from "@/layout/items/ItemRow";
import { effectRows } from "@/libs/itemStats";

/**
 * Imbuing in two steps: an item first, then a crystal, each with what it adds to that item.
 * What cannot be picked stays in sight below the rest, with its reason and no button. With a
 * `notice` nothing can be picked at all, so only the notice and those reasons show.
 */
export function ImbueSteps({
  items,
  chosen,
  crystals,
  notice,
  onChoose,
  onImbue,
}: {
  items: ImbueOption[];
  chosen: ImbueOption | undefined;
  /** The player's crystals, judged for the chosen item. */
  crystals: { userItem: UserItemWithRelations; reason: string | null }[];
  notice: string | null;
  onChoose: (userItemId: string | undefined) => void;
  /** `opener` gets the focus back when the confirmation closes. */
  onImbue: (crystalUserItemId: string, opener: HTMLElement) => void;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);

  /** The pressed button leaves with its step, so the focus goes to the next step's heading. */
  const choose = (userItemId: string | undefined) => {
    onChoose(userItemId);
    headingRef.current?.focus();
  };

  const blockedItems = (
    <BlockedRows key="items" title="Not possible right now">
      {items
        .filter(({ reason }) => reason)
        .map((option) => (
          <OwnedItemRow
            key={option.userItem.id}
            isLargeArt
            userItem={option.userItem}
            imbuements={option.imbuements}
            reason={option.reason}
          >
            <CrystalCount option={option} />
          </OwnedItemRow>
        ))}
    </BlockedRows>
  );

  if (notice)
    return (
      <div className={STEP}>
        <p className="text-muted-foreground" data-testid="imbue-blocked-message">
          {notice}
        </p>
        {blockedItems}
      </div>
    );

  const readyItems = items.filter(({ reason }) => !reason);
  const readyCrystals = crystals.filter(({ reason }) => !reason);
  return (
    <div className={STEP}>
      <h4
        ref={headingRef}
        tabIndex={-1}
        className="text-lg/[1.26] font-bold outline-none"
      >
        {chosen ? "Step 2 of 2: choose a crystal" : "Step 1 of 2: choose an item"}
      </h4>
      {chosen ? (
        <>
          <div className="border-input border-b pb-[8px]">
            <OwnedItemRow
              isLargeArt
              userItem={chosen.userItem}
              imbuements={chosen.imbuements}
              action={
                <Button
                  variant="secondary"
                  className={MAIN_ACTION}
                  aria-label="Change item"
                  onClick={() => choose(undefined)}
                >
                  Change
                </Button>
              }
            >
              <CrystalCount option={chosen} />
            </OwnedItemRow>
          </div>
          {readyCrystals.length === 0 && (
            <p className="text-muted-foreground">
              None of your crystals can go into this item.
            </p>
          )}
          <Rows label="Crystals that fit">
            {readyCrystals.map(({ userItem }) => (
              <OwnedItemRow
                key={userItem.id}
                isLargeArt
                userItem={userItem}
                action={
                  <Button
                    className={MAIN_ACTION}
                    aria-label={`Imbue with ${userItem.item.name}`}
                    onClick={(event) => onImbue(userItem.id, event.currentTarget)}
                  >
                    <Gem className="h-4 w-4" aria-hidden />
                    Imbue
                  </Button>
                }
              >
                <ItemEffects
                  rows={effectRows(
                    userItem.item.effects,
                    chosen.userItem.level,
                    chosen.userItem.item,
                  )}
                />
              </OwnedItemRow>
            ))}
          </Rows>
          <BlockedRows key="crystals" title="Crystals you cannot use here">
            {crystals
              .filter(({ reason }) => reason)
              .map(({ userItem, reason }) => (
                <OwnedItemRow
                  key={userItem.id}
                  isLargeArt
                  userItem={userItem}
                  reason={reason}
                />
              ))}
          </BlockedRows>
        </>
      ) : (
        <>
          {readyItems.length === 0 && (
            <p className="text-muted-foreground">
              None of your items can take a crystal right now.
            </p>
          )}
          <Rows label="Items that can take a crystal">
            {readyItems.map((option) => (
              <OwnedItemRow
                key={option.userItem.id}
                isLargeArt
                userItem={option.userItem}
                imbuements={option.imbuements}
                action={
                  <Button
                    className={MAIN_ACTION}
                    aria-label={`Choose ${option.userItem.item.name}`}
                    onClick={() => choose(option.userItem.id)}
                  >
                    Choose
                  </Button>
                }
              >
                <CrystalCount option={option} />
              </OwnedItemRow>
            ))}
          </Rows>
          {blockedItems}
        </>
      )}
    </div>
  );
}

/** How many crystals the item has, of those it can take. */
const CrystalCount = ({ option }: { option: ImbueOption }) => (
  <span className="text-muted-foreground">
    {option.imbuements.length} of {option.limit} crystal{option.limit === 1 ? "" : "s"}
  </span>
);

/** What cannot be picked and why: the first few, and the rest on request. */
const BlockedRows = ({ title, children }: { title: string; children: ReactNode }) => {
  const [isAll, setIsAll] = useState(false);
  const rows = Children.toArray(children);
  if (rows.length === 0) return null;
  return (
    <section aria-label={title} className="mt-[6px] flex flex-col gap-[4px]">
      <h5 className="text-muted-foreground font-bold">{title}</h5>
      <Rows label={title}>{isAll ? rows : rows.slice(0, BLOCKED_SHOWN)}</Rows>
      {rows.length > BLOCKED_SHOWN && (
        <Button
          variant="ghost"
          className={`${MAIN_ACTION} self-start`}
          aria-expanded={isAll}
          onClick={() => setIsAll(!isAll)}
        >
          {isAll ? "Show fewer" : `Show ${rows.length - BLOCKED_SHOWN} more`}
        </Button>
      )}
    </section>
  );
};

const Rows = ({ label, children }: { label: string; children: ReactNode[] }) =>
  children.length > 0 && (
    <ul aria-label={label} className="flex flex-col">
      {Children.map(children, (row) => (
        <li>{row}</li>
      ))}
    </ul>
  );

const STEP = "flex flex-col gap-[10px]";

const BLOCKED_SHOWN = 4;

/** An item that takes crystals, with those in it and why it cannot take another. */
export type ImbueOption = {
  userItem: UserItemWithRelations;
  /** The finished ones. */
  imbuements: UserItemWithRelations["imbuements"];
  limit: number;
  reason: string | null;
};
