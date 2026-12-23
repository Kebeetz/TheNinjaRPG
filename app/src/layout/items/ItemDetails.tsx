"use client";

import type { ElementType, ReactNode } from "react";
import { api } from "@/app/_trpc/client";
import type { ItemRarity, ItemSlot } from "@/drizzle/constants";
import { ItemArt } from "@/layout/items/ItemArt";
import { rarityLabel, rarityTextClass } from "@/layout/items/rarity";
import { StatTone } from "@/layout/items/StatTone";
import { useWornComparison } from "@/layout/items/useWornComparison";
import { getPreferredDamageElement } from "@/libs/combat/elementalDamage";
import { applyActiveVariant, showsItemLevelBadge, userItemDisplay } from "@/libs/item";
import type {
  ComparableUserItem,
  ComparedStat,
  DetailedItem,
  EffectRow,
  OwnedState,
} from "@/libs/itemStats";
import {
  asUserItem,
  effectRows,
  effectText,
  fortificationRows,
  itemDetailRows,
  itemKindWord,
  mealEffectRows,
  userItemEffectRows,
} from "@/libs/itemStats";
import { slotName } from "@/libs/itemsPage";
import { isKessenPackId } from "@/libs/kessen/packs";
import { cn } from "@/libs/shadui";
import { parseHtml } from "@/utils/parse";
import { useUserDataSelector } from "@/utils/UserContext";
import type { ZodAllTags } from "@/validators/combat";

/**
 * The head of a window about one item: its art, name, rarity and kind, and its level. Chips
 * or prices go in as children.
 */
export function ItemHeading({
  item,
  level,
  titleAs: Title = "h2",
  artClassName,
  artRenditionWidth,
  children,
}: {
  item: {
    id: string;
    name: string;
    image: string | null | undefined;
    rarity: ItemRarity;
    slot: string;
  } & Parameters<typeof itemKindWord>[0];
  /** Shown for gear, which has levels. */
  level?: number;
  /** `DialogTitle` where the name is the window's title. */
  titleAs?: ElementType<{ className?: string; children?: ReactNode }>;
  /** The art's own size, where a window has room for a larger picture. */
  artClassName?: string;
  /** Pixel width of the picture file, where the art is larger than the usual icon. */
  artRenditionWidth?: number;
  children?: ReactNode;
}) {
  const kind = itemKindWord({ ...item, isPack: isKessenPackId(item.id) });
  const hasLevel = level !== undefined && showsItemLevelBadge(item);
  return (
    <header className="flex items-start gap-[12px]">
      <ItemArt
        image={item.image}
        alt={item.name}
        rarity={item.rarity}
        isShaded={false}
        renditionWidth={artRenditionWidth}
        className={cn("h-[84px] w-[84px] rounded-[12px]", artClassName)}
      />
      <div className="flex min-w-0 flex-1 flex-col gap-[2px]">
        <Title className="text-[1.417rem]/[1.24] font-bold tracking-normal wrap-break-word">
          {item.name}
        </Title>
        <p
          className={cn(
            "text-[1.083rem]/[1.31] font-bold",
            rarityTextClass[item.rarity],
          )}
        >
          {rarityLabel[item.rarity]} {kind.toLowerCase()}
        </p>
        {(hasLevel || children) && (
          <div className="text-muted-foreground mt-[5px] flex flex-wrap items-center gap-[6px] text-base/[1.33]">
            {hasLevel && (
              <span className="bg-muted text-foreground inline-flex items-center rounded-[6px] px-[7px] text-base/[1.75] font-bold whitespace-nowrap">
                Lv {level}
              </span>
            )}
            {children}
          </div>
        )}
      </div>
    </header>
  );
}

/**
 * Everything about an item in plain words, to read only: what its effects do, how it is
 * used, what it asks for and its description. It takes any item, owned or not; `owned` adds
 * one copy's level, wear, upgrades and imbuements. With `isCompared` it first shows the
 * item's stats beside those of the gear the player wears in its place. Furniture, cards and
 * card packs have no battle effects, so theirs are left out. What a seed, crop or
 * fertilizer does on the farm is not part of it and stands beside it. `isCompact` keeps to
 * effects, upgrades and how the item is used in battle, for small popovers there.
 * `hasFluidColumns` lists the details in one column where two would be too narrow to read.
 */
