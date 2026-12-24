import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import {
  RANKED_LOADOUT_MAX_POISON_ITEMS,
  RANKED_LOADOUT_MAX_WEAPONS,
} from "@/drizzle/constants";
import * as ContentBox from "@/layout/ContentBox";
import * as ContentImage from "@/layout/ContentImage";
import * as JutsuFiltering from "@/layout/JutsuFiltering";
import { RankedLoadoutSelector } from "@/layout/PvpRank";
import { KESSEN_PACK_IDS } from "@/libs/kessen/packs";
import * as toast from "@/libs/toast";
import * as UserContext from "@/utils/UserContext";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../setup/browserGlobals";

const damage = (power: number, powerPerLevel = 0) => ({
  type: "damage",
  power,
  powerPerLevel,
  calculation: "static",
  generalTypes: [],
  elements: [],
});
const weapon = (id: string, extra: object = {}) => ({
  id,
  name: id,
  image: "https://example.com/art.webp",
  description: "",
  rarity: "RARE",
  itemType: "WEAPON",
  weaponType: "DAGGER",
  slot: "HAND",
  target: "OPPONENT",
  repsCost: 0,
  seichiSilverCost: 0,
  maxDurability: 100,
  effects: [damage(20)],
  ...extra,
});
const copy = (itemId: string, level: number, extra: object = {}) => ({
  itemId,
  level,
  experience: 0,
  fortification: null,
  equipped: "NONE",
  quantity: 1,
  isInAuction: false,
  craftingFinishedAt: null,
  ...extra,
});

let weapons: object[] = [];
let consumables: object[] = [];
let carried: object[] = [];
let loadout = { weaponIds: [] as string[], favoriteWeaponIds: [] as string[] };
const save = vi.fn();

beforeEach(() => {
  installBrowserGlobals();
  save.mockReset();
  save.mockResolvedValue({ success: true, message: "Saved" });
  weapons = [weapon("Fang Dagger", { effects: [damage(20, 2)] }), weapon("Moon Blade")];
  consumables = [];
  carried = [];
  loadout = { weaponIds: ["Moon Blade"], favoriteWeaponIds: ["Fang Dagger"] };
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({ pvpRank: { getRankedLoadout: { invalidate: vi.fn() } } }),
    misc: { getJutsuEquipLimits: { useQuery: () => ({ data: [] }) } },
    jutsu: { getAll: { useInfiniteQuery: () => ({}) } },
    bloodline: { getAllNames: { useQuery: () => ({}) } },
    skillTree: { getAllNames: { useQuery: () => ({}) } },
    item: {
      getAll: {
        useQuery: ({ itemType }: { itemType: string }) => ({
          data: { data: itemType === "WEAPON" ? weapons : consumables },
        }),
      },
      getUserItems: { useQuery: () => ({ data: carried }) },
      getUserItemsWithVariants: { useQuery: () => ({}) },
    },
    pvpRank: {
      getRankedLoadout: {
        useQuery: () => ({
          data: {
            id: "loadout",
            loadout: {
              jutsuIds: [],
              consumableIds: [],
              favoriteJutsuIds: [],
              favoriteConsumableIds: [],
              ...loadout,
            },
          },
        }),
      },
      updateRankedLoadout: { useMutation: () => ({ mutateAsync: save }) },
    },
  });
  vi.spyOn(UserContext, "useRequireInVillage").mockReturnValue({
    userData: { userId: "player" },
    access: true,
  } as never);
  vi.spyOn(UserContext, "useUserDataSelector").mockReturnValue({} as never);
  vi.spyOn(ContentBox, "default").mockImplementation(({ children }) => (
    <div>{children}</div>
  ));
  vi.spyOn(ContentImage, "default").mockReturnValue(null as never);
  vi.spyOn(JutsuFiltering, "default").mockReturnValue(null as never);
  vi.spyOn(toast, "showMutationToast").mockImplementation(() => undefined);
});

