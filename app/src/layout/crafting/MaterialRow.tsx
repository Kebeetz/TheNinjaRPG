import { Check, X } from "lucide-react";
import type { ItemRarity } from "@/drizzle/constants";
import { ItemArt } from "@/layout/items/ItemArt";
import { rarityLabel } from "@/layout/items/rarity";
import { cn } from "@/libs/shadui";

/**
 * One material of a recipe: its art and name, how many are needed and, where the player's
 * items are known, how many there are, with a word that says whether that is enough.
 */
export function MaterialRow({
  material,
  need,
  have,
}: {
  /** Null once the item has been removed from the game. */
  material: { name: string; image: string | null; rarity: ItemRarity } | null;
  need: number;
  have?: number;
}) {
  const missing = have === undefined ? 0 : Math.max(0, need - have);
  const Icon = missing ? X : Check;
  return (
    <li className="flex items-center gap-[12px] py-[5px] text-[1.083rem]/[1.31]">
      <ItemArt
        image={material?.image}
        alt=""
        rarity={material?.rarity}
        isShaded={false}
        className="h-[44px] w-[44px] rounded-[10px]"
      />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="font-bold wrap-break-word">
          {material?.name ?? "Removed item"}
        </span>
        {material && <span className="sr-only">{rarityLabel[material.rarity]}</span>}
        <span className="text-muted-foreground tabular-nums">
          {have === undefined
            ? `Needs ${need.toLocaleString()}`
            : `Have ${have.toLocaleString()} of ${need.toLocaleString()}`}
        </span>
      </span>
      {have !== undefined && (
        <span
          className={cn(
            "flex shrink-0 items-center gap-[4px] font-bold tabular-nums",
            missing ? "text-red-700 dark:text-red-400" : "text-success",
          )}
        >
          <Icon className="h-[14px] w-[14px]" aria-hidden />
          {missing ? `${missing.toLocaleString()} missing` : "Enough"}
        </span>
      )}
    </li>
  );
}
