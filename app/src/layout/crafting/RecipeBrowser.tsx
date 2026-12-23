"use client";

import type { LucideIcon } from "lucide-react";
import {
  Boxes,
  CircleCheck,
  Diamond,
  FlaskConical,
  Gem,
  KeyRound,
  Lamp,
  Layers,
  LayoutGrid,
  Search,
  Shapes,
  Shield,
  Shirt,
  SlidersHorizontal,
  Soup,
  Swords,
  Wheat,
} from "lucide-react";
import type { MouseEvent, ReactNode } from "react";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Button } from "@/components/ui/button";
import type { ItemRarity } from "@/drizzle/constants";
import { ItemRarities } from "@/drizzle/constants";
import { CHOSEN, MAIN_ACTION } from "@/layout/items/controls";
import { FilterChips } from "@/layout/items/FilterChips";
import { FilterWindow } from "@/layout/items/FilterWindow";
import { ItemTile } from "@/layout/items/ItemTile";
import { rarityLabel } from "@/layout/items/rarity";
import { ScrollStrip } from "@/layout/items/ScrollStrip";
import type { RecipeEntry, RecipeItem, RecipeKind, RecipeSort } from "@/libs/recipes";
import {
  filterRecipes,
  RECIPE_ART_WIDTH,
  RECIPE_SORTS,
  recipeKinds,
  sortRecipes,
} from "@/libs/recipes";
import { cn } from "@/libs/shadui";

/**
 * Recipes as item tiles that say whether each can be made now, with a search over names and
 * materials, a strip of item types and the filter window. Long lists open in steps, so what
 * follows them on the page stays in reach.
 */
