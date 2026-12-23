import type { ItemRarity } from "@/drizzle/constants";

/** Player-facing rarity names shared by cards and inspectors. */
export const rarityLabel: Record<ItemRarity, string> = {
  COMMON: "Common",
  RARE: "Rare",
  EPIC: "Epic",
  LEGENDARY: "Legendary",
};

/** Rarity text colors shared by cards and inspectors. */
export const rarityTextClass: Record<ItemRarity, string> = {
  COMMON: "text-slate-600 dark:text-slate-300",
  RARE: "text-blue-700 dark:text-blue-300",
  EPIC: "text-violet-700 dark:text-violet-300",
  LEGENDARY: "text-amber-700 dark:text-amber-300",
};

/** Rarity frame colours around item art. */
export const rarityFrameClass: Record<ItemRarity, string> = {
  COMMON: "border-slate-400",
  RARE: "border-blue-500",
  EPIC: "border-violet-500",
  LEGENDARY: "border-amber-500",
};
