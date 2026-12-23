import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import * as client from "@/app/_trpc/client";
import { BattleUserTraits } from "@/layout/BattleUserTraits";
import * as contentImage from "@/layout/ContentImage";
import type { ItemWithEffectsProps } from "@/layout/ItemWithEffects";
import ItemWithEffects from "@/layout/ItemWithEffects";
import { userItemToAction } from "@/libs/combat/actions";
import { userItemDisplay } from "@/libs/item";
import * as UserContext from "@/utils/UserContext";
import { DamageTag, HealTag } from "@/validators/combat";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../setup/browserGlobals";
import { makeBattleUserItem, makeBattleWithWeapon, makeUser } from "../setup/combat";

type ShownItem = ItemWithEffectsProps["item"];

let role: string;

const damage = (fields: Record<string, unknown> = {}) =>
  DamageTag.parse({
    power: 20,
    powerPerLevel: 0.5,
    calculation: "static",
    fortifyId: "a",
    ...fields,
  });

const dagger = (fields: Record<string, unknown> = {}) => ({
  id: "dagger",
  name: "Moon Dagger",
  image: "/dagger.webp",
  description: "Forged at night.",
  createdAt: new Date("2026-01-01"),
  updatedAt: new Date("2026-01-01"),
  rarity: "EPIC",
  itemType: "WEAPON",
  weaponType: "DAGGER",
  slot: "HAND",
  target: "OPPONENT",
  method: "SINGLE",
  battleUsageType: "BOTH",
  range: 2,
  cooldown: 3,
  chakraCost: 0,
  staminaCost: 0,
  healthCost: 0,
  chakraCostReducePerLvl: 0,
  staminaCostReducePerLvl: 0,
  healthCostReducePerLvl: 0,
  actionCostPerc: 40,
  xpToLevel: 0,
  requiredLevel: 10,
  cost: 900,
  repsCost: 0,
  stackSize: 1,
  canBeImbued: true,
  maxImbueNumber: 2,
  maxDurability: 80,
  hidden: false,
  destroyOnUse: false,
  effects: [damage()],
  ...fields,
});

const carried = (fields: Record<string, unknown> = {}) =>
  userItemDisplay({
    item: dagger(),
    level: 10,
    experience: 0,
    durability: 20,
    fortification: { a: { type: "damage", level: 2, failures: 0 } },
    imbuements: [
      {
        craftingFinishedAt: null,
        item: { name: "Healing Crystal", effects: [HealTag.parse({ power: 5 })] },
      },
    ],
    ...fields,
  } as never) as unknown as ShownItem;

const show = (
  item: unknown,
  props: Omit<ComponentProps<typeof ItemWithEffects>, "item"> = {},
) => render(<ItemWithEffects item={item as ShownItem} {...props} />);

const effects = () => screen.getByRole("list", { name: "Effects" }).textContent;

beforeEach(() => {
  installBrowserGlobals({ resizeObserver: true });
  role = "USER";
  const names = { useQuery: () => ({ data: [] }) };
  Object.assign(vi.spyOn(client, "api" as never), {
    bloodline: { getAllNames: names },
    sageMode: { getAllNames: names },
    skillTree: { getAllNames: names },
    item: {
      getAllNames: { useQuery: () => ({ data: [{ id: "rice", name: "Rice" }] }) },
      getEvolutions: { useQuery: () => ({ data: [{ name: "Sun Dagger" }] }) },
      getUserItemsWithVariants: names,
    },
    jutsu: { getEvolutions: names },
  });
  vi.spyOn(UserContext, "useUserDataSelector").mockImplementation(
    (select) => ({ data: select({ role } as never) }) as never,
  );
  vi.spyOn(contentImage, "default").mockImplementation(({ alt }) => <span>{alt}</span>);
});