export function ItemDetails({
  item,
  owned,
  isCompared = false,
  isCompact = false,
  hasFluidColumns = false,
}: {
  item: DetailedItem &
    ComparableUserItem["item"] & {
      id: string;
      description: string;
      maxDurability: number;
    };
  /** One physical copy's own state, such as an auction lot's. */
  owned?: Partial<OwnedState>;
  isCompared?: boolean;
  isCompact?: boolean;
  hasFluidColumns?: boolean;
}) {
  const userItem = asUserItem(item, owned);
  const { comparison, slots, pick } = useWornComparison(userItem, isCompared);
  const { data: element } = useUserDataSelector(getPreferredDamageElement);
  const { data: bloodlines } = api.bloodline.getAllNames.useQuery(undefined, {
    enabled: !!item.bloodlineId,
  });
  const { data: skills } = api.skillTree.getAllNames.useQuery(undefined, {
    enabled: !!item.requiredSkillId,
  });
  const hasEffects =
    item.itemType !== "FURNITURE" &&
    item.itemType !== "CARD" &&
    !isKessenPackId(item.id);
  const effects = !hasEffects
    ? []
    : item.itemType === "MEAL"
      ? mealEffectRows((item.effects ?? []) as ZodAllTags[])
      : userItemEffectRows(userItem);
  const { imbuements } = userItemDisplay(userItem);
  const details = [
    ...itemDetailRows(
      item,
      {
        bloodline: bloodlines?.find(({ id }) => id === item.bloodlineId)?.name,
        skill: skills?.find(({ id }) => id === item.requiredSkillId)?.name,
      },
      userItem.level,
    ).filter(({ label }) => !isCompact || BATTLE_ROWS.includes(label)),
    ...fortificationRows(userItem),
  ];
  return (
    <div className="flex flex-col gap-[12px]">
      {comparison && (
        <Comparison
          wornName={comparison.worn && applyActiveVariant(comparison.worn).name}
          slot={comparison.slot}
          stats={comparison.stats}
          slots={slots}
          onPick={pick}
        />
      )}
      {effects.length > 0 && (
        <Effects
          label="Effects"
          rows={effects}
          hasValues={!comparison}
          element={element}
        />
      )}
      {imbuements.map((imbuement, index) => (
        // Two crystals of one kind can sit in the same item.
        <section key={`${imbuement.name}-${index}`} className="flex flex-col gap-[4px]">
          <h3 className="text-[1.042rem]/[1.36] font-bold">
            Imbued with {imbuement.name}
            {!item.canBeImbued && ", not in use"}
          </h3>
          {/* Battles skip the imbuements of an item that no longer allows them. */}
          {item.canBeImbued && (
            <Effects
              label={`Effects of ${imbuement.name}`}
              rows={effectRows(imbuement.effects, userItem.level, item)}
              hasValues
              element={element}
            />
          )}
        </section>
      ))}
      <section aria-label="Details" className="flex flex-col gap-[6px]">
        <dl
          className={cn(
            "grid gap-x-[16px] gap-y-[6px]",
            hasFluidColumns
              ? "grid-cols-[repeat(auto-fit,minmax(min(100%,max(9rem,calc(50%-8px))),1fr))]"
              : "grid-cols-2",
          )}
        >
          {details.map((row, index) => (
            // Two upgrades that are not in use can carry the same name.
            <div
              key={`${row.label}-${index}`}
              className="flex min-w-0 justify-between gap-[6px] text-[1.042rem]/[1.36]"
            >
              <dt className="text-muted-foreground">{row.label}</dt>
              <dd className="text-right font-bold">{row.value}</dd>
            </div>
          ))}
        </dl>
        {hasEffects && item.maxDurability > 0 && (
          <Durability current={userItem.durability} max={item.maxDurability} />
        )}
      </section>
      {!isCompact && item.description && (
        <div
          data-reading-text
          className="border-input text-muted-foreground border-t pt-[10px] text-[1.083rem] leading-snug"
        >
          {parseHtml(item.description)}
        </div>
      )}
    </div>
  );
}

/**
 * This item's stats beside the worn one's, coloured where they help or harm. An item for the
 * hands compares with one hand at a time, chosen above the table.
 */
