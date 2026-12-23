import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import * as client from "@/app/_trpc/client";
import * as contentBox from "@/layout/ContentBox";
import * as contentImage from "@/layout/ContentImage";
import { MaterialRow } from "@/layout/crafting/MaterialRow";
import { RecipeBook } from "@/layout/crafting/RecipeBook";
import { RecipeBrowser } from "@/layout/crafting/RecipeBrowser";
import * as itemDetails from "@/layout/items/ItemDetails";
import type { RecipeItem } from "@/libs/recipes";
import { recipeEntries } from "@/libs/recipes";
import * as userContext from "@/utils/UserContext";
import {
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../../setup/browserGlobals";

beforeEach(() => {
  installBrowserGlobals();
  vi.spyOn(contentImage, "default").mockImplementation(() => null);
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

const recipe = (index: number): RecipeItem => ({
  id: `recipe-${index}`,
  name: `Blade ${String(index).padStart(2, "0")}`,
  image: "/blade.webp",
  itemType: index % 2 ? "WEAPON" : "ARMOR",
  rarity: index < 5 ? "EPIC" : "COMMON",
  craftingRequirements: [
    {
      requirementItemId: "iron",
      quantity: index < 3 ? 1 : 10,
      requirementItem: { name: "Iron", image: null, rarity: "RARE" },
    },
  ],
});

const iron = [
  { itemId: "iron", quantity: 4, isInAuction: false, craftingFinishedAt: null },
] as never;

const browse = (count: number) => {
  const onOpen = vi.fn();
  render(
    <RecipeBrowser
      entries={recipeEntries(
        Array.from({ length: count }, (_, index) => recipe(index)),
        iron,
        () => null,
      )}
      readyLabel="Ready to craft"
      missingLabel="Missing materials"
      onOpen={onOpen}
    />,
  );
  return onOpen;
};
const tiles = () => screen.queryAllByRole("button", { name: /^Blade/ });

it("shows what can be made first and hands the tile over as the opener", () => {
  const onOpen = browse(5);
  expect(tiles().map((tile) => tile.textContent)).toEqual([
    "Blade 00Epic, Ready to craft",
    "Blade 01Epic, Ready to craft",
    "Blade 02Epic, Ready to craft",
    "Blade 03Epic, Missing materials",
    "Blade 04Epic, Missing materials",
  ]);
  const tile = tiles()[3]!;
  expect(tile.getAttribute("aria-haspopup")).toBe("dialog");
  fireEvent.click(tile);
  expect(onOpen).toHaveBeenCalledWith(recipe(3), tile);
});

it("shows its art unshaded, in a file large enough for sharp screens", () => {
  const art = vi.spyOn(contentImage, "default").mockImplementation(() => null);
  browse(1);
  expect(art).toHaveBeenCalled();
  expect(art.mock.calls.every(([props]) => props.renditionWidth === 400)).toBe(true);
  expect(tiles()[0]!.querySelector(".bg-linear-to-b")).toBeNull();
});

it("opens a long list in steps and moves the focus to the first new recipe", () => {
  browse(14);
  expect(tiles()).toHaveLength(12);
  expect(screen.getByText("Showing 12 of 14 recipes")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Show more recipes" }));
  expect(tiles()).toHaveLength(14);
  expect(document.activeElement).toBe(tiles()[12]!);
  expect(screen.queryByRole("button", { name: "Show more recipes" })).toBeNull();
});

it("narrows by the type strip, a rarity and the search together", () => {
  browse(8);
  fireEvent.click(screen.getByRole("button", { name: "Weapons, 4" }));
  expect(tiles()).toHaveLength(4);
  fireEvent.click(screen.getByRole("button", { name: "Filter and sort" }));
  fireEvent.click(screen.getByRole("button", { name: "Epic, 2" }));
  fireEvent.click(screen.getByRole("button", { name: "Show 2 recipes" }));
  expect(tiles()).toHaveLength(2);
  const search = screen.getByRole("searchbox", {
    name: "Search recipes by name or material",
  });
  fireEvent.change(search, { target: { value: "iron" } });
  expect(tiles()).toHaveLength(2);
  fireEvent.change(search, { target: { value: "03" } });
  expect(tiles()).toHaveLength(1);
  fireEvent.change(search, { target: { value: "wood" } });
  expect(screen.getByRole("status").textContent).toBe("No recipes match");
});

it("says how many of a material are missing, in words", () => {
  const material = { name: "Iron", image: null, rarity: "RARE" as const };
  const view = render(<MaterialRow material={material} need={1200} have={200} />);
  expect(view.container.textContent).toBe("IronRareHave 200 of 1,2001,000 missing");
  view.rerender(<MaterialRow material={material} need={3} have={3} />);
  expect(view.container.textContent).toBe("IronRareHave 3 of 3Enough");
  view.rerender(<MaterialRow material={null} need={3} />);
  expect(view.container.textContent).toBe("Removed itemNeeds 3");
});

it("opens a known recipe with the materials the player has", () => {
  vi.spyOn(contentImage, "default").mockImplementation(({ renditionWidth }) => (
    <i data-width={renditionWidth} />
  ));
  vi.spyOn(contentBox, "default").mockImplementation(({ children }) => (
    <section>{children}</section>
  ));
  vi.spyOn(itemDetails, "ItemDetails").mockImplementation(() => <></>);
  vi.spyOn(userContext, "useRequiredUserDataSelector").mockReturnValue({
    data: { craftingExperience: 0 },
  } as never);
  Object.assign(vi.spyOn(client, "api" as never), {
    item: { getUserItems: { useQuery: () => ({ data: iron }) } },
  });
  const known = [
    { ...recipe(3), rarity: "COMMON", requiresRecipe: true, craftingOutputQuantity: 2 },
    { ...recipe(4), rarity: "LEGENDARY", craftingOutputQuantity: 1 },
  ];
  render(
    <RecipeBook
      navigation={null}
      recipes={
        { data: known } as unknown as ComponentProps<typeof RecipeBook>["recipes"]
      }
    />,
  );
  const first = screen.getByRole("button", { name: /Blade 03/ });
  const second = screen.getByRole("button", { name: /Blade 04/ });
  expect(first.textContent).toContain("Learned");
  expect(first.textContent).toContain("Makes 2");
  expect(second.textContent).toContain("Requires Forgemaster rank");
  fireEvent.click(first);
  const heading = within(screen.getByRole("dialog")).getByRole("heading", {
    name: "Blade 03",
  });
  const art = heading.closest("header")?.querySelector("[data-width]");
  expect(art?.getAttribute("data-width")).toBe("400");
  const row = screen.getByRole("listitem");
  expect(row.textContent).toContain("Have 4 of 10");
  expect(row.textContent).toContain("6 missing");
});
