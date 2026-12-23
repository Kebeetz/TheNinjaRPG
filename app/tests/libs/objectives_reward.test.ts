import { describe, expect, it } from "bun:test";
import { getQuestRewardSummary, getRewardArray, splitReward } from "@/libs/objectives";
import { hasReward, ObjectiveReward } from "@/validators/rewards";

describe("getRewardArray sage mastery experience", () => {
  it("includes sage mode experience in the reward summary", () => {
    const reward = {
      reward_sage_mastery_experience: 100,
    } as unknown as Parameters<typeof getRewardArray>[0];
    expect(getRewardArray(reward)).toContain("100 sage mode experience");
  });
});

describe("hasReward reward_sage_modes", () => {
  it("hasReward is true when reward_sage_modes is set", () => {
    expect(hasReward(ObjectiveReward.parse({ reward_sage_modes: ["sm_1"] }))).toBe(
      true,
    );
    expect(hasReward(ObjectiveReward.parse({ reward_sage_modes: [] }))).toBe(false);
  });
});

describe("getQuestRewardSummary", () => {
  type Content = Parameters<typeof getQuestRewardSummary>[0];

  it("shows the completion reward when it grants anything", () => {
    const content = {
      reward: { reward_money: 100 },
      objectives: [{ reward_exp: 5 }],
    } as unknown as Content;
    expect(getQuestRewardSummary(content)).toEqual({
      label: "Reward",
      rewards: ["100 ryo"],
    });
  });

  it("summarises objective rewards when the completion reward is empty", () => {
    const content = {
      reward: {},
      objectives: [{ reward_money: 50 }, { reward_exp: 5 }],
    } as unknown as Content;
    expect(getQuestRewardSummary(content)).toEqual({
      label: "Objective rewards",
      rewards: ["50 ryo", "5 exp"],
    });
  });

  it("returns undefined when nothing is granted", () => {
    const content = { reward: {}, objectives: [{}] } as unknown as Content;
    expect(getQuestRewardSummary(content)).toBeUndefined();
  });
});

describe("splitReward", () => {
  it("keeps items apart from the other payouts and leaves level and stats in the text", () => {
    const { amounts, items } = splitReward({
      reward_level: 101,
      reward_stats: 5,
      reward_money: 10,
      reward_jutsus: ["jutsu"],
      reward_items: [{ ids: ["a", "b"], number: 100, quantity: 2 }],
    });
    expect(amounts).toEqual([
      "level 101",
      "+5 to each combat stat (up to rank caps)",
      "1 jutsus",
      "10 ryo",
    ]);
    expect(items.map(({ itemId, quantity }) => [itemId, quantity])).toEqual([
      ["a", 2],
      ["b", 2],
    ]);
  });

  it("adds up guaranteed copies but keeps separate chance drops apart", () => {
    const { items } = splitReward({
      reward_items: [
        { ids: ["a"], number: 100, quantity: 1 },
        { ids: ["a"], number: 50, quantity: 1 },
        { ids: ["a"], number: 50, quantity: 3 },
        { ids: ["a"], number: 100, quantity: 4 },
        { ids: ["b"], number: 0, quantity: 1 },
      ],
    });
    expect(items.map((item) => [item.itemId, item.quantity, item.isChance])).toEqual([
      ["a", 5, false],
      ["a", 1, true],
      ["a", 3, true],
    ]);
    expect(new Set(items.map((item) => item.key)).size).toBe(3);
  });

  it("reads rewards that no longer parse as empty", () => {
    expect(splitReward({ reward_money: "much" } as never)).toEqual({
      amounts: [],
      items: [],
    });
    expect(splitReward(null)).toEqual({ amounts: [], items: [] });
  });
});
