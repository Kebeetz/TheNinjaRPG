import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { cleanup, render, within } from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import { RewardList } from "@/layout/RewardList";
import type { RewardPackageSnapshotType } from "@/validators/rewardPackages";
import { ObjectiveReward } from "@/validators/rewards";

type Names = { data?: { id: string; name: string; image: string }[]; isError: boolean };

const catalogue = [
  { id: "potion", name: "Healing Potion", image: "https://example.com/potion.png" },
  { id: "hide", name: "Boar Hide", image: "https://example.com/hide.png" },
];
let names: Names;
const useNames = vi.fn(() => names);

beforeEach(() => {
  names = { data: catalogue, isError: false };
  useNames.mockClear();
  Object.assign(vi.spyOn(client, "api" as never), {
    item: { getAllNames: { useQuery: useNames } },
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const tiles = (view: ReturnType<typeof render>) =>
  within(view.getByRole("list", { name: "Reward items" }))
    .getAllByRole("listitem")
    .map((tile) => tile.textContent);

it("names each item with its picture and quantity, and keeps amounts as text", () => {
  const view = render(
    <RewardList
      reward={{
        reward_money: 500,
        reward_prestige: 20,
        reward_items: [
          { ids: ["potion"], number: 100, quantity: 3 },
          { ids: ["hide"], number: 100, quantity: 1 },
        ],
      }}
    />,
  );
  expect(view.getByText("500 ryo, 20 prestige")).toBeTruthy();
  expect(tiles(view)).toEqual(["×3Healing Potion", "Boar Hide"]);
  expect(
    [...view.container.querySelectorAll("img")].map((image) =>
      decodeURIComponent(image.src),
    ),
  ).toEqual([
    expect.stringContaining("potion.png"),
    expect.stringContaining("hide.png"),
  ]);
});

it("marks items that can fail to drop", () => {
  const view = render(
    <RewardList
      reward={{ reward_items: [{ ids: ["potion"], number: 25, quantity: 1 }] }}
    />,
  );
  expect(tiles(view)).toEqual(["Healing PotionMay drop"]);
});

it("adds up packaged copies of an item", () => {
  const pack: RewardPackageSnapshotType = {
    id: "pack",
    name: "Supplies",
    description: "",
    rewards: ObjectiveReward.parse({
      reward_money: 100,
      reward_items: [{ ids: ["potion"], quantity: 2 }],
    }),
  };
  const view = render(
    <RewardList
      reward={{
        reward_money: 50,
        reward_items: [{ ids: ["potion"], number: 100, quantity: 1 }],
        reward_packages: [pack],
      }}
    />,
  );
  expect(view.getByText("150 ryo")).toBeTruthy();
  expect(tiles(view)).toEqual(["×3Healing Potion"]);
});

it("holds the tiles' places while names load", () => {
  names = { isError: false };
  const view = render(
    <RewardList
      reward={{ reward_items: [{ ids: ["potion", "hide"], number: 100, quantity: 1 }] }}
    />,
  );
  expect(tiles(view)).toEqual(["Loading…", "Loading…"]);
  expect(view.getByRole("list").getAttribute("aria-busy")).toBe("true");
});

it("only counts items the player may not see yet", () => {
  const view = render(
    <RewardList
      reward={{
        reward_items: [
          { ids: ["potion"], number: 100, quantity: 1 },
          { ids: ["secret"], number: 100, quantity: 2 },
        ],
      }}
    />,
  );
  expect(tiles(view)).toEqual(["Healing Potion"]);
  expect(view.getByText("2 other items")).toBeTruthy();
  expect(view.container.textContent).not.toContain("secret");
});

it("counts the items when their names cannot be loaded", () => {
  names = { isError: true };
  const view = render(
    <RewardList
      reward={{ reward_items: [{ ids: ["potion"], number: 100, quantity: 1 }] }}
    />,
  );
  expect(view.queryByRole("list")).toBeNull();
  expect(view.getByText("1 item")).toBeTruthy();
});

it("says when there is no reward and loads names only for items", () => {
  const view = render(<RewardList reward={{}} emptyText="No rewards" />);
  expect(view.getByText("No rewards")).toBeTruthy();
  view.rerender(<RewardList reward={null} />);
  expect(view.container.textContent).toBe("");
  view.rerender(<RewardList reward={{ reward_money: 5 }} emptyText="No rewards" />);
  expect(view.container.textContent).toBe("5 ryo");
  expect(useNames).not.toHaveBeenCalled();
});
