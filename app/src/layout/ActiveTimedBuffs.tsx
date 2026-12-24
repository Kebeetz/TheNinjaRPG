"use client";

import { api } from "@/app/_trpc/client";
import ContentBox from "@/layout/ContentBox";
import Countdown from "@/layout/Countdown";
import { ItemRow } from "@/layout/items/ItemRow";
import { effectText, mealEffectRows } from "@/libs/itemStats";

/** Meals and raid rewards use the same visible timed-effect surface. */
export const ActiveTimedBuffs = () => {
  const { data, refetch, isError } = api.raids.getUserRaidBuffs.useQuery(undefined, {
    refetchInterval: 30000,
  });
  const buffs = data?.buffs.filter((buff) => buff.expiresAt > new Date()) ?? [];
  if (isError)
    return (
      <p role="alert">
        Unable to load active effects.{" "}
        <button
          type="button"
          onClick={() => {
            void refetch();
          }}
        >
          Retry
        </button>
      </p>
    );
  if (!buffs.length) return null;
  return (
    <ContentBox
      title="Active Raid & Meal Effects"
      subtitle="Timed bonuses"
      initialBreak
    >
      <p className="mb-2 text-sm">
        Meal effects replace one another. Overlapping raid and meal bonuses use the
        strongest effect.
      </p>
      <ul className="flex flex-col gap-2">
        {buffs.map((buff) => (
          <li key={buff.id} className="rounded-[12px] border px-[8px]">
            <ItemRow
              item={{
                name: buff.item?.name ?? buff.quest?.name ?? "Raid Buff",
                image: buff.item?.image ?? buff.quest?.image,
              }}
              kind={buff.itemId ? "Meal effect" : "Raid effect"}
              artClassName="aspect-square h-auto w-1/3 max-w-[160px]"
            >
              {mealEffectRows(buff.effects).map((row) => {
                const { title, text } = effectText(row);
                return (
                  <span key={row.key} className="text-muted-foreground">
                    <b className="text-foreground">{title}</b>
                    {text && `: ${text}`}
                  </span>
                );
              })}
              <span>
                Time left:{" "}
                <Countdown
                  targetDate={buff.expiresAt}
                  onEndShow="Expired"
                  // UserContext refreshes the profile at every buff expiry.
                  onFinish={() => {
                    void refetch();
                  }}
                />
              </span>
            </ItemRow>
          </li>
        ))}
      </ul>
    </ContentBox>
  );
};
