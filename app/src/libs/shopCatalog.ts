import { ItemRarities, ItemTypes } from "@/drizzle/constants";
import type { Item, ItemRarity, ItemType } from "@/drizzle/schema";
import { byItemName } from "@/libs/item";
import { effectLabel } from "@/libs/itemStats";
import { ITEM_TYPE_LABELS } from "@/libs/itemsPage";
import { formatBattleUsageType, formatEnumLabel } from "@/utils/string";

/**
 * Pixel width of the shop's picture files, on the tiles and in the buy window: about twice
 * the widest tile's picture, which is some 210px just before the list changes from two to
 * four columns.
 */
export const SHOP_ART_WIDTH = 400;

export type ShopSort = "rarity" | "price" | "name" | "type";

/** Sort choices of the catalog and their player-facing labels. */
export const SHOP_SORTS: { value: ShopSort; label: string }[] = [
  { value: "rarity", label: "Rarity" },
  { value: "price", label: "Price" },
  { value: "name", label: "Name" },
  { value: "type", label: "Type" },
];

/** Rarest first, then the cheapest: the order gear is chosen in, as in the backpack. */
const shopComparators: Record<
  ShopSort,
  <T extends ShopSortable>(a: T, b: T, priceOf: (item: T) => number) => number
> = {
  rarity: (a, b, priceOf) =>
    ItemRarities.indexOf(b.rarity) - ItemRarities.indexOf(a.rarity) ||
    priceOf(a) - priceOf(b) ||
    byItemName(a, b),
  price: (a, b, priceOf) => priceOf(a) - priceOf(b) || byItemName(a, b),
  name: (a, b) => byItemName(a, b),
  type: (a, b) =>
    ItemTypes.indexOf(a.itemType) - ItemTypes.indexOf(b.itemType) || byItemName(a, b),
};

/** A sorted copy of the catalog; the input keeps its order. */
export const sortShopItems = <T extends ShopSortable>(
  items: T[],
  sort: ShopSort,
  priceOf: (item: T) => number,
): T[] => [...items].sort((a, b) => shopComparators[sort](a, b, priceOf));

/** "All" plus one chip per item type in stock, in the game's type order, with counts. */
export const shopTypeChips = (
  items: Pick<Item, "itemType">[],
): { value: ItemType | "ALL"; label: string; count: number }[] => [
  { value: "ALL", label: "All", count: items.length },
  ...ItemTypes.flatMap((type) => {
    const count = items.filter((item) => item.itemType === type).length;
    return count > 0 ? [{ value: type, label: ITEM_TYPE_LABELS[type], count }] : [];
  }),
];

/**
 * What the catalog can be narrowed to besides type and rarity: how each choice reads an item
 * and names its values.
 */
export const SHOP_CHOICES: {
  key: ShopChoice;
  label: string;
  anyLabel: string;
  valuesOf: (item: ShopFilterable) => string[];
  labelOf: (value: string) => string;
}[] = [
  {
    key: "slot",
    label: "Slot",
    anyLabel: "Any slot",
    valuesOf: (item) => [item.slot],
    labelOf: (value) => (value === "NONE" ? "No slot" : formatEnumLabel(value)),
  },
  {
    key: "effect",
    label: "Effect",
    anyLabel: "Any effect",
    valuesOf: (item) => item.effects.map((effect) => effect.type),
    labelOf: effectLabel,
  },
  {
    key: "battleType",
    label: "Battle type",
    anyLabel: "Any battle type",
    valuesOf: (item) => [item.battleUsageType],
    labelOf: (value) => formatBattleUsageType(value as Item["battleUsageType"]),
  },
  {
    key: "actionCost",
    label: "Action cost",
    anyLabel: "Any action cost",
    valuesOf: (item) => [String(item.actionCostPerc)],
    labelOf: (value) => `${value}% action cost`,
  },
];

export const NO_SHOP_FILTERS: ShopFilters = {
  rarities: [],
  slot: [],
  effect: [],
  battleType: [],
  actionCost: [],
};

/** Whether an item has one of the picked values of every choice that has any picked. */
export const matchesShopFilters = (item: ShopFilterable, filters: ShopFilters) =>
  (filters.rarities.length === 0 || filters.rarities.includes(item.rarity)) &&
  SHOP_CHOICES.every(
    ({ key, valuesOf }) =>
      filters[key].length === 0 ||
      valuesOf(item).some((value) => filters[key].includes(value)),
  );

/**
 * The choices worth offering for these items, each with the values they have, by name. A
 * choice none of whose values would leave an item out is left out itself, unless something
 * is picked there.
 */
export const shopChoiceOptions = (items: ShopFilterable[], filters: ShopFilters) =>
  SHOP_CHOICES.map((choice) => ({
    ...choice,
    options: [...new Set([...filters[choice.key], ...items.flatMap(choice.valuesOf)])]
      .map((value) => ({ value, label: choice.labelOf(value) }))
      .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true })),
  })).filter(
    ({ key, options, valuesOf }) =>
      filters[key].length > 0 ||
      options.some(({ value }) =>
        items.some((item) => !valuesOf(item).includes(value)),
      ),
  );

/** A copy of the list with `value` added, or without it if it was there. */
export const toggled = <T>(list: T[], value: T): T[] =>
  list.includes(value) ? list.filter((entry) => entry !== value) : [...list, value];

type ShopChoice = "slot" | "effect" | "battleType" | "actionCost";

/** The picked values of every choice; several of one choice widen the list. */
export type ShopFilters = Record<ShopChoice, string[]> & { rarities: ItemRarity[] };

type ShopFilterable = Pick<
  Item,
  "rarity" | "slot" | "effects" | "battleUsageType" | "actionCostPerc"
>;

type ShopSortable = Pick<Item, "name" | "rarity" | "itemType">;
