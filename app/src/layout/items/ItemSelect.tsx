"use client";

import { ChevronsUpDown } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { ItemRarity } from "@/drizzle/constants";
import type { ArtBadgeProps } from "@/layout/items/ArtBadges";
import { rarityLabel } from "@/layout/items/ItemCard";
import { ItemRow } from "@/layout/items/ItemRow";

/**
 * Choose one item by its picture: a field that shows the chosen item and opens a searchable
 * list of item rows. The search covers names, kinds and rarities. Choosing or pressing
 * Escape closes the list and returns the focus to the field.
 */
export function ItemSelect({
  id,
  label,
  value,
  options,
  placeholder,
  emptyText = "No items found.",
  disabled = false,
  onChange,
}: {
  id: string;
  label: string;
  /** The chosen option's id; one that is not in the list shows the placeholder. */
  value: string;
  options: ItemSelectOption[];
  placeholder: string;
  emptyText?: string;
  disabled?: boolean;
  onChange: (id: string) => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const chosenId = useId();
  // A list left open while its field is disabled must not come back once it is enabled.
  if (disabled && isOpen) setIsOpen(false);
  const chosen = options.find((option) => option.id === value);
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = options.filter((option) => {
    const text = searchText(option);
    return words.every((word) => text.includes(word));
  });
  const searchLabel = `Search ${label.toLowerCase()}`;
  return (
    <Popover
      open={isOpen && !disabled}
      onOpenChange={(open) => {
        setIsOpen(open);
        setQuery("");
      }}
    >
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          role="combobox"
          aria-label={label}
          aria-expanded={isOpen && !disabled}
          aria-describedby={chosen ? chosenId : undefined}
          disabled={disabled}
          className="h-auto min-h-[44px] w-full min-w-0 justify-between gap-[8px] rounded-[12px] px-[12px] py-[2px] text-left font-normal whitespace-normal hover:[&_.text-muted-foreground]:text-inherit"
        >
          {chosen ? (
            <div id={chosenId} className="min-w-0 flex-1 px-[8px]">
              <OptionRow option={chosen} artClassName="h-[72px] w-[72px]" />
            </div>
          ) : (
            <span className="text-muted-foreground min-w-0">{placeholder}</span>
          )}
          <ChevronsUpDown className="size-4 shrink-0 opacity-50" aria-hidden />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[var(--radix-popover-trigger-width)] min-w-[240px] p-0">
        <Command shouldFilter={false} label={searchLabel}>
          <CommandInput
            placeholder={`${searchLabel}...`}
            value={query}
            onValueChange={setQuery}
            className="h-9 pointer-coarse:h-[44px]"
          />
          <CommandList
            className="max-h-[min(26rem,calc(var(--radix-popover-content-available-height)-3.5rem))] overscroll-contain"
            // A dialog around the popover blocks scrolling outside itself at the document.
            onWheel={(event) => event.stopPropagation()}
            onTouchMove={(event) => event.stopPropagation()}
          >
            {matches.length === 0 ? (
              <CommandEmpty>{emptyText}</CommandEmpty>
            ) : (
              <CommandGroup>
                {matches.slice(0, MAX_OPTIONS).map((option) => (
                  <CommandItem
                    key={option.id}
                    value={option.id}
                    onSelect={() => {
                      onChange(option.id);
                      setIsOpen(false);
                      setQuery("");
                    }}
                    // Grey text is too faint on the highlight in dark mode, and the row would
                    // shrink the parcel that stands in for missing art.
                    className="block py-0 data-[selected=true]:[&_.text-muted-foreground]:text-inherit [&_svg.lucide-package]:size-2/5"
                  >
                    <OptionRow option={option} isChosen={option.id === value} />
                    {option.id === value && <span className="sr-only">Chosen</span>}
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            {matches.length > MAX_OPTIONS && (
              <p className="text-muted-foreground px-3 pb-3 text-sm">
                {MAX_OPTIONS} of {matches.length.toLocaleString()} items shown. Search
                by name to find the others.
              </p>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

function OptionRow({
  option,
  isChosen,
  artClassName,
}: {
  option: ItemSelectOption;
  isChosen?: boolean;
  artClassName?: string;
}) {
  const { item, kind, level, quantity, wear, details } = option;
  return (
    <ItemRow
      item={item}
      kind={kind}
      level={level}
      quantity={quantity}
      wear={wear}
      isOpen={isChosen}
      artClassName={artClassName}
    >
      {item.rarity && (
        // The row already reads the rarity out.
        <span aria-hidden className="text-muted-foreground">
          {rarityLabel[item.rarity]}
        </span>
      )}
      {details}
    </ItemRow>
  );
}

/** Rows drawn at once: a list can hold every recipe, and every row has art. */
const MAX_OPTIONS = 100;

const searchText = ({ item, kind }: ItemSelectOption) =>
  [item.name, kind, item.rarity && rarityLabel[item.rarity]]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

export interface ItemSelectOption extends Omit<ArtBadgeProps, "isLarge"> {
  id: string;
  /** Without a rarity the art's edge is neutral. */
  item: { name: string; image: string | null | undefined; rarity?: ItemRarity };
  /** The item's kind, beside its name: "Dagger". */
  kind?: string;
  /** Lines under the name. */
  details?: ReactNode;
}
