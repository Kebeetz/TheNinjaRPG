import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import type { ItemWithEffectsProps } from "@/layout/ItemWithEffects";
import ItemWithEffects from "@/layout/ItemWithEffects";
import * as UserContext from "@/utils/UserContext";

const names = { useQuery: () => ({ data: [] }) };

const item = (overrides: Record<string, unknown>) =>
  ({
    id: "item",
    name: "Item",
    description: "An item.",
    effects: [],
    createdAt: new Date(),
    updatedAt: new Date(),
    itemType: "ARMOR",
    target: "SELF",
    method: "SINGLE",
    slot: "CHEST",
    battleUsageType: "BOTH",
    canBeImbued: false,
    maxImbueNumber: 1,
    ...overrides,
  }) as unknown as ItemWithEffectsProps["item"];

beforeEach(() => {
  Object.assign(vi.spyOn(client, "api" as never), {
    bloodline: { getAllNames: names },
    sageMode: { getAllNames: names },
    skillTree: { getAllNames: names },
    item: {
      getAllNames: names,
      getEvolutions: names,
      getUserItemsWithVariants: names,
    },
    jutsu: { getEvolutions: names },
  });
  vi.spyOn(UserContext, "useUserDataSelector").mockImplementation(
    (select) => ({ data: select({ role: "USER" } as never) }) as never,
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("imbue details", () => {
  it.each(["ARMOR", "WEAPON", "CONSUMABLE", "ACCESSORY", "OTHER"])(
    "hides the crystal cap on %s that cannot be imbued",
    (itemType) => {
      const view = render(<ItemWithEffects item={item({ itemType })} hideImage />);
      expect(view.queryByText("Max imbues")).toBeNull();
    },
  );

  it.each(["ARMOR", "WEAPON", "CONSUMABLE"])(
    "shows the crystal cap on imbuable %s",
    (itemType) => {
      const view = render(
        <ItemWithEffects
          item={item({ itemType, canBeImbued: true, maxImbueNumber: 2 })}
          hideImage
        />,
      );
      expect(view.getByText("Max imbues").parentElement?.textContent).toBe(
        "Max imbues2",
      );
    },
  );

  it("keeps a crystal's target types without a crystal cap", () => {
    const view = render(
      <ItemWithEffects
        item={item({ itemType: "CRYSTAL", crystalTargetTypes: "ARMOR" })}
        hideImage
      />,
    );
    expect(view.getByText("Can imbue").parentElement?.textContent).toContain("Armor");
    expect(view.queryByText("Max imbues")).toBeNull();
  });
});
