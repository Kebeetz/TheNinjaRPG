import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ItemRarity } from "@/drizzle/constants";
import { ActionSelector } from "@/layout/CombatActions";
import { rarityFrameClass } from "@/layout/items/ItemCard";
import type { CombatAction } from "@/libs/combat/types";
import { installBrowserGlobals, restoreBrowserGlobals } from "../setup/browserGlobals";
import { mockUserContextValue } from "../setup/userContext";

beforeEach(() => {
  installBrowserGlobals();
  mockUserContextValue({ data: undefined } as never);
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

const itemAction = ({
  quantity = 1,
  rarity = "EPIC" as ItemRarity,
  destroyOnUse = true,
  ...rest
} = {}) =>
  ({
    id: "potion",
    userItemId: "stack-1",
    name: "Potion",
    image: "/potion.webp",
    type: "item",
    target: "SELF",
    range: 0,
    actionCostPerc: 40,
    quantity,
    data: { rarity, destroyOnUse },
    ...rest,
  }) as unknown as CombatAction;

const actionBar = (
  items: CombatAction[],
  props: Partial<React.ComponentProps<typeof ActionSelector>> = {},
) => (
  <ActionSelector
    items={items}
    showLabels={false}
    aspectRatioClass="aspect-square"
    combatMode
    currentRound={2}
    userActionPoints={100}
    onClick={vi.fn()}
    {...props}
  />
);

/** The bordered box around a tile's art. */
const artBox = (name = "Potion") =>
  screen.getByRole("button", { name }).querySelector("div");

it("shows how many are left and follows the stack as copies are used", () => {
  const view = render(actionBar([itemAction({ quantity: 3 })]));
  expect(screen.getByText("×3")).toBeTruthy();
  view.rerender(actionBar([itemAction({ quantity: 2 })]));
  expect(screen.getByText("×2")).toBeTruthy();
  view.rerender(actionBar([itemAction({ quantity: 1 })]));
  expect(screen.queryByText(/×/)).toBeNull();
});

it("counts two stacks of the same item apart", () => {
  render(
    actionBar([
      itemAction({ quantity: 3 }),
      itemAction({ quantity: 12, userItemId: "stack-2" } as never),
    ]),
  );
  expect(screen.getByText("×3")).toBeTruthy();
  expect(screen.getByText("×12")).toBeTruthy();
});

it("lets taps on the number reach the action below it", () => {
  const onClick = vi.fn();
  render(actionBar([itemAction({ quantity: 3 })], { onClick }));
  expect(screen.getByText("×3").closest(".pointer-events-none")).not.toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Potion" }));
  expect(onClick).toHaveBeenCalledWith("stack-1");
});

it.each(["COMMON", "RARE", "EPIC", "LEGENDARY"] as const)(
  "marks a %s item by its edge, without a texture",
  (rarity) => {
    render(actionBar([itemAction({ rarity })]));
    expect(artBox()?.className).toContain("border-2");
    expect(artBox()?.className).toContain(rarityFrameClass[rarity]);
    expect(screen.getAllByRole("img", { name: "Potion" })).toHaveLength(1);
  },
);

it.each([
  [{ quantity: 3 }, "Epic, 3 left"],
  [{ quantity: 1 }, "Epic, 1 left"],
  [{ quantity: 1, destroyOnUse: false }, "Epic"],
])("describes rarity and remaining copies on focus (%o)", async (item, text) => {
  render(actionBar([itemAction(item)]));
  act(() => screen.getByRole("button", { name: "Potion" }).focus());
  const tooltip = await screen.findByRole("tooltip");
  expect(tooltip.textContent).toBe(`PotionTarget: self · 40 AP${text}`);
});

it("keeps the number on a tile that is cooling down", () => {
  render(
    actionBar([itemAction({ quantity: 3, cooldown: 4, lastUsedRound: 1 } as never)]),
  );
  expect(screen.getByText("×3")).toBeTruthy();
  expect(screen.getByText("3")).toBeTruthy();
});

it("leaves jutsu and pickers outside battle as they are", () => {
  const { unmount } = render(
    actionBar([itemAction({ type: "jutsu", quantity: 3 } as never)]),
  );
  expect(screen.queryByText("×3")).toBeNull();
  expect(artBox()?.className).not.toContain(rarityFrameClass.EPIC);
  unmount();
  const { container } = render(
    actionBar([itemAction({ quantity: 3 })], { combatMode: false }),
  );
  expect(screen.queryByText("×3")).toBeNull();
  expect(container.innerHTML).not.toContain(rarityFrameClass.EPIC);
});
