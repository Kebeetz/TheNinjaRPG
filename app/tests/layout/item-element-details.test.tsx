import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import type { ItemWithEffectsProps } from "@/layout/ItemWithEffects";
import ItemWithEffects from "@/layout/ItemWithEffects";
import * as UserContext from "@/utils/UserContext";

const names = { useQuery: () => ({ data: [] }) };

const weapon = (effects: unknown[]) =>
  ({
    id: "weapon",
    name: "Weapon",
    description: "A weapon.",
    effects,
    createdAt: new Date(),
    updatedAt: new Date(),
    itemType: "WEAPON",
    target: "OPPONENT",
    method: "SINGLE",
    slot: "HAND",
    battleUsageType: "BOTH",
    canBeImbued: false,
    maxImbueNumber: 1,
  }) as unknown as ItemWithEffectsProps["item"];

const viewer = (user: Record<string, unknown> | undefined) =>
  vi
    .spyOn(UserContext, "useUserDataSelector")
    .mockImplementation(
      (select) => ({ data: user ? select(user as never) : undefined }) as never,
    );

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
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("elemental damage details", () => {
  it("names the viewer's primary damage element", () => {
    viewer({ role: "USER", preferredDamageElement: "Water", primaryElement: "Fire" });
    const view = render(
      <ItemWithEffects item={weapon([{ type: "elementaldamage" }])} hideImage />,
    );
    expect(view.getByRole("list", { name: "Effects" }).textContent).toContain(
      "Yours is Water",
    );
  });

  it("falls back to the innate element without a saved preference", () => {
    viewer({ role: "USER", preferredDamageElement: null, primaryElement: "Earth" });
    const view = render(
      <ItemWithEffects item={weapon([{ type: "elementaldamage" }])} hideImage />,
    );
    expect(view.getByRole("list", { name: "Effects" }).textContent).toContain(
      "Yours is Earth",
    );
  });

  it("omits the viewer's element when signed out", () => {
    viewer(undefined);
    const view = render(
      <ItemWithEffects item={weapon([{ type: "elementaldamage" }])} hideImage />,
    );
    const effects = view.getByRole("list", { name: "Effects" }).textContent;
    expect(effects).toContain("Elemental");
    expect(effects).not.toContain("Yours is");
  });

  it("names the element of fixed-element damage", () => {
    viewer({ role: "USER", preferredDamageElement: "Water" });
    const view = render(
      <ItemWithEffects
        item={weapon([{ type: "damage", elements: ["Fire"] }])}
        hideImage
      />,
    );
    const effects = view.getByRole("list", { name: "Effects" }).textContent;
    expect(effects).toMatch(/^Damage \d+ Fire/);
    expect(effects).not.toContain("Yours is");
  });
});
