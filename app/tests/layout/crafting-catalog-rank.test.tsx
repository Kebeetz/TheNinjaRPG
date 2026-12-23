import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type Mock,
  setSystemTime,
  vi,
} from "bun:test";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import type { ComponentProps } from "react";
import * as client from "@/app/_trpc/client";
import type { ItemRarity } from "@/drizzle/constants";
import type { UserItemWithRelations } from "@/drizzle/schema";
import { CraftingCatalog } from "@/layout/CraftingCatalog";
import * as modal from "@/layout/Modal";
import type { UserWithRelations } from "@/routers/profile";
import { DecreaseCraftingTime } from "@/validators/combat";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../setup/browserGlobals";
import { stopClocks, waitOutSecondPress } from "../setup/secondPress";
import { mockUserContextValue } from "../setup/userContext";
import { stubCraftingCatalog } from "./helpers/craftingCatalog";

type CatalogProps = ComponentProps<typeof CraftingCatalog>;
type CraftableItem = NonNullable<CatalogProps["craftableItems"]>[number];

const material = { id: "material", name: "Material", rarity: "COMMON" };

const makeItem = (rarity: ItemRarity) =>
  ({
    id: `blade-${rarity}`,
    name: `${rarity} blade`,
    image: "/blade.webp",
    itemType: "WEAPON",
    rarity,
    effects: [],
    hidden: false,
    craftingExperience: 0,
    craftingRequirements: [
      { quantity: 1, requirementItemId: material.id, requirementItem: material },
    ],
  }) as unknown as CraftableItem;

const userItems = [
  { id: "owned", itemId: material.id, quantity: 10, item: material },
] as unknown as UserItemWithRelations[];

// Crafting experience at the Apprentice rank
const apprentice = {
  craftingExperience: 1_175_305,
  village: null,
} as unknown as UserWithRelations;

const renderCatalog = (rarity: ItemRarity, userData = apprentice) => {
  const view = render(
    <CraftingCatalog
      craftableItems={[makeItem(rarity)]}
      userItems={userItems}
      userData={userData}
      isBusy={false}
      isQueueFull={false}
    />,
  );
  fireEvent.click(view.getByRole("button", { name: new RegExp(`^${rarity} blade`) }));
  return view;
};

