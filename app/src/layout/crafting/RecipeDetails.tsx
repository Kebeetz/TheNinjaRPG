import type { ReactNode } from "react";
import type { UserItemWithRelations } from "@/drizzle/schema";
import { MaterialRow } from "@/layout/crafting/MaterialRow";
import { ItemHeading } from "@/layout/items/ItemDetails";
import { getTotalItemQuantity } from "@/libs/crafting";
import type { RecipeItem } from "@/libs/recipes";
import { RECIPE_ART_WIDTH } from "@/libs/recipes";

/**
 * A recipe opened from its tile: the item it makes, the materials for the chosen number of
 * batches with how many the player has, what making it takes and gives, and what the item
 * does.
 */
export function RecipeDetails({
  recipe,
  userItems,
  batches = 1,
  materialsLabel,
  facts,
  children,
  about,
}: {
  recipe: RecipeItem & Omit<Parameters<typeof ItemHeading>[0]["item"], "rarity">;
  /** Left out while the player's items are unknown. */
  userItems: UserItemWithRelations[] | undefined;
  batches?: number;
  materialsLabel: string;
  /** Time, experience, output. */
  facts: { label: string; value: ReactNode }[];
  /** The choice of batches, between the materials and the facts. */
  children?: ReactNode;
  /** What the item does. */
  about: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-[14px]">
      <ItemHeading
        item={recipe}
        artClassName="h-[120px] w-[120px]"
        artRenditionWidth={RECIPE_ART_WIDTH}
        titleAs="h3"
      />
      {recipe.craftingRequirements.length > 0 && (
        <section className={PANEL}>
          <h4 className="text-[1.083rem] font-bold">{materialsLabel}</h4>
          <ul aria-label={materialsLabel}>
            {recipe.craftingRequirements.map((requirement, index) => (
              // A recipe can ask for the same material twice.
              <MaterialRow
                key={`${requirement.requirementItemId}-${index}`}
                material={requirement.requirementItem}
                need={requirement.quantity * batches}
                have={
                  userItems &&
                  getTotalItemQuantity(userItems, requirement.requirementItemId)
                }
              />
            ))}
          </ul>
        </section>
      )}
      {children}
      <dl className="flex flex-col gap-[4px] text-[1.083rem]/[1.31]">
        {facts.map(({ label, value }) => (
          <div key={label} className="flex justify-between gap-[12px]">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="text-right font-bold">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="border-input border-t pt-[14px]">{about}</div>
    </div>
  );
}

const PANEL = "rounded-[12px] bg-muted/55 px-[12px] py-[10px]";
