"use client";

import type { ReactNode } from "react";
import { useRef, useState } from "react";
import { api } from "@/app/_trpc/client";
import type { RecipeBookQuery } from "@/hooks/useRecipeBook";
import ContentBox from "@/layout/ContentBox";
import { RecipeBrowser } from "@/layout/crafting/RecipeBrowser";
import { RecipeDetails } from "@/layout/crafting/RecipeDetails";
import { ItemDetails } from "@/layout/items/ItemDetails";
import Loader from "@/layout/Loader";
import Modal from "@/layout/Modal";
import {
  formatCraftingRank,
  getCraftingRank,
  getMissingCraftingRank,
} from "@/libs/crafting";
import { recipeEntries } from "@/libs/recipes";
import { useRequiredUserDataSelector } from "@/utils/UserContext";

/** The recipes a crafter knows, to look up: what each makes, takes and is still missing. */
export function RecipeBook({
  navigation,
  recipes,
}: {
  navigation: ReactNode;
  recipes: RecipeBookQuery;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const openerRef = useRef<HTMLElement>(null);
  const { data: userItems } = api.item.getUserItems.useQuery();
  const { data: profile } = useRequiredUserDataSelector((user) => ({
    craftingExperience: user.craftingExperience,
  }));
  const rank = getCraftingRank(profile?.craftingExperience ?? 0);
  const { data, isLoading, isError, refetch } = recipes;
  const known = data?.filter((item) => item.craftingRequirements.length > 0);
  const selected = known?.find((item) => item.id === selectedId);
  return (
    <>
      <ContentBox
        title="Recipe Book"
        subtitle="Your available recipes"
        defaultBackHref="/profile"
        topRightContent={navigation}
      >
        <p>
          Use recipe items to learn more recipes. You keep them when you change
          occupations.
        </p>
      </ContentBox>
      <ContentBox title="Recipes" subtitle="What you can craft" initialBreak>
        {isError && (
          <p role="alert">
            Could not load recipes.{" "}
            <button type="button" className="underline" onClick={() => void refetch()}>
              Try again
            </button>
          </p>
        )}
        {isLoading && <Loader explanation="Loading crafting recipes" />}
        {known && (
          <RecipeBrowser
            entries={recipeEntries(known, userItems, (item) => {
              const missing = getMissingCraftingRank(item, rank);
              return missing && `Requires ${formatCraftingRank(missing)} rank`;
            })}
            readyLabel="Ready to craft"
            missingLabel="Missing materials"
            emptyText="Use a recipe item to learn your first recipe."
            tagOf={(item) => (item.requiresRecipe ? "Learned" : undefined)}
            detailsOf={(item) =>
              item.craftingOutputQuantity > 1 && (
                <span className="block">Makes {item.craftingOutputQuantity}</span>
              )
            }
            onOpen={(item, opener) => {
              openerRef.current = opener;
              setSelectedId(item.id);
            }}
          />
        )}
      </ContentBox>
      <Modal
        title="Recipe Details"
        titleLabel={selected && `Recipe Details: ${selected.name}`}
        isOpen={!!selected}
        setIsOpen={(open) => !open && setSelectedId(null)}
        returnFocusRef={openerRef}
        focusTitleOnOpen
      >
        {selected && (
          <RecipeDetails
            recipe={selected}
            userItems={userItems}
            materialsLabel="Required Materials"
            facts={[
              {
                label: "Output per batch:",
                value: selected.craftingOutputQuantity,
              },
              {
                label: "Crafting rank:",
                value: formatCraftingRank(
                  getMissingCraftingRank(selected, "NOVICE") ?? "NOVICE",
                ),
              },
            ]}
            about={<ItemDetails item={selected} isCompared />}
          />
        )}
      </Modal>
    </>
  );
}
