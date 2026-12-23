import { describe, expect, it } from "bun:test";
import type { Item, UserData } from "@/drizzle/schema";
import {
  describeMealEffect,
  getCookingExperience,
  getCookingLevel,
  getCookingRank,
  getCookingSeconds,
} from "@/libs/cooking";
import {
  canEquipAdditional,
  getEquipBlockReason,
  getHomeStorageBucket,
  getInventoryBucket,
  isEquippableUserItem,
  nonCombatConsume,
} from "@/libs/item";

import {
  DecreaseCraftingTime,
  DecreasePoolCostTag,
  IncreaseDamageGivenTag,
  IncreaseRegenerationTag,
  IncreaseStatTag,
} from "@/validators/combat";

describe("Cooking progression", () => {
  it("shows a timed crafting reduction with its actual percentage", () => {
    expect(
      describeMealEffect({
        effects: [DecreaseCraftingTime.parse({ power: 12.5 })],
        mealDurationSeconds: 120,
      }),
    ).toBe("Faster crafting 12.5%, for 2m");
  });
  it("describes a combat meal by its real power, not its authored description", () => {
    const describeMeal = (effect: Item["effects"][number]) =>
      describeMealEffect({ effects: [effect], mealDurationSeconds: 10_800 });
    expect(
      describeMeal(
        IncreaseDamageGivenTag.parse({
          power: 5,
          powerPerLevel: 1,
          rounds: 3,
          calculation: "percentage",
          description: "Increases the power of your damage by 3.",
        }),
      ),
    ).toBe("Damage given +5%, for 3h");
    expect(
      describeMeal(IncreaseStatTag.parse({ power: 5, calculation: "percentage" })),
    ).toBe("Offence and Defence +5% for offence and defence, for 3h");
    expect(describeMeal(IncreaseRegenerationTag.parse({ power: 10 }))).toBe(
      "Regeneration +10%, for 3h",
    );
    expect(describeMeal(IncreaseRegenerationTag.parse({ power: 0 }))).toBe("Lasts 3h");
    // This tag has rounds even where none are stored; a meal runs on the clock.
    expect(
      describeMeal(DecreasePoolCostTag.parse({ power: 5, poolsAffected: ["Chakra"] })),
    ).toBe("Pool cost \u22125% chakra, for 3h");
  });
  it.each([
    [0, 1, "Apprentice Cook"],
    [150000, 25, "Chef"],
    [612500, 50, "1 Star Master Chef"],
    [1387500, 75, "2 Star Master Chef"],
    [3244500, 100, "3 Star Master Chef"],
  ])("maps %s XP to the Farming level and Cooking rank", (experience, level, title) => {
    expect(getCookingLevel(Number(experience))).toBe(Number(level));
    expect(getCookingRank(Number(experience)).title as string).toBe(String(title));
    if (Number(experience) > 0)
      expect(getCookingLevel(Number(experience) - 1)).toBe(Number(level) - 1);
  });
  it("times each output meal, with shrine bonuses increasing the duration", () => {
    expect(
      getCookingSeconds({ cookingTimeSeconds: 60, cookingOutputQuantity: 3 }, 2, 0.1),
    ).toBe(396);
  });
  it("floors the XP of a whole job, with the Territory War boost as a fraction", () => {
    expect(getCookingExperience(7, 3)).toBe(21);
    expect(getCookingExperience(7, 3, 0.25)).toBe(26);
  });
  it("stores Meals in cooking and makes them edible outside battle", () => {
    const item = { itemType: "MEAL", isEventItem: true } as Item;
    expect(getInventoryBucket(item)).toBe("cooking");
    expect(getHomeStorageBucket(item)).toBe("cooking");
    expect(nonCombatConsume(item, {} as UserData)).toBe(true);
    const owned = {
      item,
      storedAtHome: false,
      isInAuction: false,
      craftingFinishedAt: null,
    };
    expect(isEquippableUserItem(owned)).toBe(true);
    expect(getEquipBlockReason(owned)).toBeNull();
    expect(
      canEquipAdditional({ itemType: "MEAL", slot: "ITEM", bloodlineId: null }, []),
    ).toBe("Meals cannot be equipped");
  });
});
