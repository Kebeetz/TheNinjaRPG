import type { CRAFTING_RANK } from "@/drizzle/constants";
import {
  CRAFTING_MAX_IMBUED_ITEMS,
  CRAFTING_RANKS,
  MAP_WAKE_ISLAND_SECTOR,
} from "@/drizzle/constants";
import type { Item, UserData, UserItem } from "@/drizzle/schema";
import { actionStatusMessage, canAttemptAwakeAction } from "@/libs/actionReadiness";
import { formatCraftingRank, getMissingCraftingRank } from "@/libs/crafting";
import { calcHealCost, calcUserHealFinish } from "@/libs/hospital";
import { hasRequiredSkill, type SkillRequirementUser } from "@/libs/skillRequirements";
import { formatEnumLabel } from "@/utils/string";

/**
 * Why an imbuable item cannot take a crystal now, in the player's words, or null when it
 * can. These are the rules `occupation.imbueItem` applies to the item. A full item comes
 * first, as moving or unequipping it would not help.
 * @param crystalCount - Crystals already in the item
 */
export const getImbueItemBlockReason = (
  userItem: ItemPlace & { item: Pick<Item, "maxImbueNumber"> },
  craftingRank: CRAFTING_RANK,
  crystalCount: number,
): string | null => {
  const itemLimit = userItem.item.maxImbueNumber || 1;
  if (crystalCount >= itemLimit)
    return `Full: it holds ${itemLimit} crystal${itemLimit === 1 ? "" : "s"}`;
  if (crystalCount >= CRAFTING_MAX_IMBUED_ITEMS[craftingRank]) {
    const nextRank = CRAFTING_RANKS.find(
      (rank) => CRAFTING_MAX_IMBUED_ITEMS[rank] > crystalCount,
    );
    return nextRank
      ? `Reach ${formatCraftingRank(nextRank)} rank to add another crystal`
      : "Your crafting rank allows no more crystals";
  }
  return getPlaceBlockReason(userItem);
};

/**
 * Why no crystal can be added to or taken from an item where it is now: it must be in the
 * backpack, not worn, stored or promised to someone else.
 */
export const getPlaceBlockReason = (userItem: ItemPlace): string | null => {
  if (userItem.isInAuction) return "Reserved for an auction or trade";
  if (userItem.storedAtHome) return "In storage: take it out first";
  if (userItem.equipped !== "NONE") return "Equipped: unequip it first";
  return null;
};

/**
 * Why a crystal cannot go into the chosen item, or null when it can, by the rules of
 * `occupation.imbueItem`. What never fits the item comes before what the player can change.
 * @param imbuedIds - Item ids of the crystals already in the item
 */
export const getCrystalBlockReason = (
  crystal: Pick<UserItem, "itemId" | "isInAuction" | "craftingFinishedAt"> & {
    item: Pick<
      Item,
      | "itemType"
      | "rarity"
      | "crystalTargetTypes"
      | "battleUsageType"
      | "requiredSkillId"
    >;
  },
  target: Pick<Item, "itemType" | "battleUsageType">,
  imbuedIds: string[],
  craftingRank: CRAFTING_RANK,
  user: SkillRequirementUser,
  now: Date = new Date(),
): string | null => {
  const { item } = crystal;
  if (item.crystalTargetTypes && item.crystalTargetTypes !== target.itemType)
    return `Only fits items of the type ${formatEnumLabel(item.crystalTargetTypes)}`;
  if (item.battleUsageType === "PVE" && target.battleUsageType !== "PVE")
    return "Only fits PvE-only items";
  if (imbuedIds.includes(crystal.itemId)) return "Already in this item";
  const missingRank = getMissingCraftingRank(item, craftingRank);
  if (missingRank)
    return `Reach ${formatCraftingRank(missingRank)} rank to use ${item.rarity.toLowerCase()} crystals`;
  if (!hasRequiredSkill(item, user)) return "Activate its required skill first";
  if (crystal.isInAuction) return "Reserved for an auction or trade";
  if (crystal.craftingFinishedAt && new Date(crystal.craftingFinishedAt) > now)
    return "Still being crafted";
  return null;
};

/**
 * Why the player's status keeps them from imbuing and repairing, or null when it does not.
 * As in the server's `prepareActionReadiness`, a sleeper who wakes up automatically and a
 * hospital stay that is free or finished stop nothing.
 * @param now - Server time
 */
export const getStatusBlockReason = (
  user: UserData & Parameters<typeof calcUserHealFinish>[0],
  now: Date = new Date(),
): string | null => {
  if (user.status === "AWAKE") return null;
  const isResolvedByServer =
    user.status === "HOSPITALIZED"
      ? calcHealCost(user) === 0 || calcUserHealFinish(user) <= now
      : canAttemptAwakeAction(user);
  return isResolvedByServer && !user.battleId ? null : actionStatusMessage(user.status);
};

/** Why the player cannot imbue anything now, whatever the item, or null when they can. */
export const getImbueUserBlockReason = (
  user: Pick<UserData, "sector" | "serviceCraftUntil">,
  now: Date = new Date(),
): string | null => {
  if (user.sector === MAP_WAKE_ISLAND_SECTOR)
    return "You cannot imbue items on Wake Island.";
  if (user.serviceCraftUntil && user.serviceCraftUntil > now)
    return "Your crafting slot is taken by a service request. You can imbue again when it is done.";
  return null;
};

type ItemPlace = Pick<UserItem, "equipped" | "storedAtHome" | "isInAuction">;
