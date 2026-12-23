import type { ItemRarity, ItemType } from "@/drizzle/constants";
import { ItemRarities, ItemTypes, MAX_COOKING_BATCHES } from "@/drizzle/constants";
import { getTotalItemQuantity } from "@/libs/crafting";
import { ITEM_TYPE_LABELS } from "@/libs/itemsPage";

/**
 * Pixel width of a recipe's picture file, on the tiles and in the recipe window: large
 * enough for a sharp picture on the widest tile, some 240px.
 */
export const RECIPE_ART_WIDTH = 400;

/**
 * Judges recipes against what the player holds. `lockOf` says what else bars a recipe, such
 * as a rank; while the inventory is unknown, a recipe that is not barred has no status.
 */
export const recipeEntries = <T extends RecipeItem>(
  recipes: T[],
  userItems: OwnedItems | undefined,
  lockOf: (recipe: T) => string | null,
): RecipeEntry<T>[] => {
  // Many recipes ask for the same materials, so each is counted once.
  const owned = new Map<string, number>();
  const have = (items: OwnedItems, itemId: string) => {
    const known = owned.get(itemId) ?? getTotalItemQuantity(items, itemId);
    owned.set(itemId, known);
    return known;
  };
  return recipes.map((recipe): RecipeEntry<T> => {
    const lock = lockOf(recipe);
    if (lock) return { recipe, lock, status: "locked" };
    if (!userItems) return { recipe, lock };
    const isReady = recipe.craftingRequirements.every(
      ({ requirementItemId, quantity }) =>
        have(userItems, requirementItemId) >= quantity,
    );
    return { recipe, lock, status: isReady ? "ready" : "missing" };
  });
};

/** How many batches the player's materials are enough for, up to the limit of one job. */
export const affordableBatches = (recipe: RecipeItem, userItems: OwnedItems) =>
  recipe.craftingRequirements.reduce(
    (batches, { requirementItemId, quantity }) =>
      Math.min(
        batches,
        Math.floor(getTotalItemQuantity(userItems, requirementItemId) / quantity),
      ),
    MAX_COOKING_BATCHES,
  );

/**
 * What a list can be narrowed to: everything, what can be made now, and each item type when
 * there are several. What the list has none of is left out.
 */
export const recipeKinds = <T extends RecipeItem>(
  entries: RecipeEntry<T>[],
  readyLabel: string,
): { value: RecipeKind; label: string; count: number }[] => {
  const ready = entries.filter(({ status }) => status === "ready").length;
  const types = ItemTypes.map((type) => ({
    value: type,
    label: ITEM_TYPE_LABELS[type],
    count: entries.filter(({ recipe }) => recipe.itemType === type).length,
  })).filter(({ count }) => count > 0);
  return [
    { value: "ALL", label: "All", count: entries.length },
    ...(ready > 0
      ? [{ value: "READY" as const, label: readyLabel, count: ready }]
      : []),
    ...(types.length > 1 ? types : []),
  ];
};

/** Recipes of one kind and the picked rarities whose own or a material's name matches. */
export const filterRecipes = <T extends RecipeItem>(
  entries: RecipeEntry<T>[],
  { query, kind, rarities }: RecipeFilter,
) => {
  const text = query.trim().toLowerCase();
  const matches = (name: string | undefined) => !!name?.toLowerCase().includes(text);
  return entries.filter(
    ({ recipe, status }) =>
      (kind === "ALL" ||
        (kind === "READY" ? status === "ready" : recipe.itemType === kind)) &&
      (rarities.length === 0 || rarities.includes(recipe.rarity)) &&
      (matches(recipe.name) ||
        recipe.craftingRequirements.some(({ requirementItem }) =>
          matches(requirementItem?.name),
        )),
  );
};

/**
 * In the chosen order, and by name where that makes no difference. Locked meals stand by
 * the level they ask for, so the next one to unlock comes first.
 */
export const sortRecipes = <T extends RecipeItem>(
  entries: RecipeEntry<T>[],
  sort: RecipeSort,
) =>
  [...entries].sort(
    (a, b) =>
      (sort === "ready"
        ? statusRank(a) - statusRank(b) || lockedLevel(a) - lockedLevel(b)
        : sort === "rarity"
          ? ItemRarities.indexOf(b.recipe.rarity) -
            ItemRarities.indexOf(a.recipe.rarity)
          : 0) || a.recipe.name.localeCompare(b.recipe.name),
  );

export const RECIPE_SORTS = [
  { value: "ready", label: "Ready first" },
  { value: "rarity", label: "Rarity" },
  { value: "name", label: "Name" },
] as const;

const statusRank = ({ status }: RecipeEntry<RecipeItem>) =>
  status === "ready" ? 0 : status === "locked" ? 2 : 1;

const lockedLevel = ({ recipe, status }: RecipeEntry<RecipeItem>) =>
  status === "locked" ? (recipe.cookingMinLevel ?? 0) : 0;

type OwnedItems = Parameters<typeof getTotalItemQuantity>[0];

export type RecipeSort = (typeof RECIPE_SORTS)[number]["value"];

export type RecipeKind = "ALL" | "READY" | ItemType;

type RecipeFilter = { query: string; kind: RecipeKind; rarities: ItemRarity[] };

/** An item with the materials that one batch of it takes. */
export type RecipeItem = {
  id: string;
  name: string;
  image: string | null;
  rarity: ItemRarity;
  itemType: ItemType;
  /** The Cooking level a meal asks for. */
  cookingMinLevel?: number;
  craftingRequirements: {
    requirementItemId: string;
    quantity: number;
    requirementItem: { name: string; image: string | null; rarity: ItemRarity } | null;
  }[];
};

export type RecipeEntry<T extends RecipeItem> = {
  recipe: T;
  /** What bars the recipe whatever the player holds: "Requires Master rank". */
  lock: string | null;
  /** Left out while the player's items are unknown. */
  status?: "ready" | "missing" | "locked";
};