afterEach(async () => {
  cleanup();
  await flushRadixFocus();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

it("names every item with its first effect, the equipped ones first and counted", () => {
  render(<RankedLoadoutSelector />);
  const equipped = screen.getByRole("region", { name: "Equipped" });
  expect(equipped.textContent).toContain(`1 of ${RANKED_LOADOUT_MAX_WEAPONS}`);
  expect(within(equipped).getAllByRole("button")).toHaveLength(1);
  within(equipped).getByRole("button", { name: /Moon Blade.*Rare,\s*Damage 20/ });
  const others = screen.getByRole("region", { name: "Weapons" });
  within(others).getByRole("button", {
    name: /Fang Dagger.*Rare,\s*favorite,\s*Damage/,
  });
  expect(within(others).queryByRole("button", { name: /Moon Blade/ })).toBeNull();
});

it("shows the level and power of the copy that ranked battles take", () => {
  const past = new Date(Date.now() - 1000);
  const future = new Date(Date.now() + 60_000);
  carried = [
    copy("Fang Dagger", 40, { isInAuction: true }),
    copy("Fang Dagger", 30, { craftingFinishedAt: future }),
    copy("Fang Dagger", 5),
    copy("Fang Dagger", 9, { craftingFinishedAt: past }),
  ];
  const view = render(<RankedLoadoutSelector />);
  const tile = () => screen.getByRole("button", { name: /Fang Dagger/ });
  expect(tile().textContent).toContain("Lv 9");
  expect(tile().textContent).toContain("Damage 38");
  // A worn copy goes before a higher one.
  carried = [...carried, copy("Fang Dagger", 3, { equipped: "HAND_1" })];
  view.rerender(<RankedLoadoutSelector key="again" />);
  expect(tile().textContent).toContain("Lv 3");
  fireEvent.click(tile());
  expect(screen.getByRole("dialog").textContent).toContain("Lv 3");
  expect(screen.getByRole("list", { name: "Effects" }).textContent).toContain(
    "Damage 26",
  );
});

it("equips from the details and keeps the focus on the tile once it moves", async () => {
  const view = render(<RankedLoadoutSelector />);
  const tile = screen.getByRole("button", { name: /Fang Dagger/ });
  fireEvent.click(tile);
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Equip" }));
  });
  expect(save).toHaveBeenCalledWith(
    expect.objectContaining({ weaponIds: ["Moon Blade", "Fang Dagger"] }),
  );
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await waitFor(() => expect(document.activeElement).toBe(tile));
  loadout = { ...loadout, weaponIds: ["Moon Blade", "Fang Dagger"] };
  view.rerender(<RankedLoadoutSelector />);
  const equipped = screen.getByRole("region", { name: "Equipped" });
  const moved = within(equipped).getByRole("button", { name: /Fang Dagger/ });
  await waitFor(() => expect(document.activeElement).toBe(moved));
});

it("tells a limit up front and gives the reason when it is reached", () => {
  const poison = { type: "poison", power: 5, calculation: "percentage" };
  weapons = [
    weapon("Moon Blade", { effects: [poison] }),
    weapon("Viper Fang", { effects: [poison] }),
  ];
  render(<RankedLoadoutSelector />);
  fireEvent.click(screen.getByRole("button", { name: /Viper Fang/ }));
  screen.getByText(
    `This item poisons. A ranked loadout can hold ${RANKED_LOADOUT_MAX_POISON_ITEMS} like it.`,
  );
  fireEvent.click(screen.getByRole("button", { name: "Equip" }));
  expect(screen.getByRole("alert").textContent).toContain("poison item");
  expect(save).not.toHaveBeenCalled();
});

const openConsumables = () =>
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Consumables" }), {
    button: 0,
    ctrlKey: false,
  });

it("tells a card pack's guarantees and where its odds are", () => {
  consumables = [
    weapon(KESSEN_PACK_IDS.paper, {
      name: "Paper Bundle",
      itemType: "CONSUMABLE",
      effects: [{ type: "noncombatconsumereward" }],
    }),
  ];
  render(<RankedLoadoutSelector />);
  openConsumables();
  const tile = screen.getByRole("button", { name: /Paper Bundle.*Rare,\s*Card pack/ });
  fireEvent.click(tile);
  const dialog = screen.getByRole("dialog");
  expect(dialog.textContent).toContain("Pity");
  expect(dialog.textContent).toContain("Duplicates");
  within(dialog).getByRole("link", { name: "Odds and pity on the Kessen Packs tab" });
});

it("says when a tab has nothing equipped and nothing to offer", () => {
  render(<RankedLoadoutSelector />);
  openConsumables();
  const equipped = screen.getByRole("region", { name: "Equipped" });
  expect(equipped.textContent).toContain("0 of 4");
  expect(equipped.textContent).toContain("Nothing equipped");
  expect(screen.getByRole("region", { name: "Consumables" }).textContent).toContain(
    "Nothing available",
  );
});
