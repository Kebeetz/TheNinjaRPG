import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import { SeasonManager } from "@/layout/SeasonManager";
import { mockUserContextValue } from "../setup/userContext";

beforeEach(() => {
  const mutation = { useMutation: () => ({ mutateAsync: vi.fn() }) };
  const now = Date.now();
  const seasons = [
    {
      id: "spring",
      name: "Spring",
      description: "Ranked season",
      startDate: new Date(now - 86_400_000),
      endDate: new Date(now + 86_400_000),
      paused: false,
      rewards: [
        {
          division: "Gold",
          rewards: {
            reward_money: 900,
            reward_items: [{ ids: ["scroll"], number: 100, quantity: 2 }],
          },
        },
      ],
    },
  ];
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({}),
    item: {
      getAllNames: {
        useQuery: () => ({
          data: [{ id: "scroll", name: "Season Scroll", image: "" }],
        }),
      },
    },
    pvpRank: {
      deleteSeason: mutation,
      endSeason: mutation,
      getSeasons: { useQuery: () => ({ data: seasons }) },
    },
  });
  mockUserContextValue({ data: { role: "USER" } } as never);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("names the items each division earns", () => {
  const view = render(<SeasonManager />);
  expect(view.getByText("Gold").parentElement?.textContent).toBe(
    "Gold900 ryo×2Season Scroll",
  );
});
