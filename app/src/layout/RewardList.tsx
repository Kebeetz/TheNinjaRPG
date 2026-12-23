import { api } from "@/app/_trpc/client";
import { ItemTile } from "@/layout/items/ItemTile";
import type { RewardItem } from "@/libs/objectives";
import { splitReward } from "@/libs/objectives";
import { cn } from "@/libs/shadui";
import type { QuestRewardType } from "@/validators/rewardPackages";

/**
 * What a reward gives: amounts and other payouts as text, then its items as tiles with
 * picture, name and quantity. An empty reward shows `emptyText`, or nothing without one.
 */
export function RewardList({
  reward,
  emptyText,
  className,
}: {
  reward: Partial<QuestRewardType> | null | undefined;
  emptyText?: string;
  className?: string;
}) {
  const { amounts, items } = splitReward(reward);
  if (amounts.length === 0 && items.length === 0)
    return emptyText ? (
      <p className={cn("text-muted-foreground text-sm", className)}>{emptyText}</p>
    ) : null;
  return (
    <div className={cn("text-muted-foreground min-w-0 text-sm", className)}>
      {amounts.length > 0 && <p className="break-words">{amounts.join(", ")}</p>}
      {items.length > 0 && <RewardItems items={items} />}
    </div>
  );
}

/**
 * The items as tiles. Pictures and names load once for the whole game; until then each tile
 * holds its place. Items the player may not see yet, or all of them when the names cannot be
 * loaded, are only counted.
 */
const RewardItems = ({ items }: { items: RewardItem[] }) => {
  const { data, isError } = api.item.getAllNames.useQuery(undefined);
  const known = new Map(data?.map((item) => [item.id, item]));
  const isLoading = !data && !isError;
  const shown = isLoading ? items : items.filter((item) => known.has(item.itemId));
  const unnamed = items
    .filter((item) => !shown.includes(item))
    .reduce((sum, item) => sum + item.quantity, 0);
  return (
    <>
      {shown.length > 0 && (
        <ul
          aria-label="Reward items"
          aria-busy={isLoading}
          className="mt-[6px] flex flex-wrap gap-[8px]"
        >
          {shown.map((item) => (
            // Text and tile width follow the text size setting.
            <li key={item.key} className="w-[max(96px,8rem)]">
              <ItemTile
                item={{
                  id: item.itemId,
                  name: known.get(item.itemId)?.name ?? "Loading…",
                  image: known.get(item.itemId)?.image,
                }}
                quantity={item.quantity}
                note={item.isChance ? "May drop" : undefined}
              />
            </li>
          ))}
        </ul>
      )}
      {unnamed > 0 && (
        <p className="mt-[6px]">
          {unnamed.toLocaleString()} {shown.length > 0 && "other "}
          {unnamed === 1 ? "item" : "items"}
        </p>
      )}
    </>
  );
};
