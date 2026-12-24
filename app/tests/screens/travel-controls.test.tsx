import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { useForm } from "react-hook-form";
import * as client from "@/app/_trpc/client";
import { HIDEOUT_COST } from "@/drizzle/constants";
import * as navigation from "@/hooks/navigation";
import type { TravelSession } from "@/hooks/useTravelSession";
import * as hunting from "@/layout/HuntingArrival";
import * as itemLoadout from "@/layout/ItemLoadoutSelector";
import * as jutsuLoadout from "@/layout/JutsuLoadoutSelector";
import * as position from "@/layout/TravelPositionLabel";
import * as war from "@/layout/WarFieldActions";
import { KESSEN_PACK_IDS } from "@/libs/kessen/packs";
import type { UserWithRelations } from "@/routers/profile";
import { TravelNavigationContext } from "@/screens/travel/TravelNavigationContext";
import { TravelView } from "@/screens/travel/TravelView";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../setup/browserGlobals";
import { stopClocks, waitOutSecondPress } from "../setup/secondPress";
import { fakeTrpcClient } from "../setup/trpc";
import { mockUserContextValue } from "../setup/userContext";

const ApiProvider = client.api.Provider;
const queryClient = new QueryClient();
const transport = fakeTrpcClient((path, input) => {
  if (path === "stealth.useSensory") scan(input);
  return { success: false, message: "Not available in fixture" };
});
const activate = vi.fn();
const scan = vi.fn();
const setShowActive = vi.fn();
const setShowSorrounding = vi.fn();
const setActiveTab = vi.fn();
const setQuickTravelOpen = vi.fn();
const user = {
  userId: "traveller",
  username: "Traveller",
  villageId: "home",
  sector: 1,
  status: "AWAKE",
  rank: "JONIN",
  stealth: 0,
  sensory: 0,
  anbuId: "anbu",
} as NonNullable<UserWithRelations>;
const originalClientWidth = Object.getOwnPropertyDescriptor(
  Element.prototype,
  "clientWidth",
);

beforeEach(() => {
  vi.clearAllMocks();
  installBrowserGlobals({ resizeObserver: true });
  mockUserContextValue(() => ({
    data: user,
    timeDiff: 0,
    prepareUserUpdate: () => 1,
    updateUser: vi.fn(),
  }));
  vi.spyOn(navigation, "useNavigationRouter").mockReturnValue({
    back: vi.fn(),
    push: vi.fn(),
  } as never);
  vi.spyOn(hunting, "HuntingArrival").mockReturnValue(null);
  vi.spyOn(position, "TravelPositionLabel").mockReturnValue(<span>0, 0</span>);
  vi.spyOn(jutsuLoadout, "default").mockReturnValue(null);
  vi.spyOn(itemLoadout, "default").mockReturnValue(null);
  vi.spyOn(war, "WarFieldActions").mockReturnValue(null);
  const noData = { useQuery: () => ({}) };
  Object.assign(vi.spyOn(client, "api" as never), {
    item: { getUserItemsWithVariants: noData },
    bloodline: { getAllNames: noData },
    skillTree: { getAllNames: noData },
    stealth: {
      activateStealth: { useMutation: () => ({ mutate: activate, isPending: false }) },
      deactivateStealth: { useMutation: () => ({ mutate: vi.fn(), isPending: false }) },
      useSensory: { useMutation: () => ({ mutate: scan, isPending: false }) },
    },
  });
  Object.defineProperty(Element.prototype, "clientWidth", {
    configurable: true,
    get: () => 1200,
  });
});
afterEach(async () => {
  cleanup();
  await flushRadixFocus();
  queryClient.clear();
  vi.restoreAllMocks();
  if (originalClientWidth)
    Object.defineProperty(Element.prototype, "clientWidth", originalClientWidth);
  restoreBrowserGlobals();
});

function TravelFixture({
  global = false,
  tutorial = false,
  immersive = false,
  sessionOverrides,
}: {
  global?: boolean;
  tutorial?: boolean;
  immersive?: boolean;
  sessionOverrides?: Partial<TravelSession>;
}) {
  const quickTravelForm = useForm({ defaultValues: { sector: 1 } });
  const session = {
    userData: user,
    userRef: { current: user },
    villages: [],
    activeTab: global ? "Global" : "You",
    sectorLink: "You",
    globalLink: "Global",
    isGlobal: global,
    showSector: !global,
    showOtherUsers: true,
    currentSector: 1,
    hasCurrentSector: true,
    sectorNames: new Map(),
    pins: [],
    pinLabel: "",
    revealedPlayers: [],
    quickTravelForm,
    travelDestinations: [],
    canTravelTo: () => true,
    setShowActive,
    setShowSorrounding,
    setActiveTab,
    setQuickTravelOpen,
    setCameraFocusRevision: vi.fn(),
    tutorialRunning: tutorial,
    ...sessionOverrides,
  } as unknown as TravelSession;
  return (
    <ApiProvider client={transport} queryClient={queryClient}>
      <QueryClientProvider client={queryClient}>
        <TravelView session={session} immersive={immersive} />
      </QueryClientProvider>
    </ApiProvider>
  );
}