afterEach(async () => {
  cleanup();
  await flushRadixFocus();
  restoreBrowserGlobals();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

it("describes a catalogue item in plain words, with its price and later forms", () => {
  const { container } = show(dagger(), { showEvolutions: true, shopRyoPrice: 450 });
  expect(screen.getByText("Epic dagger")).toBeTruthy();
  expect(screen.getByText("Stats at level 1")).toBeTruthy();
  expect(effects()).toContain("Damage 20.5");
  expect(container.textContent).toContain("Shop Price: 900 450 ryo");
  expect(container.textContent).toContain("Evolves into: Sun Dagger");
  expect(screen.getAllByText("Forged at night.")).toHaveLength(1);
  for (const raw of [/Created/, /Effect 1/, /Calculation/, /Destroy on use/, /^Hidden/])
    expect(screen.queryByText(raw)).toBeNull();
});

it("says which level the numbers are for where the place names the item itself", () => {
  show(dagger(), { hideTitle: true });
  expect(screen.getByText("Stats at level 1")).toBeTruthy();
  expect(screen.queryByText("Epic dagger")).toBeNull();
});

it("gives a sold item's price once, with the player's discount", () => {
  const { container } = show(dagger({ inShop: true }), { shopRyoPrice: 450 });
  expect(container.textContent).toContain("450");
  expect(container.textContent?.match(/shop price/gi)).toHaveLength(1);
});

it("says when an item leaves the shop only while the shop offers it", () => {
  const offer = (inShop: boolean, expireFromStoreAt: string) => {
    const { container, unmount } = show(dagger({ inShop, expireFromStoreAt }));
    const text = container.textContent;
    unmount();
    return text;
  };
  expect(offer(true, "2999-01-01")).toContain("Leaves the shop: 2999-01-01");
  expect(offer(true, "2020-01-01")).not.toContain("Leaves the shop");
  expect(offer(false, "2999-01-01")).not.toContain("Leaves the shop");
});

it("counts a carried item's upgrades once and shows its own state", () => {
  show(carried());
  // 20, plus 2 upgrades, plus half a point for each of its 10 levels.
  expect(effects()).toContain("Damage 27");
  expect(screen.getByText("Lv 10")).toBeTruthy();
  expect(screen.getByText("20 / 80")).toBeTruthy();
  expect(screen.getByText("Fortified damage").nextSibling?.textContent).toBe("+2");
  expect(screen.getByText("Imbued with Healing Crystal")).toBeTruthy();
});

it("leaves out the description or all details where a place asks for it", () => {
  const view = show(carried(), { hideDetails: true });
  expect(screen.queryByText("Forged at night.")).toBeNull();
  expect(effects()).toContain("Damage 27");
  view.unmount();
  show(carried(), { hideDetails: true, hideData: true, hideEffects: true });
  expect(screen.getByRole("heading", { name: "Moon Dagger" })).toBeTruthy();
  expect(screen.queryByRole("list")).toBeNull();
  expect(screen.queryByText("Lv 10")).toBeNull();
});

it("shows an object without effects as a plain thing, without a level or battle use", () => {
  show(dagger({ itemType: "OTHER", slot: "NONE", effects: [] }));
  expect(screen.queryByText("Stats at level 1")).toBeNull();
  expect(screen.queryByText("Target")).toBeNull();
  expect(screen.queryByText("Battle type")).toBeNull();
});

it("keeps farm facts beside the details", () => {
  show(
    dagger({
      itemType: "MATERIAL",
      effects: [],
      isFarmSeed: true,
      farmGrowTimeSeconds: 3600,
      farmMinLevel: 4,
      farmYieldItemId: "rice",
      farmSellValue: 0,
      farmExtractSeedCount: 0,
    }),
  );
  expect(screen.getByText("Plant it on your farm to grow Rice.")).toBeTruthy();
  expect(screen.getByText("Farming level").parentElement?.textContent).toBe(
    "Farming level4",
  );
  expect(screen.getByRole("region", { name: "Details" })).toBeTruthy();
});

it("shows stored data only where the page asks for it, whatever the viewer's role", () => {
  role = "CONTENT-ADMIN";
  const view = show(dagger());
  expect(screen.queryByText("Effect Power:")).toBeNull();
  expect(screen.getByText("Hidden").parentElement?.textContent).toBe("Hidden: no");
  view.unmount();
  show(dagger(), { showRawData: true });
  expect(screen.getByText("Effect Power:").parentElement?.textContent).toBe(
    "Effect Power: 20",
  );
  expect(screen.getByText("Calculation:")).toBeTruthy();
  expect(screen.queryByRole("list", { name: "Effects" })).toBeNull();
});

it("keeps an item's battle popover to what matters in the fight", () => {
  const battle = makeBattleWithWeapon({
    item: { ...dagger({ id: "weapon-1" }), description: undefined } as never,
  });
  const owned = makeBattleUserItem({
    level: 10,
    durability: 20,
    fortification: { a: { type: "damage", level: 2, failures: 0 } },
    imbuementEffects: [HealTag.parse({ power: 5 })] as never,
  });
  show(userItemToAction(owned, makeUser(), battle), { hideImage: true });
  expect(effects()).toContain("Damage 27");
  expect(effects()).not.toContain("Heal");
  expect(screen.getByRole("list", { name: "Effects of crystals" })).toBeTruthy();
  expect(screen.getByText("20 / 80")).toBeTruthy();
  const details = within(screen.getByRole("region", { name: "Details" }));
  expect(details.getByText("Range")).toBeTruthy();
  expect(details.getByText("Action cost")).toBeTruthy();
  for (const label of ["Tradeable", "Req. level", "Slot"])
    expect(details.queryByText(label)).toBeNull();
  expect(screen.queryByText(/Shop Price/)).toBeNull();
});

it("opens a fighter's keystone at its own level, and an opponent's as new", async () => {
  const keystone = dagger({ id: "stone", name: "Moon Stone", itemType: "KEYSTONE" });
  const battle = { extraState: { bloodlines: {}, keystoneItems: { stone: keystone } } };
  const traits = (items: unknown) => (
    <BattleUserTraits
      battle={battle as never}
      battleUser={
        makeUser({
          bloodlineId: null,
          keystoneItemId: "stone",
          keystoneName: "Moon Stone",
          items: items as never,
        }) as never
      }
    />
  );
  const row = makeBattleUserItem({
    itemId: "stone",
    equipped: "KEYSTONE",
    level: 10,
    fortification: { a: { type: "damage", level: 2, failures: 0 } },
  });
  const own = render(traits([row]));
  fireEvent.click(own.getByRole("button", { name: "Moon Stone" }));
  expect(await screen.findByText("Lv 10")).toBeTruthy();
  expect(effects()).toContain("Damage 27");
  expect(screen.queryByText("Tradeable")).toBeNull();
  // One art, beside the name, at every screen size: beside the details it leaves them no room.
  const popover = within(screen.getByRole("dialog"));
  expect(popover.getAllByText("Moon Stone", { selector: "span" })).toHaveLength(1);
  own.unmount();
  const other = render(traits(undefined));
  fireEvent.click(other.getByRole("button", { name: "Moon Stone" }));
  expect(await screen.findByText("Stats at level 1")).toBeTruthy();
  expect(effects()).toContain("Damage 20.5");
});
