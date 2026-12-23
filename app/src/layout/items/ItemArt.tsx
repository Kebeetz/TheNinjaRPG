import { Package } from "lucide-react";
import type React from "react";
import type { ItemRarity } from "@/drizzle/constants";
import ContentImage from "@/layout/ContentImage";
import { rarityFrameClass } from "@/layout/items/rarity";
import { cn } from "@/libs/shadui";

/**
 * An item's picture on its rarity texture: whole and centred whatever the box's shape, under
 * a thin edge in the rarity's colour and a shade at the foot for the labels there. Without a
 * rarity the surface and edge are neutral, and without a picture a plain parcel stands in.
 * The box takes its size and corners from `className`; badges go in as children.
 */
export function ItemArt({
  image,
  alt,
  rarity,
  isShaded = true,
  edgeClass = rarity ? rarityFrameClass[rarity] : "border-border",
  renditionWidth,
  className,
  children,
}: {
  image: string | null | undefined;
  alt: string;
  rarity?: ItemRarity;
  /** Without labels on the art the shade can stay off. */
  isShaded?: boolean;
  /** The edge's colour, where it marks something other than the rarity. */
  edgeClass?: string;
  /** Pixel width of the picture file, where the box is larger than the usual icon. */
  renditionWidth?: number;
  className?: string;
  children?: React.ReactNode;
}) {
  return (
    <span className={cn("relative isolate block shrink-0 overflow-hidden", className)}>
      {image ? (
        // ContentImage fills its box with the texture first, then the art. The art keeps its
        // square shape at the box's full height; its sides fade into the texture where the
        // box is wider.
        <span
          className={cn(
            "absolute inset-0 block [&_img]:rounded-none! [&>div]:max-h-none [&>div]:max-w-none [&>div:last-child]:right-auto! [&>div:last-child]:w-auto! [&>div:last-child]:rounded-none! [&>div:last-child]:[mask-image:linear-gradient(90deg,transparent,black_6%,black_94%,transparent)]",
            // Without a texture the art is in the flow, so the box centres it.
            !rarity && "bg-muted flex justify-center",
          )}
        >
          <ContentImage
            image={image}
            alt={alt}
            rarity={rarity}
            renditionWidth={renditionWidth}
            className="h-full max-h-none w-full max-w-none"
            hideBorder
          />
        </span>
      ) : (
        <span className="bg-muted text-muted-foreground absolute inset-0 flex items-center justify-center">
          <Package className="h-2/5 w-2/5" aria-hidden />
          {alt && <span className="sr-only">{alt}</span>}
        </span>
      )}
      <span
        aria-hidden
        className={cn(
          "pointer-events-none absolute inset-0 z-[1] rounded-[inherit] border-2",
          edgeClass,
          isShaded && "bg-linear-to-b from-transparent from-50% to-black/65",
        )}
      />
      {children}
    </span>
  );
}
