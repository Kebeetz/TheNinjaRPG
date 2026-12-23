import { expect, it } from "bun:test";
import type { ItemRarity, ItemType } from "@/drizzle/constants";
import { MAX_COOKING_BATCHES } from "@/drizzle/constants";
import type { RecipeItem } from "@/libs/recipes";
import {
  affordableBatches,
  filterRecipes,
  recipeEntries,
  recipeKinds,
  sortRecipes,
} from "@/libs/recipes";

const recipe = (
  name: string,
  itemType: ItemType,
  rarity: ItemRarity,
  needs: Record<string, number>,
): RecipeItem => ({
  id: name,
  name,
  image: null,
  itemType,
  rarity,
  craftingRequirements: Object.entries(needs).map(([id, quantity]) => ({
    requirementItemId: id,
    quantity,
    requirementItem: { name: id, image: null, rarity: "COMMON" },
  })),
});

const blade = recipe("Blade", "WEAPON", "RARE", { iron: 4 });
const axe = recipe("Axe", "WEAPON", "COMMON", { iron: 6, wood: 1 });
const vest = recipe("Vest", "ARMOR", "LEGENDARY", { silk: 1 });

const stack = (itemId: string, quantity: number, isInAuction = false) => ({
  itemId,
  quantity,
  isInAuction,
  craftingFinishedAt: null,
});
/** Two stacks of iron that count together, and one that an auction holds. */
const owned = [
  stack("iron", 5),
  stack("iron", 4),
  stack("iron", 90, true),
  stack("silk", 1),
] as never;

const entries = recipeEntries([vest, blade, axe], owned, (item) =>
  item.rarity === "LEGENDARY" ? "Requires Forgemaster rank" : null,
);
const names = (list: { recipe: RecipeItem }[]) =>
  list.map((entry) => entry.recipe.name);

it("says which recipes are ready, lack a material or are locked", () => {
  expect(entries.map(({ status }) => status)).toEqual(["locked", "ready", "missing"]);
});

it("gives no status before the player's items are known, except to locked recipes", () => {
  const unknown = recipeEntries([blade, vest], undefined, (item) =>
    item === vest ? "Requires Forgemaster rank" : null,
  );
  expect(unknown.map(({ status }) => status)).toEqual([undefined, "locked"]);
});

it("counts the batches the scarcest material is enough for, within one job's limit", () => {
  expect(affordableBatches(blade, owned)).toBe(2);
  expect(affordableBatches(axe, owned)).toBe(0);
  const plenty = [stack("iron", 4 * (MAX_COOKING_BATCHES + 5))] as never;
  expect(affordableBatches(blade, plenty)).toBe(MAX_COOKING_BATCHES);
});

it("offers only the kinds a list has, and types only where there are several", () => {
  expect(recipeKinds(entries, "Ready to craft")).toEqual([
    { value: "ALL", label: "All", count: 3 },
    { value: "READY", label: "Ready to craft", count: 1 },
    { value: "WEAPON", label: "Weapons", count: 2 },
    { value: "ARMOR", label: "Armor", count: 1 },
  ]);
  const missing = entries.filter((entry) => entry.recipe === axe);
  expect(recipeKinds(missing, "Ready to craft").map(({ value }) => value)).toEqual([
    "ALL",
  ]);
});

it("finds recipes by name or material, within a kind and the picked rarities", () => {
  const all = { query: "", kind: "ALL" as const, rarities: [] };
  expect(names(filterRecipes(entries, { ...all, query: " WOOD " }))).toEqual(["Axe"]);
  expect(names(filterRecipes(entries, { ...all, query: "ves" }))).toEqual(["Vest"]);
  expect(names(filterRecipes(entries, { ...all, kind: "READY" }))).toEqual(["Blade"]);
  expect(
    names(filterRecipes(entries, { ...all, kind: "WEAPON", rarities: ["COMMON"] })),
  ).toEqual(["Axe"]);
});

it("sorts what can be made first, by rarity or by name", () => {
  expect(names(sortRecipes(entries, "ready"))).toEqual(["Blade", "Axe", "Vest"]);
  expect(names(sortRecipes(entries, "rarity"))).toEqual(["Vest", "Blade", "Axe"]);
  expect(names(sortRecipes(entries, "name"))).toEqual(["Axe", "Blade", "Vest"]);
});

it("puts the locked meal that unlocks next before the others", () => {
  const meals = [
    { ...recipe("Apple pie", "MEAL", "COMMON", {}), cookingMinLevel: 30 },
    { ...recipe("Rice bowl", "MEAL", "COMMON", {}), cookingMinLevel: 5 },
  ];
  const locked = recipeEntries(meals, owned, () => "Requires a level");
  expect(names(sortRecipes(locked, "ready"))).toEqual(["Rice bowl", "Apple pie"]);
});
