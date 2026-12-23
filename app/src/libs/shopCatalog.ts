import { ItemRarities, ItemTypes } from "@/drizzle/constants";
import type { Item, ItemRarity } from "@/drizzle/schema";
import { byItemName } from "@/libs/item";
import { effectLabel } from "@/libs/itemStats";
import { hasRarity } from "@/libs/itemsPage";
import { capitalizeFirstLetter, formatBattleUsageType } from "@/utils/string";

/**
 * Pixel width of the wide shop's picture files, on the tiles and in the buy window: about
 * twice the widest tile's picture, which is some 210px just before the list changes from two
 * to four columns.
 */
export const SHOP_ART_WIDTH = 400;

export type ShopSort = "rarity" | "price" | "name" | "type";

/** Silver labels for the catalog and the purchase in each shop. */
export const SILVER_COPY = {
  seichi: {
    catalog: "seichi",
    purchase: "seichi silver",
  },
  silver: {
    catalog: "silver",
    purchase: "silver",
  },
} as const;

/** Sort choices of the catalog and their player-facing labels. */
export const SHOP_SORTS: { value: ShopSort; label: string }[] = [
  { value: "rarity", label: "Rarity" },
  { value: "price", label: "Price" },
  { value: "name", label: "Name" },
  { value: "type", label: "Type" },
];

/** Break rarity ties by the price in the shop's currency, then by name. */
const shopComparators: Record<ShopSort, (a: ShopSortable, b: ShopSortable) => number> =
  {
    rarity: (a, b) =>
      ItemRarities.indexOf(b.item.rarity) - ItemRarities.indexOf(a.item.rarity) ||
      a.price - b.price ||
      byItemName(a, b),
    price: (a, b) => a.price - b.price || byItemName(a, b),
    name: byItemName,
    type: (a, b) =>
      ItemTypes.indexOf(a.item.itemType) - ItemTypes.indexOf(b.item.itemType) ||
      byItemName(a, b),
  };

/** Sort a copy of the catalog to preserve the input order. */
export const sortShopItems = <T extends ShopSortable>(
  items: T[],
  sort: ShopSort,
): T[] => [...items].sort(shopComparators[sort]);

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
    labelOf: (value) =>
      value === "NONE"
        ? "No slot"
        : value === "ITEM"
          ? "Pouch or accessory"
          : capitalizeFirstLetter(value),
  },
  {
    key: "effect",
    label: "Effects",
    anyLabel: "Any effect",
    valuesOf: (item) => item.effects.map((effect) => effect.type),
    labelOf: effectLabel,
  },
  {
    key: "battleType",
    label: "Battle Type",
    anyLabel: "Any battle type",
    valuesOf: (item) => [item.battleUsageType],
    labelOf: (value) => formatBattleUsageType(value as Item["battleUsageType"]),
  },
  {
    key: "actionCost",
    label: "Action Cost",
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
  hasRarity(filters.rarities)({ item }) &&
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

type ShopSortable = {
  item: Pick<Item, "name" | "rarity" | "itemType">;
  price: number;
};
