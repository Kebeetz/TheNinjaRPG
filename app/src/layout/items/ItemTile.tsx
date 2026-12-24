import { Star } from "lucide-react";
import type { MouseEvent, ReactNode } from "react";
import type { ItemRarity } from "@/drizzle/constants";
import { type ArtBadgeProps, ArtBadges } from "@/layout/items/ArtBadges";
import {
  FAVORITE_STAR,
  ItemArt,
  rarityLabel,
  TILE_ART,
  TILE_NOTE,
  tileClass,
  tileNameClass,
} from "@/layout/items/ItemCard";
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
    "text-card-foreground isolate",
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
          <span className="text-scaled-11/16 absolute top-[5px] left-[5px] z-10 rounded-[6px] bg-amber-200 px-[5px] font-bold text-amber-950 dark:bg-amber-900 dark:text-amber-50">
            {tag}
          </span>
        )}
        {isFavorite && (
          <span aria-hidden className={cn(FAVORITE_STAR, "right-[5px]")}>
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
