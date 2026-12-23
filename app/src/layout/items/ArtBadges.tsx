import { cn } from "@/libs/shadui";

/**
 * What stands on an item's art: its level at the lower left, its stack size at the lower
 * right and, once it has lost durability, its wear as a strip along the bottom edge. A
 * stack of one and unworn gear show nothing.
 */
export function ArtBadges({
  level,
  quantity = 1,
  wear,
  isLarge = false,
}: ArtBadgeProps) {
  const isWorn = !!wear && wear.max > 0 && wear.current < wear.max;
  const left = isWorn
    ? Math.max(0, Math.min(100, (wear.current / wear.max) * 100))
    : 100;
  return (
    <>
      {level !== undefined && (
        <span className={cn(ART_LABEL, "bottom-[7px] left-[6px]")}>Lv {level}</span>
      )}
      {quantity > 1 && (
        <span
          className={cn(
            ART_LABEL,
            "right-[6px] bottom-[7px]",
            isLarge && "text-[1rem]",
          )}
        >
          ×{quantity.toLocaleString()}
        </span>
      )}
      {isWorn && (
        <span className="absolute inset-x-0 bottom-0 z-10 block h-[4px] bg-black/50">
          <span
            aria-hidden
            className={cn(
              "block h-full",
              left > 50 ? "bg-green-500" : left > 25 ? "bg-yellow-500" : "bg-red-500",
            )}
            style={{ width: `${left}%` }}
          />
          <span className="sr-only">, {Math.round(left)}% durability</span>
        </span>
      )}
    </>
  );
}

/** White text on the art's shaded foot: level or stack size. */
const ART_LABEL =
  "absolute z-10 font-bold text-[0.92rem] leading-none text-white tabular-nums [text-shadow:0_1px_2px_#000,0_0_3px_#000]";

export interface ArtBadgeProps {
  /** Left out for items without levels, such as consumables. */
  level?: number;
  quantity?: number;
  /** Durability left, for items that can wear. */
  wear?: { current: number; max: number };
  /** On a tile's wide art the stack size is a little larger. */
  isLarge?: boolean;
}
