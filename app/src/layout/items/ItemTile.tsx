import { Star } from "lucide-react";
import type { MouseEvent, ReactNode } from "react";
import type { ItemRarity } from "@/drizzle/constants";
import { type ArtBadgeProps, ArtBadges } from "@/layout/items/ArtBadges";
import { ItemArt } from "@/layout/items/ItemArt";
import { rarityLabel } from "@/layout/items/rarity";
import Link from "@/layout/Link";
import { cn } from "@/libs/shadui";

/**
 * Any item of the game as a tile in its rarity's soft colour, owned or not: the whole
 * picture under a thin rarity edge with level, stack size, wear and a short tag on it, and
 * its name and a note below. It is a button, a link or, with neither, only a picture. In a
 * container of 600px or more its art is a little higher; the parent sets the container.
 */
export function ItemTile({
  item,
  note,
  tag,
  level,
  quantity,
  wear,
  isFavorite = false,
  isChosen,
  onClick,
  href,
  artClassName,
  artRenditionWidth,
  isArtShaded = true,
}: ItemTileProps) {
  const className = cn(
    tileClass(item.rarity, isChosen),
    !onClick && !href && "cursor-auto hover:brightness-100 dark:hover:brightness-100",
  );
  const content = (
    <>
      {/* The name below says what the picture shows. */}
      <ItemArt
        image={item.image}
        alt=""
        rarity={item.rarity}
        renditionWidth={artRenditionWidth}
        isShaded={isArtShaded}
        className={cn(TILE_ART, artClassName)}
      >
        {tag && (
          <span className="absolute top-[5px] left-[5px] z-10 rounded-[6px] bg-amber-200 px-[5px] text-[0.92rem]/[1.45] font-bold text-amber-950 dark:bg-amber-900 dark:text-amber-50">
            {tag}
          </span>
        )}
        {isFavorite && (
          <span
            aria-hidden
            className="bg-card/95 absolute top-[5px] right-[5px] z-10 flex h-[22px] w-[22px] items-center justify-center rounded-full"
          >
            <Star className="h-[14px] w-[14px] fill-amber-400 text-amber-600" />
          </span>
        )}
        <ArtBadges level={level} quantity={quantity} wear={wear} isLarge />
      </ItemArt>
      <span className={tileNameClass(item.name)}>{item.name}</span>
      <span className={TILE_NOTE}>
        {item.rarity && (
          <span className="sr-only">
            {rarityLabel[item.rarity]}
            {note || isFavorite ? ", " : ""}
          </span>
        )}
        {isFavorite && <span className="sr-only">favorite{note ? ", " : ""}</span>}
        {note}
      </span>
    </>
  );
  if (href)
    return (
      <Link
        href={href}
        data-item-id={item.id}
        aria-current={isChosen ? "true" : undefined}
        className={className}
      >
        {content}
      </Link>
    );
  if (onClick)
    return (
      <button
        type="button"
        data-item-id={item.id}
        aria-pressed={isChosen}
        onClick={onClick}
        className={className}
      >
        {content}
      </button>
    );
  return (
    <div data-item-id={item.id} className={className}>
      {content}
    </div>
  );
}

/**
 * A list of tiles: as many as fit from 120px, and never fewer than three to a row on the
 * narrowest phones. The parent sets the container for the higher art of wide lists.
 */
export const TILE_GRID =
  "grid grid-cols-[repeat(auto-fill,minmax(min(120px,calc((100%_-_16px)/3)),1fr))] gap-[8px]";

/**
 * Rarity surfaces of whole tiles, mixed into the theme's own card colour so names stay
 * readable in light and dark. Amber turns harsh on light cards, so there it only warms the
 * muted surface.
 */
const rarityTileClass: Record<ItemRarity, string> = {
  COMMON: "bg-[color-mix(in_srgb,var(--color-slate-400)_20%,hsl(var(--card)))]",
  RARE: "bg-[color-mix(in_srgb,var(--color-blue-500)_18%,hsl(var(--card)))]",
  EPIC: "bg-[color-mix(in_srgb,var(--color-violet-500)_17%,hsl(var(--card)))]",
  LEGENDARY:
    "bg-[color-mix(in_srgb,var(--color-amber-500)_7%,hsl(var(--muted)))] dark:bg-[color-mix(in_srgb,var(--color-amber-500)_20%,hsl(var(--card)))]",
};

/**
 * A tile's surface, neutral without a rarity. A chosen tile gets a strong outline drawn
 * over its edge, so it keeps the size of its neighbours.
 */
const tileClass = (rarity: ItemRarity | undefined, isChosen = false) =>
  cn(
    "text-card-foreground relative isolate flex h-full w-full min-w-0 cursor-pointer flex-col overflow-hidden rounded-[12px] pb-[6px] text-left outline-none hover:brightness-95 dark:hover:brightness-110",
    "focus-visible:after:ring-ring after:pointer-events-none after:absolute after:inset-0 after:z-20 after:rounded-[inherit] after:ring-inset focus-visible:after:ring-2",
    rarity ? rarityTileClass[rarity] : "bg-muted",
    isChosen && "after:ring-ring after:ring-[3px] focus-visible:after:ring-[3px]",
  );

/** The art across a tile's top: a little wider than high, flatter still on phones. */
const TILE_ART = "aspect-[5/4] w-full rounded-t-[12px] @min-[600px]:aspect-[8/7]";

/** A name whose longest word is too wide for a narrow tile is set a little smaller. */
const tileNameClass = (name: string) =>
  cn(
    TILE_NAME,
    name.split(/[\s-]+/).some((word) => word.length > 10) &&
      "text-[0.92rem]/[1.36] tracking-[-0.4px]",
  );

/**
 * A tile's name: at least two lines high, and a third where the name needs it. The line
 * below it stands at the tile's foot, so those lines align along a row.
 */
const TILE_NAME =
  "mr-[2px] ml-[6px] mt-[5px] line-clamp-3 min-h-[2.5rem] shrink-0 font-semibold text-base/[1.25] tracking-[-0.2px] break-words hyphens-auto";

/** The small line under a tile's name. */
const TILE_NOTE =
  "mr-[2px] ml-[6px] mt-auto pt-[1px] min-w-0 text-[0.92rem]/[1.27] text-card-foreground/75";

interface ItemTileProps extends Omit<ArtBadgeProps, "isLarge"> {
  item: {
    id: string;
    name: string;
    image: string | null | undefined;
    rarity?: ItemRarity;
  };
  /** Under the name: the slot, a price, how many are needed. */
  note?: ReactNode;
  /** A word or two on the art, such as "Bonus". */
  tag?: string;
  /** Marks one of the player's favorites with a star on the art. */
  isFavorite?: boolean;
  /** Whether it is picked, where tiles can be; a tile that opens something leaves it out. */
  isChosen?: boolean;
  onClick?: (event: MouseEvent<HTMLButtonElement>) => void;
  /** Makes the tile a link instead of a button. */
  href?: string;
  /** Another shape for the art where a list has room for larger pictures. */
  artClassName?: string;
  /** Pixel width of the picture file, where the art is larger than the usual icon. */
  artRenditionWidth?: number;
  /** Without labels at the foot of the art the shade can stay off. */
  isArtShaded?: boolean;
}