function Comparison({
  wornName,
  slot,
  stats,
  slots,
  onPick,
}: {
  /** The worn item, unless the hand is empty. */
  wornName: string | undefined;
  slot: ItemSlot;
  stats: ComparedStat[];
  slots: ItemSlot[];
  onPick: (slot: ItemSlot) => void;
}) {
  return (
    <section
      aria-label={`Compared with ${wornName ?? `an empty ${slotName(slot)}`}`}
      className="flex flex-col gap-[8px]"
    >
      {slots.length > 1 && (
        <fieldset
          aria-label="Compared with"
          className="flex items-center justify-between gap-[8px]"
        >
          <span className="text-muted-foreground text-[1.083rem]" aria-hidden>
            Compared with
          </span>
          <span className="bg-muted flex h-[36px] rounded-[12px] p-[2px] pointer-coarse:h-[48px]">
            {slots.map((entry) => (
              <button
                key={entry}
                type="button"
                aria-pressed={entry === slot}
                onClick={() => onPick(entry)}
                className={cn(
                  "focus-visible:ring-ring cursor-pointer rounded-[10px] px-[14px] text-[1.083rem] whitespace-nowrap outline-none focus-visible:ring-2",
                  entry === slot
                    ? "bg-card text-foreground font-bold shadow-sm"
                    : "text-muted-foreground hover:text-foreground font-medium",
                )}
              >
                {slotName(entry)}
              </button>
            ))}
          </span>
        </fieldset>
      )}
      {stats.length > 0 ? (
        <table className="w-full border-collapse text-[1.083rem]/[1.31]">
          <thead>
            <tr className="text-base/[1.25] [&>*]:pb-[6px] [&>*]:align-bottom">
              <td />
              <th scope="col" className="pl-[8px] text-right font-bold">
                This item
              </th>
              <th scope="col" className="pl-[12px] text-right font-bold">
                {wornName ?? "Empty"}
              </th>
            </tr>
          </thead>
          <tbody>
            {stats.map((stat) => (
              <tr
                key={stat.key}
                className="border-input border-t [&>*]:py-[7px] [&>*]:align-top"
              >
                <th scope="row" className="text-muted-foreground text-left font-normal">
                  {stat.label}
                </th>
                <td className="pl-[8px] text-right font-bold tabular-nums">
                  <StatTone tone={stat.tone}>{stat.value ?? "None"}</StatTone>
                </td>
                <td className="text-muted-foreground pl-[12px] text-right tabular-nums">
                  {stat.worn ?? "None"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="text-muted-foreground text-[1.083rem]/[1.38]">The same stats</p>
      )}
    </section>
  );
}

/** What each effect does, in a sentence; with its amount where no comparison shows it. */
function Effects({
  label,
  rows,
  hasValues,
  element,
}: {
  label: string;
  rows: EffectRow[];
  hasValues: boolean;
  /** The viewer's own, which elemental damage takes. */
  element: string | undefined;
}) {
  return (
    <ul
      aria-label={label}
      className="text-muted-foreground flex flex-col gap-[4px] text-[1.042rem]/[1.36]"
    >
      {rows.map((row) => {
        const { title, text } = effectText(row, element);
        return (
          <li key={row.key}>
            <b className="text-foreground">{hasValues ? title : row.stat}</b>
            {text && `: ${text}`}
          </li>
        );
      })}
    </ul>
  );
}

/** Durability left, as a bar and in numbers. */
function Durability({ current, max }: { current: number; max: number }) {
  const percent = Math.round((current / max) * 100);
  return (
    <div className="text-muted-foreground flex items-center gap-[12px] text-[1.042rem]/[1.36]">
      <span>Durability</span>
      <span
        aria-hidden
        className="bg-muted h-[6px] flex-1 overflow-hidden rounded-full"
      >
        <span
          className={cn(
            "block h-full rounded-full",
            percent < 25
              ? "bg-red-600"
              : percent < 50
                ? "bg-orange-500"
                : "bg-green-600",
          )}
          style={{ width: `${percent}%` }}
        />
      </span>
      <span className="text-foreground font-bold tabular-nums">
        {current} / {max}
      </span>
    </div>
  );
}

/** The details that matter while choosing an action. */
const BATTLE_ROWS = [
  "Target",
  "Method",
  "Range",
  "Cooldown",
  "Chakra cost",
  "Stamina cost",
  "Health cost",
  "Action cost",
];
