import { describe, expect, it } from "bun:test";
import { MAP_WAKE_ISLAND_SECTOR } from "@/drizzle/constants";
import {
  getCrystalBlockReason,
  getImbueItemBlockReason,
  getImbueUserBlockReason,
  getStatusBlockReason,
} from "@/libs/imbue";

const NOW = new Date("2026-01-01T12:00:00Z");
const LATER = new Date("2026-01-01T13:00:00Z");

describe("getImbueItemBlockReason", () => {
  const item = (maxImbueNumber: number, place: object = {}) =>
    ({
      equipped: "NONE",
      storedAtHome: false,
      isInAuction: false,
      item: { maxImbueNumber },
      ...place,
    }) as Parameters<typeof getImbueItemBlockReason>[0];

  it("allows an unworn item with room at the player's rank", () => {
    expect(getImbueItemBlockReason(item(2), "MASTER", 1)).toBeNull();
  });

  it("tells a full item from one the crafting rank limits", () => {
    expect(getImbueItemBlockReason(item(1), "FORGEMASTER", 1)).toBe(
      "Full: it holds 1 crystal",
    );
    expect(getImbueItemBlockReason(item(3), "APPRENTICE", 1)).toBe(
      "Reach Master rank to add another crystal",
    );
    expect(getImbueItemBlockReason(item(9), "FORGEMASTER", 3)).toBe(
      "Your crafting rank allows no more crystals",
    );
  });

  it("counts an unset limit as one crystal, as the server does", () => {
    expect(getImbueItemBlockReason(item(0), "FORGEMASTER", 0)).toBeNull();
    expect(getImbueItemBlockReason(item(0), "FORGEMASTER", 1)).toContain("1 crystal");
  });

  it("names a full item before the place that holds it", () => {
    expect(getImbueItemBlockReason(item(1, { equipped: "HAND_1" }), "MASTER", 1)).toBe(
      "Full: it holds 1 crystal",
    );
  });
});

describe("getCrystalBlockReason", () => {
  const weapon = { itemType: "WEAPON", battleUsageType: "BOTH" } as const;
  const reason = (
    item: object = {},
    row: object = {},
    options: { target?: object; imbued?: string[]; user?: object } = {},
  ) =>
    getCrystalBlockReason(
      {
        itemId: "crystal",
        isInAuction: false,
        craftingFinishedAt: null,
        ...row,
        item: {
          itemType: "CRYSTAL",
          rarity: "COMMON",
          battleUsageType: "BOTH",
          ...item,
        },
      } as Parameters<typeof getCrystalBlockReason>[0],
      { ...weapon, ...options.target },
      options.imbued ?? [],
      "APPRENTICE",
      options.user ?? {},
      NOW,
    );

  it("allows a crystal for any item, or for this type", () => {
    expect(reason()).toBeNull();
    expect(reason({ crystalTargetTypes: "WEAPON" })).toBeNull();
  });

  it("refuses what does not fit the item", () => {
    expect(reason({ crystalTargetTypes: "ARMOR" })).toBe(
      "Only fits items of the type Armor",
    );
    expect(reason({ battleUsageType: "PVE" })).toBe("Only fits PvE-only items");
    expect(
      reason({ battleUsageType: "PVE" }, {}, { target: { battleUsageType: "PVE" } }),
    ).toBeNull();
    expect(reason({}, {}, { imbued: ["crystal"] })).toBe("Already in this item");
  });

  it("names the rank a rarer crystal needs", () => {
    expect(reason({ rarity: "RARE" })).toBeNull();
    expect(reason({ rarity: "EPIC" })).toBe("Reach Master rank to use epic crystals");
  });

  it("asks for the crystal's skill until it is active", () => {
    const item = { requiredSkillId: "skill" };
    expect(reason(item)).toBe("Activate its required skill first");
    expect(
      reason(
        item,
        {},
        { user: { userSkills: [{ skillId: "skill", activated: true }] } },
      ),
    ).toBeNull();
  });

  it("refuses crystals that are listed or not ready", () => {
    expect(reason({}, { isInAuction: true })).toBe("Reserved for an auction or trade");
    expect(reason({}, { craftingFinishedAt: LATER })).toBe("Still being crafted");
    expect(reason({}, { craftingFinishedAt: NOW })).toBeNull();
  });
});

it("stops all imbuing on Wake Island and during service work", () => {
  const user = (fields: object) =>
    getImbueUserBlockReason(
      { sector: 1, serviceCraftUntil: null, ...fields } as never,
      NOW,
    );
  expect(user({})).toBeNull();
  expect(user({ sector: MAP_WAKE_ISLAND_SECTOR })).toContain("Wake Island");
  expect(user({ serviceCraftUntil: LATER })).toContain("service request");
  expect(user({ serviceCraftUntil: NOW })).toBeNull();
});

describe("getStatusBlockReason", () => {
  const reason = (fields: object) =>
    getStatusBlockReason(
      {
        status: "AWAKE",
        autoWakeUp: true,
        battleId: null,
        curHealth: 1,
        maxHealth: 100,
        regenAt: NOW,
        ...fields,
      } as never,
      NOW,
    );

  it("lets a player act who is awake or whom the server wakes up", () => {
    expect(reason({})).toBeNull();
    expect(reason({ status: "ASLEEP" })).toBeNull();
    expect(reason({ status: "ASLEEP", autoWakeUp: false })).toContain("asleep");
    expect(reason({ status: "ASLEEP", battleId: "battle" })).toContain("asleep");
  });

  it("names a hospital stay until it is free or finished", () => {
    const stay = { status: "HOSPITALIZED" };
    expect(reason(stay)).toContain("in the hospital");
    expect(reason({ ...stay, curHealth: 100 })).toBeNull();
    expect(reason({ ...stay, regenAt: new Date(0) })).toBeNull();
    expect(reason({ ...stay, regenAt: new Date(0), battleId: "battle" })).toContain(
      "in the hospital",
    );
  });

  it.each([
    ["TRAVEL", "traveling"],
    ["BATTLE", "in battle"],
    ["QUEUED", "queued"],
  ])("names %s", (status, words) => {
    expect(reason({ status })).toContain(words);
  });
});