it.each([
  ["Join Home", "Join village"],
  ["Purchase hideout", "Purchase hideout"],
])("blocks %s until the World War ends", (trigger, action) => {
  const home = { id: "home", name: "Home", joinable: true } as NonNullable<
    TravelSession["sectorVillage"]
  >;
  const screen = (activeWorldWarId?: string) => (
    <TravelFixture
      sessionOverrides={{
        userData: {
          ...user,
          isOutlaw: true,
          activeWorldWarId,
          village: { type: "OUTLAW" },
          clan: { leaderId: user.userId, bank: HIDEOUT_COST },
        } as NonNullable<UserWithRelations>,
        villages: [home],
        sectorVillage: trigger === "Join Home" ? home : undefined,
      }}
    />
  );
  const view = render(screen("world"));
  fireEvent.click(view.getByRole("button", { name: trigger }));
  const dialog = within(view.getByRole("dialog"));
  const proceed = dialog.getByRole("button", { name: action });
  expect(proceed.hasAttribute("disabled")).toBe(true);
  expect(dialog.getByText(/during a World War/)).toBeDefined();
  view.rerender(screen());
  expect(proceed.hasAttribute("disabled")).toBe(false);
  expect(dialog.queryByText(/during a World War/)).toBeNull();
});

it.each([-10 * 60 * 1000, 10 * 60 * 1000])(
  "enables village rejoining at server expiry with a device clock offset of %i ms",
  (timeDiff) => {
    const expiresAt = new Date("2030-01-01T12:00:00Z");
    const clock = vi
      .spyOn(Date, "now")
      .mockReturnValue(expiresAt.getTime() - 1 + timeDiff);
    const sessionOverrides = {
      timeDiff,
      userData: {
        ...user,
        isOutlaw: true,
        villageRejoinBans: { home: expiresAt.toISOString() },
      },
      sectorVillage: {
        id: "home",
        name: "Home",
        joinable: true,
      } as TravelSession["sectorVillage"],
    } satisfies Partial<TravelSession>;
    const view = render(<TravelFixture sessionOverrides={sessionOverrides} />);
    fireEvent.click(view.getByRole("button", { name: "Join Home" }));
    expect(
      view.getByRole("button", { name: "Join village" }).hasAttribute("disabled"),
    ).toBe(true);
    expect(view.getByText(/You cannot rejoin Home until/)).toBeTruthy();

    clock.mockReturnValue(expiresAt.getTime() + timeDiff);
    view.rerender(<TravelFixture sessionOverrides={sessionOverrides} />);
    expect(
      view.getByRole("button", { name: "Join village" }).hasAttribute("disabled"),
    ).toBe(false);
    expect(view.queryByText(/You cannot rejoin Home until/)).toBeNull();
    expect(view.getByText(/Do you confirm that you wish to join Home/)).toBeTruthy();
  },
);

it("exposes direct sector actions and runs each action on its first click", async () => {
  const view = render(<TravelFixture />);
  expect(view.queryByRole("button", { name: "Map controls" })).toBeNull();
  for (const [name, action] of [
    ["Activate stealth", activate],
    ["Scan sector", scan],
    ["Show other players on the map", setShowActive],
    ["Scout surrounding sectors", setShowSorrounding],
    ["Quick Travel", setQuickTravelOpen],
  ] as const) {
    fireEvent.click(view.getByRole("button", { name }));
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
  }
  expect(scan).toHaveBeenCalledWith({ sector: 1 });
  expect(view.getByRole("button", { name: "Caravans" })).toBeTruthy();
  expect(view.getByRole("button", { name: "Start auto-attack" })).toBeTruthy();
});

it("exposes global tools directly and retains the guided Global tab", () => {
  const view = render(<TravelFixture global />);
  expect(view.getByRole("button", { name: "Find a sector" })).toBeTruthy();
  expect(
    view.getByRole("button", { name: "Show sector ownerships and factions" }),
  ).toBeTruthy();
  expect(view.queryByRole("button", { name: "Scan sector" })).toBeNull();
  view.rerender(<TravelFixture tutorial />);
  expect(view.queryByRole("button", { name: "Caravans" })).toBeNull();
  fireEvent.click(view.getByRole("button", { name: "Global" }));
  expect(setActiveTab).toHaveBeenCalledWith("Global");
});

