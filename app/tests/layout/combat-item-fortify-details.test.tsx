import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import type { Item } from "@/drizzle/schema";
import ItemWithEffects from "@/layout/ItemWithEffects";
import { availableUserActions, userItemToAction } from "@/libs/combat/actions";
import type { CombatAction } from "@/libs/combat/types";
import { ElementalDamageTag, FinalStandTag, HealTag } from "@/validators/combat";
import {
  makeBattleUserItem,
  makeBattleWithWeapon,
  makeCompleteBattle,
  makeUser,
} from "../setup/combat";
import { mockUserContextValue } from "../setup/userContext";

/** How the weapon is used, which the shared fixture leaves out. */
const usage = { battleUsageType: "BOTH", slot: "HAND", method: "SINGLE" };

const names = { useQuery: () => ({ data: [] }) };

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
  mockUserContextValue({ data: { role: "USER" } });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it.each([0, 1, 5])(
  "shows a weapon's effective power in its combat preview at Fortify +%s",
  (level) => {
    // Chances are shown up to 100%, so the base leaves room for the upgrades.
    const effect = FinalStandTag.parse({
      power: 50,
      fortifyId: "finalstand",
      fortifyEnabled: true,
    });
    const battle = makeBattleWithWeapon({ item: { ...usage, effects: [effect] } });
    const owned = makeBattleUserItem({
      fortification: level
        ? { finalstand: { type: "finalstand", level, failures: 0 } }
        : undefined,
    });
    const action: CombatAction = userItemToAction(owned, makeUser(), battle);
    const view = render(<ItemWithEffects item={action as unknown as Item} hideImage />);

    expect(view.getByRole("list", { name: "Effects" }).textContent).toContain(
      `Final stand ${50 + level}%`,
    );
    if (level) {
      expect(view.getByText("Fortified final stand").nextSibling?.textContent).toBe(
        `+${level}`,
      );
    } else {
      expect(view.queryByText(/^Fortified/)).toBeNull();
    }
    expect(action.effects[0]?.power).toBe(50 + level);
    expect(effect.power).toBe(50);
  },
);

it.each([false, true])(
  "matches authored Fortify identities in resolved combat previews (replaced=%s)",
  (replaced) => {
    const effect = (replaced ? HealTag : ElementalDamageTag).parse({
      power: 100,
      fortifyId: "elemental",
      fortifyEnabled: true,
    });
    const owned = makeBattleUserItem({
      fortification: { elemental: { type: "elementaldamage", level: 1, failures: 0 } },
    });
    const user = makeUser({ items: [owned], rank: "JONIN" });
    const catalog = makeBattleWithWeapon({ item: { ...usage, effects: [effect] } });
    const battle = makeCompleteBattle({
      usersState: [user],
      extraState: { items: catalog.extraState.items },
    });
    const action = availableUserActions(battle, user.userId).find(
      (entry) => entry.type === "item",
    )!;
    expect(action.effects[0]?.type).toBe(replaced ? "heal" : "damage");
    expect(action.effects[0]?.power).toBe(replaced ? 100 : 101);
    const view = render(<ItemWithEffects item={action as unknown as Item} hideImage />);
    expect(view.getByText("Fortified elemental damage").nextSibling?.textContent).toBe(
      replaced ? "+1, not in use" : "+1",
    );
  },
);
