import { describe, expect, it } from "bun:test";
import { asUserItem } from "@/libs/itemStats";
import type { ZodAllTags } from "@/validators/combat";

const tag = (fields: Record<string, unknown>) => fields as unknown as ZodAllTags;

describe("items the player does not own", () => {
  const sword = {
    maxDurability: 80,
    effects: [tag({ type: "damage", power: 20, fortifyId: "edge" })],
  };

  it("count as new, or with the state of the copy on offer", () => {
    expect(asUserItem(sword)).toMatchObject({ level: 1, durability: 80 });
    expect(asUserItem(sword, { level: 7, durability: 12 })).toMatchObject({
      level: 7,
      durability: 12,
    });
  });
});
