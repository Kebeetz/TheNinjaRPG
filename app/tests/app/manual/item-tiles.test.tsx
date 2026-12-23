import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import * as navigation from "next/navigation";
import * as client from "@/app/_trpc/client";
import ManualItems from "@/app/[shell]/manual/item/page";
import * as ContentBox from "@/layout/ContentBox";
import * as ContentChangeHistory from "@/layout/ContentChangeHistory";
import { ContentDetail } from "@/layout/ContentDetail";
import * as ContentImage from "@/layout/ContentImage";
import * as pagination from "@/libs/pagination";
import {
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../../setup/browserGlobals";
import { deferred } from "../../setup/deferred";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../../setup/trpc";
import { mockUserContextValue } from "../../setup/userContext";

let queryClient: QueryClient;
let requests: Record<string, unknown>[];
let respond: () => unknown;

const dagger = {
  id: "dagger",
  name: "Moon Dagger",
  description: "",
  image: "https://example.com/item.webp",
  rarity: "EPIC",
  itemType: "WEAPON",
  weaponType: "DAGGER",
  slot: "HAND",
  target: "OPPONENT",
  method: "SINGLE",
  battleUsageType: "BOTH",
  maxDurability: 100,
  hidden: false,
  effects: [],
};
const hat = {
  ...dagger,
  id: "hat",
  name: "Straw Hat",
  rarity: "COMMON",
  itemType: "ARMOR",
  weaponType: "NONE",
  hidden: true,
};

beforeEach(() => {
  installBrowserGlobals({ resizeObserver: true, scrollIntoView: true });
  sessionStorage.clear();
  requests = [];
  respond = () => ({ data: [dagger, hat], nextCursor: null });
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  Object.assign(vi.spyOn(client, "api" as never), {
    item: testApi.item,
    jutsu: testApi.jutsu,
    bloodline: testApi.bloodline,
    sageMode: testApi.sageMode,
    skillTree: testApi.skillTree,
    useUtils: testApi.useUtils,
  });
  vi.spyOn(pagination, "useInfinitePagination").mockImplementation(() => undefined);
  vi.spyOn(navigation, "useRouter").mockReturnValue({ push: vi.fn() } as never);
  vi.spyOn(ContentChangeHistory, "ContentChangeHistory").mockImplementation(() => (
    <></>
  ));
  vi.spyOn(ContentBox, "default").mockImplementation(
    ({ topRightContent, children }) => (
      <section>
        {topRightContent}
        {children}
      </section>
    ),
  );
  mockUserContextValue({ data: { role: "USER" } });
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  queryClient.clear();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

const trpc = () =>
  fakeTrpcClient((path, input) => {
    if (path !== "item.getAll") return [];
    requests.push(input as Record<string, unknown>);
    return respond();
  });

/** Waits until an element has left; printing a whole tree on every try would use up the time. */
const gone = (query: () => HTMLElement | null) =>
  waitFor(() => expect(query() === null).toBe(true));

const open = async () => {
  render(
    <TrpcTestProviders client={trpc()} queryClient={queryClient}>
      <ManualItems />
    </TrpcTestProviders>,
  );
  await gone(() => screen.queryByRole("status"));
};

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const lastRequest = () => requests[requests.length - 1];

/** Radix opens its list on the keyboard, which needs no pointer events from jsdom. */
const pick = async (label: string, option: string) => {
  fireEvent.keyDown(screen.getByRole("combobox", { name: new RegExp(`^${label}`) }), {
    key: "Enter",
  });
  const entry = await screen.findByRole("option", { name: new RegExp(`^${option}`) });
  fireEvent.keyDown(entry, { key: "Enter" });
  await gone(() => screen.queryByRole("option"));
};

it("shows players each item as one link to its page, without staff buttons", async () => {
  await open();
  const tile = screen.getByRole("link", { name: /Moon Dagger/ });
  expect(tile.getAttribute("href")).toBe("/manual/item/dagger");
  expect(tile.textContent).toContain("Epic, Dagger");
  expect(screen.getByRole("list", { name: "Items" }).children).toHaveLength(2);
  expect(
    screen.queryByRole("link", { name: /^(Edit|Statistics of|Suggest)/ }),
  ).toBeNull();
  expect(screen.queryByRole("button", { name: /^(Clone|Delete)/ })).toBeNull();
});

it("loads each picture large enough for its tile, without a shade at its foot", async () => {
  const art = vi.spyOn(ContentImage, "default").mockImplementation(() => null);
  respond = () => ({
    data: [{ ...dagger, image: "https://example.com/dagger.webp" }],
    nextCursor: null,
  });
  await open();
  // The largest tile's picture is some 235px.
  const widths = art.mock.calls.map(([props]) => props.renditionWidth ?? 0);
  expect(Math.min(...widths)).toBeGreaterThanOrEqual(400);
  // No label stands there, so nothing needs the shade.
  expect(
    screen
      .getByRole("link", { name: /Moon Dagger/ })
      .querySelector('[class*="to-black"]'),
  ).toBeNull();
});

it("keeps every staff action below its tile and marks hidden items", async () => {
  mockUserContextValue({ data: { role: "CONTENT-ADMIN" } });
  await open();
  const href = (name: string) =>
    screen.getByRole("link", { name }).getAttribute("href");
  expect(href("Statistics of Straw Hat")).toBe("/manual/item/statistics/hat");
  expect(href("Edit Straw Hat")).toBe("/manual/item/edit/hat");
  expect(button("Clone Straw Hat")).toBeTruthy();
  expect(button("Delete Straw Hat")).toBeTruthy();
  expect(screen.getByRole("link", { name: /^Hidden\s?Straw Hat/ })).toBeTruthy();
});

it("lets staff who cannot edit suggest a change", async () => {
  mockUserContextValue({ data: { role: "MODERATOR" } });
  await open();
  expect(
    screen
      .getByRole("link", { name: "Suggest a change to Moon Dagger" })
      .getAttribute("href"),
  ).toBe("/manual/item/edit/dagger");
  expect(screen.queryByRole("button", { name: /^(Clone|Delete)/ })).toBeNull();
});

it("filters in the window, one rarity at a time, and by chips", async () => {
  await open();
  fireEvent.click(button("Filter"));
  // One order for the whole list, so the window does not promise sorting.
  expect(screen.getByRole("dialog", { name: "Filter" })).toBeTruthy();
  fireEvent.click(button("Armor"));
  fireEvent.click(button("Epic"));
  fireEvent.click(button("Rare"));
  await waitFor(() =>
    expect(lastRequest()).toMatchObject({ itemType: "ARMOR", itemRarity: "RARE" }),
  );
  await waitFor(() => expect(button("Show 2 items")).toBeTruthy());
  fireEvent.click(button("Show 2 items"));
  await gone(() => screen.queryByRole("dialog"));

  expect(button("Filter, 2 on")).toBeTruthy();
  fireEvent.click(button("Remove filter Rare"));
  // The chip leaves with the focus, which goes on to the filter button.
  expect(document.activeElement).toBe(button("Filter, 1 on"));
  await waitFor(() => expect(lastRequest()?.itemRarity).toBeUndefined());
  expect(lastRequest()).toMatchObject({ itemType: "ARMOR" });
});

it("offers the other filters in plain words, and only editors the hidden items", async () => {
  await open();
  fireEvent.click(button("Filter"));
  await pick("Crafting", "Cannot be crafted");
  await waitFor(() => expect(lastRequest()).toMatchObject({ canBeCrafted: false }));
  await pick("Crafting", "Any");
  await waitFor(() => expect(lastRequest()?.canBeCrafted).toBeUndefined());
  await pick("Slot", "Pouch or accessory");
  await waitFor(() => expect(lastRequest()).toMatchObject({ slot: "ITEM" }));
  expect(screen.queryByRole("combobox", { name: /^Visibility/ })).toBeNull();

  cleanup();
  mockUserContextValue({ data: { role: "CONTENT-ADMIN" } });
  await open();
  fireEvent.click(button(/^Filter/));
  await pick("Visibility", "Hidden");
  await waitFor(() => expect(lastRequest()).toMatchObject({ hidden: true }));
});

it("keeps a filter on while its option is typed on the closed field", async () => {
  await open();
  fireEvent.click(button("Filter"));
  const field = screen.getByRole("combobox", { name: /^Crafting/ });
  expect(field.textContent).toBe("Any");
  field.focus();
  fireEvent.keyDown(field, { key: "c" });
  fireEvent.keyDown(field, { key: "a" });
  await waitFor(() => expect(lastRequest()).toMatchObject({ canBeCrafted: true }));
  expect(field.textContent).toBe("Can be crafted");
});

it("searches the effects, keeps their list open, and takes them off by chip", async () => {
  await open();
  fireEvent.click(button("Filter"));
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Effects" }), {
    key: "Enter",
  });
  const search = await screen.findByPlaceholderText("Search ...");
  const effect = (name: string) => screen.queryByRole("option", { name });
  fireEvent.change(search, { target: { value: "lifest" } });
  await gone(() => effect("Absorb"));
  fireEvent.click(effect("Lifesteal")!);
  fireEvent.change(search, { target: { value: "" } });
  await waitFor(() => expect(effect("Absorb")).toBeTruthy());
  fireEvent.click(effect("Absorb")!);
  await waitFor(() =>
    expect(lastRequest()).toMatchObject({ effect: ["lifesteal", "absorb"] }),
  );
  fireEvent.keyDown(search, { key: "Escape" });
  await gone(() => screen.queryByPlaceholderText("Search ..."));
  // Only the list closed; the field reads out what is chosen.
  expect(
    screen.getByRole("combobox", { name: "Effects, Lifesteal, Absorb" }),
  ).toBeTruthy();

  fireEvent.click(button(/^Show/));
  await gone(() => screen.queryByRole("dialog"));
  fireEvent.click(button("Remove filter Lifesteal"));
  await waitFor(() => expect(lastRequest()).toMatchObject({ effect: ["absorb"] }));
  fireEvent.click(button("Clear filters"));
  await waitFor(() => expect(lastRequest()?.effect).toBeUndefined());
});

it("clears the filters and keeps the search", async () => {
  await open();
  fireEvent.change(screen.getByRole("searchbox", { name: "Search items" }), {
    target: { value: "Moon" },
  });
  await waitFor(() => expect(lastRequest()).toMatchObject({ name: "Moon" }));
  fireEvent.click(button("Filter"));
  fireEvent.click(button("Weapons"));
  fireEvent.input(screen.getByLabelText("Action cost (%)"), {
    target: { value: "40" },
  });
  await waitFor(() =>
    expect(lastRequest()).toMatchObject({ itemType: "WEAPON", actionCostPerc: 40 }),
  );
  fireEvent.click(button(/^Show/));
  await waitFor(() => expect(button("Remove filter 40% action cost")).toBeTruthy());
  fireEvent.click(button("Clear filters"));
  expect(screen.queryByRole("button", { name: /^Remove filter/ })).toBeNull();
  expect(
    (screen.getByRole("searchbox", { name: "Search items" }) as HTMLInputElement).value,
  ).toBe("Moon");
});

it("says when nothing matches, and offers another try when loading fails", async () => {
  respond = () => ({ data: [], nextCursor: null });
  await open();
  expect(screen.getByText(/^No items match/)).toBeTruthy();

  cleanup();
  queryClient.clear();
  respond = () => {
    throw new Error("offline");
  };
  await open();
  expect(screen.getByRole("alert").textContent).toContain("Some items could not load");
  expect(screen.queryByText(/^No items match/)).toBeNull();
  const { promise, resolve } = deferred<unknown>();
  respond = () => promise;
  fireEvent.click(button("Try again"));
  // The notice stays while the next try is on its way.
  await waitFor(() => expect(button("Try again")).toHaveProperty("disabled", true));
  expect(screen.queryByText(/^No items match/)).toBeNull();
  resolve({ data: [dagger], nextCursor: null });
  await waitFor(() =>
    expect(screen.getByRole("link", { name: /Moon Dagger/ })).toBeTruthy(),
  );
});

it("shows a list cleared for another player view as loading, not as failed", async () => {
  await open();
  expect(screen.getByRole("link", { name: /Moon Dagger/ })).toBeTruthy();
  act(() => {
    for (const query of queryClient.getQueryCache().getAll())
      query.setState({ data: undefined, status: "pending", fetchStatus: "idle" });
  });
  await waitFor(() =>
    expect(screen.getByRole("status", { name: "Loading items" })).toBeTruthy(),
  );
  expect(screen.queryByRole("alert")).toBeNull();
});

it("links an item's statistics from its own page", () => {
  const view = render(
    <TrpcTestProviders client={trpc()} queryClient={queryClient}>
      <ContentDetail
        item={dagger as never}
        title="Moon Dagger"
        subtitle="epic weapon"
        backHref="/manual/item"
        showEdit="item"
      />
    </TrpcTestProviders>,
  );
  expect(
    view.getByRole("link", { name: "Statistics of Moon Dagger" }).getAttribute("href"),
  ).toBe("/manual/item/statistics/dagger");
});