export function RecipeBrowser<T extends RecipeItem>({
  entries,
  readyLabel,
  missingLabel,
  emptyText = "No recipes found",
  tagOf,
  detailsOf,
  onOpen,
}: {
  entries: RecipeEntry<T>[];
  /** What a recipe says whose materials the player has: "Ready to craft". */
  readyLabel: string;
  missingLabel: string;
  /** Where there is not a single recipe. */
  emptyText?: string;
  tagOf?: (recipe: T) => string | undefined;
  /** Lines on a tile between its name and whether it can be made. */
  detailsOf?: (recipe: T) => ReactNode;
  /** `opener` is the tile, which gets the focus back when the recipe closes. */
  onOpen: (recipe: T, opener: HTMLElement) => void;
}) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<RecipeSort>("ready");
  const [pickedKind, setPickedKind] = useState<RecipeKind>("ALL");
  const [rarities, setRarities] = useState<ItemRarity[]>([]);
  const [isFiltering, setIsFiltering] = useState(false);
  const [limit, setLimit] = useState(STEP);
  const filterRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const kinds = recipeKinds(entries, readyLabel);
  // A kind that no recipe is left of falls back to everything.
  const kind = kinds.some(({ value }) => value === pickedKind) ? pickedKind : "ALL";
  const found = sortRecipes(filterRecipes(entries, { query, kind, rarities }), sort);
  const ofKind = filterRecipes(entries, { query: "", kind, rarities: [] });

  /** Another filter starts at the list's top again. */
  const restart =
    <V,>(set: (value: V) => void) =>
    (value: V) => {
      set(value);
      setLimit(STEP);
    };
  const pickKind = restart(setPickedKind);
  const pickRarities = restart(setRarities);
  const toggleRarity = (rarity: ItemRarity) =>
    pickRarities(
      rarities.includes(rarity)
        ? rarities.filter((entry) => entry !== rarity)
        : [...rarities, rarity],
    );
  const clear = () => {
    pickKind("ALL");
    setRarities([]);
  };
  const showMore = () => {
    flushSync(() => setLimit(limit + STEP));
    // The button leaves with the last step, so the focus goes on to the first new recipe.
    listRef.current?.querySelectorAll<HTMLElement>("[data-item-id]")[limit]?.focus();
  };

  return (
    <div className="@container flex min-w-0 flex-col gap-[10px]">
      <div className="flex items-center gap-[8px]">
        <label className="border-input bg-background text-muted-foreground focus-within:ring-ring flex h-[36px] min-w-0 flex-1 items-center gap-[8px] rounded-[10px] border px-[10px] focus-within:ring-2 pointer-coarse:h-[44px]">
          <Search className="h-[16px] w-[16px] shrink-0" aria-hidden />
          <span className="sr-only">Search recipes</span>
          <input
            type="search"
            value={query}
            onChange={(event) => restart(setQuery)(event.target.value)}
            placeholder="Search by name or material..."
            className="text-foreground h-full min-w-0 flex-1 bg-transparent text-[1.083rem] outline-none pointer-coarse:text-[16px]"
          />
        </label>
        <Button
          ref={filterRef}
          type="button"
          variant="outline"
          aria-haspopup="dialog"
          aria-label={`Filter and sort${rarities.length ? `, ${rarities.length} on` : ""}`}
          onClick={() => setIsFiltering(true)}
          className={cn(MAIN_ACTION, "bg-card shrink-0")}
        >
          <SlidersHorizontal className="h-[16px] w-[16px]" aria-hidden />
          Filter
        </Button>
      </div>
      {kinds.length > 1 && (
        <ScrollStrip active={kind} noun="recipe types">
          {kinds.map(({ value, label, count }) => {
            const Icon = KIND_ICONS[value];
            return (
              <button
                key={value}
                type="button"
                aria-pressed={value === kind}
                aria-label={`${label}, ${count}`}
                onClick={() => pickKind(value)}
                className={cn(
                  "text-muted-foreground hover:text-foreground focus-visible:ring-ring flex h-[44px] shrink-0 cursor-pointer items-center gap-[7px] rounded-[12px] px-[12px] text-[1.083rem] font-semibold whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-inset",
                  value === kind && CHOSEN,
                )}
              >
                <Icon className="h-[18px] w-[18px]" aria-hidden />
                {label}
                <span className="text-[1rem] font-medium tabular-nums">{count}</span>
              </button>
            );
          })}
        </ScrollStrip>
      )}
      <FilterChips
        chips={rarities.map((rarity) => ({
          key: rarity,
          label: rarityLabel[rarity],
          count: countOf(ofKind, rarity),
          onRemove: () => toggleRarity(rarity),
        }))}
        onClear={() => pickRarities([])}
        onTaken={() => filterRef.current?.focus()}
      />
      {found.length === 0 ? (
        <p role="status" className="text-muted-foreground py-[20px] text-center">
          {entries.length === 0 ? emptyText : "No recipes match"}
        </p>
      ) : (
        <>
          {/* Two tiles on a phone, three in the classic centre column and four where a
              layout is wider, so the art stays large in all of them. */}
          <ul
            ref={listRef}
            aria-label="Recipes"
            className="grid list-none grid-cols-2 gap-[10px] @min-[480px]:grid-cols-3 @min-[600px]:gap-[14px] @min-[760px]:grid-cols-4"
          >
            {found.slice(0, limit).map(({ recipe, lock, status }) => (
              <li key={recipe.id} className="flex min-w-0">
                <ItemTile
                  item={recipe}
                  tag={tagOf?.(recipe)}
                  artRenditionWidth={RECIPE_ART_WIDTH}
                  isArtShaded={false}
                  opensWindow
                  onClick={(event: MouseEvent<HTMLButtonElement>) =>
                    onOpen(recipe, event.currentTarget)
                  }
                  note={
                    <>
                      {detailsOf?.(recipe)}
                      {status && (
                        <span
                          className={cn(
                            "block font-bold",
                            status === "ready" && "text-success",
                            status === "missing" && "text-red-700 dark:text-red-300",
                          )}
                        >
                          {lock ?? (status === "ready" ? readyLabel : missingLabel)}
                        </span>
                      )}
                    </>
                  }
                />
              </li>
            ))}
          </ul>
          <div className="text-muted-foreground flex flex-col items-center gap-[8px]">
            <p role="status">
              {found.length > limit
                ? `Showing ${limit} of ${found.length} recipes`
                : `${found.length} ${found.length === 1 ? "recipe" : "recipes"}`}
            </p>
            {found.length > limit && (
              <Button
                type="button"
                variant="outline"
                onClick={showMore}
                className={cn(MAIN_ACTION, "bg-card text-foreground")}
              >
                Show more recipes
              </Button>
            )}
          </div>
        </>
      )}
      {isFiltering && (
        <FilterWindow
          sorts={[...RECIPE_SORTS]}
          sort={sort}
          onSort={restart(setSort)}
          kinds={kinds.map((entry) => ({ ...entry, icon: KIND_ICONS[entry.value] }))}
          kind={kind}
          onKind={pickKind}
          rarities={[...ItemRarities]
            .reverse()
            .map((rarity) => ({ rarity, count: countOf(ofKind, rarity) }))}
          pickedRarities={rarities}
          onRarity={toggleRarity}
          onClear={clear}
          shownCount={found.length}
          noun="recipe"
          onClose={() => setIsFiltering(false)}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            filterRef.current?.focus();
          }}
        />
      )}
    </div>
  );
}

const countOf = (entries: RecipeEntry<RecipeItem>[], rarity: ItemRarity) =>
  entries.filter(({ recipe }) => recipe.rarity === rarity).length;

/** How many recipes show at first, and with each press: whole rows of two, three or four. */
const STEP = 12;

const KIND_ICONS: Record<RecipeKind, LucideIcon> = {
  ALL: LayoutGrid,
  READY: CircleCheck,
  WEAPON: Swords,
  CONSUMABLE: FlaskConical,
  ARMOR: Shield,
  ACCESSORY: Gem,
  MATERIAL: Boxes,
  COOKING: Wheat,
  MEAL: Soup,
  KEYSTONE: KeyRound,
  CRYSTAL: Diamond,
  FURNITURE: Lamp,
  COSMETIC: Shirt,
  CARD: Layers,
  OTHER: Shapes,
};
