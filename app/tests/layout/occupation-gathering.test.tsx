import { afterEach, expect, it, vi } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import { ItemRarities } from "@/drizzle/constants";
import * as ContentBox from "@/layout/ContentBox";
import { rarityLabel, rarityTextClass } from "@/layout/items/ItemCard";
import OccupationGathering from "@/layout/OccupationGathering";
import * as QuestPicker from "@/layout/QuestPicker";
import * as UserContext from "@/utils/UserContext";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("names drop rarities as the item cards do, in their colours", () => {
  vi.spyOn(ContentBox, "default").mockImplementation(({ children }) => (
    <div>{children}</div>
  ));
  vi.spyOn(QuestPicker, "default").mockReturnValue(null as never);
  vi.spyOn(UserContext, "useRequiredUserDataSelector").mockReturnValue({
    data: { occupation: "GATHERING", gatheringExperience: 0 },
  } as never);
  render(<OccupationGathering />);
  for (const rarity of ItemRarities)
    for (const word of screen.getAllByText(rarityLabel[rarity]))
      expect(word.className).toContain(rarityTextClass[rarity].split(" ")[0]!);
});