it("keeps labeled map actions behind the sector layout's own bottom-menu trigger", () => {
  const controls = document.createElement("div");
  document.body.append(controls);
  try {
    const view = render(
      <TravelNavigationContext value={{ controls, view: null }}>
        <TravelFixture immersive />
      </TravelNavigationContext>,
    );
    expect(view.queryByRole("button", { name: "Scan sector" })).toBeNull();
    fireEvent.click(view.getByRole("button", { name: "Map controls" }));
    expect(view.getByRole("button", { name: "Scan sector" })).toBeTruthy();
    expect(view.getByText("Sensory scan")).toBeTruthy();
    expect(view.getByRole("button", { name: "Activate stealth" })).toBeTruthy();
    expect(view.getByText("Scout surrounding sectors")).toBeTruthy();
  } finally {
    controls.remove();
  }
});

const pill = {
  id: "pill-stack",
  itemId: "pill",
  quantity: 12,
  level: 1,
  durability: 100,
  craftingFinishedAt: null,
  item: {
    id: "pill",
    name: "Soldier Pill",
    image: null,
    description: "",
    rarity: "EPIC",
    itemType: "CONSUMABLE",
    slot: "ITEM",
    target: "SELF",
    maxDurability: 100,
    effects: [{ type: "heal", power: 25, calculation: "percentage" }],
  },
};

it("names carried consumables with their stack and opens their details", () => {
  const setUserItem = vi.fn();
  const setIsOpen = vi.fn();
  // Details closed without using the item leave it chosen; the next tap opens them again.
  const view = render(
    <TravelFixture
      sessionOverrides={{
        userItems: [pill] as never,
        useritem: pill as never,
        isOpen: false,
        setUserItem,
        setIsOpen,
      }}
    />,
  );
  const tile = view.getByRole("button", { name: /Soldier Pill/ });
  expect(tile.textContent).toContain("×12");
  expect(tile.textContent).toContain("Epic, Heal 25%");
  fireEvent.click(tile);
  expect(setUserItem).toHaveBeenCalledWith(pill);
  expect(setIsOpen).toHaveBeenCalledWith(true);
});

it.each([
  ["CONSUMABLE", "Use one"],
  ["MEAL", "Eat meal"],
])("uses one of an opened %s stack", (itemType, label) => {
  stopClocks();
  const consume = vi.fn();
  const useritem = { ...pill, item: { ...pill.item, itemType } };
  const view = render(
    <TravelFixture
      sessionOverrides={{
        userItems: [useritem] as never,
        useritem: useritem as never,
        isOpen: true,
        setIsOpen: vi.fn(),
        consume,
      }}
    />,
  );
  const dialog = view.getByRole("dialog");
  expect(dialog.textContent).toContain("Soldier Pill");
  expect(dialog.textContent).toContain("12 left");
  expect(dialog.textContent).toContain("Heal 25%");
  view.getByRole("dialog", { name: "Item details: Soldier Pill" });
  // The rest of the press that opened the details, as in a double tap.
  fireEvent.click(view.getByRole("button", { name: label }));
  expect(consume).not.toHaveBeenCalled();
  waitOutSecondPress();
  fireEvent.click(view.getByRole("button", { name: label }));
  expect(consume).toHaveBeenCalledTimes(1);
  expect(consume).toHaveBeenCalledWith(
    expect.objectContaining({ userItemId: "pill-stack", expectedQuantity: 12 }),
  );
});

it("tells what a flat heal gives in travel, not its larger amount in battle", () => {
  const draught = {
    ...pill,
    level: 3,
    item: {
      ...pill.item,
      effects: [
        {
          type: "heal",
          power: 35,
          powerPerLevel: 1,
          calculation: "static",
          rounds: 2,
          poolsAffected: ["Health"],
        },
        { type: "absorb", power: 10, powerPerLevel: 1, calculation: "percentage" },
      ],
    },
  };
  const view = render(
    <TravelFixture
      sessionOverrides={{
        userItems: [draught] as never,
        useritem: draught as never,
        isOpen: true,
        setIsOpen: vi.fn(),
      }}
    />,
  );
  const tile = view.getByRole("list", { name: "Consumables", hidden: true });
  const dialog = view.getByRole("dialog");
  for (const { textContent } of [tile, dialog]) {
    expect(textContent).toContain("Heal 35 health");
    expect(textContent).not.toMatch(/350|380|38|2 rounds/);
  }
  // What only battles apply keeps its growth, and the item stays usable there.
  expect(dialog.textContent).toContain("Absorb 13%");
  expect(dialog.textContent).not.toContain("Not usable in battle");
});