describe("CraftingCatalog crafting rank gate", () => {
  beforeEach(() => {
    // Keep context metadata local so another suite cannot supply the catalog's clock.
    mockUserContextValue({ timeDiff: 0 } as never);
    stubCraftingCatalog();
  });

  afterEach(async () => {
    cleanup();
    vi.useRealTimers();
    await flushRadixFocus();
    restoreBrowserGlobals();
    setSystemTime();
    vi.restoreAllMocks();
  });

  it("refreshes an open preview when gear and imbuements finish without changing the profile", () => {
    vi.useFakeTimers();
    const start = Date.UTC(2026, 9, 25, 12);
    setSystemTime(start);
    const invalidate = vi.fn();
    Object.assign(vi.spyOn(client, "api" as never), {
      ...client.api,
      useUtils: () => ({ profile: { getUser: { invalidate: invalidate } } }),
    });
    const effect = DecreaseCraftingTime.parse({ power: 10 });
    const userData = {
      craftingExperience: 0,
      bloodlineId: null,
      items: [
        {
          id: "gear",
          equipped: "CHEST",
          quantity: 1,
          durability: 100,
          level: 1,
          craftingFinishedAt: new Date(start + 5000),
          item: {
            itemType: "ARMOR",
            maxDurability: 100,
            bloodlineId: null,
            canBeImbued: true,
            effects: [effect],
          },
          imbuements: [
            {
              craftingFinishedAt: new Date(start + 15_000),
              item: { effects: [effect] },
            },
          ],
        },
      ],
    } as unknown as UserWithRelations;
    const view = renderCatalog("COMMON", userData);
    const duration = () =>
      view.getByText("Total Crafting Time:").parentElement?.textContent;
    expect(duration()).toBe("Total Crafting Time:1h");
    act(() => {
      vi.advanceTimersByTime(6000);
    });
    expect(duration()).toBe("Total Crafting Time:54m");
    expect(invalidate).toHaveBeenCalledTimes(1);
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(duration()).toBe("Total Crafting Time:48m");
    expect(invalidate).toHaveBeenCalledTimes(2);
  });

  it.each([
    { rarity: "EPIC", rank: "Master" },
    { rarity: "LEGENDARY", rank: "Forgemaster" },
  ] as const)(
    "shows the required rank for $rarity items above Apprentice",
    ({ rarity, rank }) => {
      const view = renderCatalog(rarity);
      expect(view.getByText("Total Crafting Time:").parentElement?.textContent).toBe(
        `Total Crafting Time:Requires ${rank} rank`,
      );
      const craftButton = view.getByRole("button", { name: `Requires ${rank} rank` });
      expect((craftButton as HTMLButtonElement).disabled).toBe(true);
    },
  );

  it("keeps the crafting time and Craft button for rarities the rank allows", () => {
    const view = renderCatalog("RARE");
    expect(
      view.getByText("Total Crafting Time:").parentElement?.textContent,
    ).not.toContain("Requires");
    const craftButton = view.getByRole("button", { name: "Start Crafting" });
    expect((craftButton as HTMLButtonElement).disabled).toBe(false);
  });

  it.each([
    { isCraftSlotServing: true, isQueueFull: false, label: "Service in Progress" },
    { isCraftSlotServing: true, isQueueFull: true, label: "Service in Progress" },
    { isCraftSlotServing: false, isQueueFull: true, label: "Crafting Queue Full" },
  ])(
    "disables a craftable recipe for $label (queue full $isQueueFull)",
    ({ isCraftSlotServing, isQueueFull, label }) => {
      const view = renderCatalog("COMMON");
      view.rerender(
        <CraftingCatalog
          craftableItems={[makeItem("COMMON")]}
          userItems={userItems}
          userData={apprentice}
          isBusy={isQueueFull}
          isQueueFull={isQueueFull}
          isCraftSlotServing={isCraftSlotServing}
        />,
      );
      expect(
        (view.getByRole("button", { name: label }) as HTMLButtonElement).disabled,
      ).toBe(true);
    },
  );

  it("updates material costs and closes unavailable recipes when the book refreshes", () => {
    const view = renderCatalog("COMMON");
    const props = {
      userItems,
      userData: apprentice,
      isBusy: false,
      isQueueFull: false,
    };
    expect(view.getByRole("button", { name: "Start Crafting" })).toBeTruthy();
    const item = makeItem("COMMON");
    item.craftingRequirements[0]!.quantity = 11;
    view.rerender(<CraftingCatalog {...props} craftableItems={[item]} />);
    expect(view.getByText("Have 10 of 11")).toBeTruthy();
    expect(view.getByText("1 missing")).toBeTruthy();
    const button = view.getByRole("button", { name: "Missing Materials" });
    expect((button as HTMLButtonElement).disabled).toBe(true);

    view.rerender(<CraftingCatalog {...props} craftableItems={[]} />);
    expect(view.queryByText("Required Materials")).toBeNull();
    expect(
      view.getByRole("searchbox", { name: "Search recipes by name or material" }),
    ).toBeTruthy();
  });

  it.each([
    { hasInventoryError: false, label: "Loading inventory" },
    { hasInventoryError: true, label: "Inventory unavailable" },
  ])("does not call materials missing while they are unknown: $label", (state) => {
    const view = render(
      <CraftingCatalog
        craftableItems={[makeItem("COMMON")]}
        userItems={undefined}
        hasInventoryError={state.hasInventoryError}
        userData={apprentice}
        isBusy={false}
        isQueueFull={false}
      />,
    );
    fireEvent.click(view.getByRole("button", { name: /^COMMON blade/ }));
    expect(view.getByLabelText(/^Batches/)).toBeTruthy();
    expect(view.queryByText(/Max:/)).toBeNull();
    const button = view.getByRole("button", { name: state.label });
    expect((button as HTMLButtonElement).disabled).toBe(true);
  });

  it("updates an open recipe across server-time bonus expiry with unchanged profile data", () => {
    const serverNow = Date.UTC(2026, 9, 24, 12);
    const timeDiff = 3_600_000;
    let now = serverNow + timeDiff;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    mockUserContextValue({ timeDiff } as never);
    const user = {
      craftingExperience: 0,
      village: { territoryWarBoostUntil: new Date(serverNow + 5000) },
    } as unknown as UserWithRelations;
    const props = {
      craftableItems: [{ ...makeItem("COMMON"), craftingExperience: 1000 }],
      userItems,
      userData: user,
      isBusy: false,
      isQueueFull: false,
    };
    const view = render(<CraftingCatalog {...props} />);
    fireEvent.click(view.getByRole("button", { name: /^COMMON blade/ }));
    expect(view.getByText("Total Crafting Time:").parentElement?.textContent).toBe(
      "Total Crafting Time:51m",
    );
    expect(view.getByText("+1150 EXP")).toBeTruthy();
    now += 6000;
    view.rerender(<CraftingCatalog {...props} />);
    expect(view.getByText("Total Crafting Time:").parentElement?.textContent).toBe(
      "Total Crafting Time:1h",
    );
    expect(view.getByText("+1000 EXP")).toBeTruthy();
    expect(
      (view.getByRole("button", { name: "Start Crafting" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);
  });

  it("opens a recipe of any item type straight from the page", () => {
    const view = render(
      <CraftingCatalog
        craftableItems={[
          { ...makeItem("COMMON"), itemType: "COSMETIC" },
          { ...makeItem("RARE") },
        ]}
        userItems={userItems}
        userData={apprentice}
        isBusy={false}
        isQueueFull={false}
      />,
    );
    fireEvent.click(view.getByRole("button", { name: "Cosmetics, 1" }));
    expect(view.queryByRole("button", { name: /^RARE blade/ })).toBeNull();
    fireEvent.click(view.getByRole("button", { name: /^COMMON blade/ }));
    expect(view.getByRole("button", { name: "Start Crafting" })).toBeTruthy();
  });

  it("opens on the title and ignores the rest of the press that opened it", () => {
    installBrowserGlobals();
    stopClocks();
    const mutate = vi.fn();
    Object.assign(client.api.occupation, {
      craftItem: { useMutation: () => ({ mutate, isPending: false }) },
    });
    (modal.default as Mock<typeof modal.default>).mockRestore();
    const view = renderCatalog("COMMON");
    const focused = document.activeElement!;
    expect(focused).toBe(
      view.getByRole("heading", { name: "Recipe Details: COMMON blade" }),
    );
    expect(focused.textContent).toBe("Recipe Details");
    const start = view.getByRole("button", { name: "Start Crafting" });
    fireEvent.click(start);
    fireEvent.keyDown(focused, { key: "Enter" });
    waitOutSecondPress();
    fireEvent.keyDown(focused, { key: "Enter", repeat: true });
    expect(mutate).not.toHaveBeenCalled();
    view.getByLabelText(/^Batches/).focus();
    fireEvent.keyDown(document.activeElement!, { key: "Enter" });
    expect(mutate).toHaveBeenCalledTimes(1);
  });

  it("moves the focus to the message once the craft has started", () => {
    let succeed = (_result: object, _input: object, _context: object) => {};
    Object.assign(client.api.occupation, {
      craftItem: {
        useMutation: ({ onSuccess }: { onSuccess: typeof succeed }) => {
          succeed = onSuccess;
          return { mutate: vi.fn(), isPending: false };
        },
      },
    });
    mockUserContextValue({ timeDiff: 0, updateUser: vi.fn(async () => {}) } as never);
    const view = renderCatalog("COMMON");
    const target = () =>
      (modal.default as Mock<typeof modal.default>).mock.lastCall![0].returnFocusRef
        ?.current;
    expect(target()?.textContent).toContain("COMMON blade");
    act(() =>
      succeed(
        { success: true, message: "Crafting has begun" },
        {},
        { user: 1, craft: 1 },
      ),
    );
    expect(view.queryByText("Required Materials")).toBeNull();
    expect(target()?.textContent).toBe("Crafting has begun");
  });
});