it.each([
  ["increaseregeneration", "Regeneration +5%"],
  // Potency tags without rounds get them from their schema.
  ["increasepotency", "Potency +5%"],
])("shows how long an %s meal lasts and never battle rounds", (type, title) => {
  const meal = {
    ...pill,
    item: {
      ...pill.item,
      itemType: "MEAL",
      mealDurationSeconds: 2400,
      effects: [
        {
          type,
          power: 5,
          powerPerLevel: 1,
          calculation: "percentage",
          rounds: 10,
        },
      ],
    },
  };
  const view = render(
    <TravelFixture
      sessionOverrides={{
        userItems: [meal] as never,
        useritem: meal as never,
        isOpen: true,
        setIsOpen: vi.fn(),
      }}
    />,
  );
  const tile = view.getByRole("list", { name: "Consumables", hidden: true });
  const dialog = view.getByRole("dialog");
  for (const { textContent } of [tile, dialog]) {
    expect(textContent).toContain(title);
    expect(textContent).not.toMatch(/rounds|per level/);
  }
  expect(dialog.textContent?.match(/Lasts\s*40m/g)).toHaveLength(1);
});

it("tells a card pack's guarantees before it is opened, and links odds and statistics", () => {
  const pack = {
    ...pill,
    item: {
      ...pill.item,
      id: KESSEN_PACK_IDS.paper,
      name: "Paper Bundle",
      effects: [{ type: "noncombatconsumereward" }],
    },
  };
  const view = render(
    <TravelFixture
      sessionOverrides={{
        userItems: [pack] as never,
        useritem: pack as never,
        isOpen: true,
        setIsOpen: vi.fn(),
      }}
    />,
  );
  const tile = view.getByRole("list", { name: "Consumables", hidden: true });
  expect(tile.textContent).toContain("Card pack");
  const dialog = view.getByRole("dialog");
  expect(dialog.textContent).toContain("Pity");
  expect(dialog.textContent).toContain("Duplicates");
  view.getByRole("button", { name: "Open pack" });
  view.getByRole("link", { name: "Odds and pity on the Kessen Packs tab" });
  expect(view.getByRole("link", { name: "Statistics" }).getAttribute("href")).toBe(
    `/manual/item/statistics/${KESSEN_PACK_IDS.paper}`,
  );
});

it("moves the focus to the heading when the last of a stack is used up", () => {
  const other = { ...pill, id: "other", item: { ...pill.item, name: "Herb" } };
  const overrides = { isOpen: false, setIsOpen: vi.fn(), setUserItem: vi.fn() };
  const view = render(
    <TravelFixture
      sessionOverrides={{ ...overrides, userItems: [pill, other] as never }}
    />,
  );
  const tile = view.getByRole("button", { name: /Soldier Pill/ });
  fireEvent.click(tile);
  tile.focus();
  view.rerender(
    <TravelFixture sessionOverrides={{ ...overrides, userItems: [other] as never }} />,
  );
  expect(document.activeElement).toBe(
    view.getByRole("heading", { name: "Consumables" }),
  );
});

it("gives the focus back to the tile once a used item's list was read again", async () => {
  const overrides = {
    isOpen: false,
    setIsOpen: vi.fn(),
    setUserItem: vi.fn(),
    consume: vi.fn(),
    userItems: [pill] as never,
    useritem: pill as never,
  };
  stopClocks();
  const view = render(<TravelFixture sessionOverrides={overrides} />);
  const tile = view.getByRole("button", { name: /Soldier Pill/ });
  fireEvent.click(tile);
  view.rerender(<TravelFixture sessionOverrides={{ ...overrides, isOpen: true }} />);
  waitOutSecondPress();
  fireEvent.click(view.getByRole("button", { name: "Use one" }));
  const readAgain = async () => {
    view.rerender(
      <TravelFixture sessionOverrides={{ ...overrides, isFetchingItems: true }} />,
    );
    await flushRadixFocus();
    // What a browser does with the focus inside an inert block.
    tile.blur();
    expect(document.activeElement).toBe(document.body);
    view.rerender(
      <TravelFixture sessionOverrides={{ ...overrides, isFetchingItems: false }} />,
    );
  };
  await readAgain();
  expect(document.activeElement).toBe(tile);
  await readAgain();
  expect(document.activeElement).toBe(document.body);
  // A use that only changes the stack reads nothing again, so nothing is owed to the tile.
  view.rerender(<TravelFixture sessionOverrides={{ ...overrides, isOpen: true }} />);
  waitOutSecondPress();
  fireEvent.click(view.getByRole("button", { name: "Use one" }));
  overrides.userItems = [{ ...pill, quantity: 11 }] as never;
  view.rerender(<TravelFixture sessionOverrides={overrides} />);
  await readAgain();
  expect(document.activeElement).toBe(document.body);
});
