import { Check } from "lucide-react";
import { useId } from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ItemRarities } from "@/drizzle/constants";
import type { Item } from "@/drizzle/schema";
import { FilterWindow } from "@/layout/items/FilterWindow";
import type { ShopFilters, ShopSort } from "@/libs/shopCatalog";
import {
  matchesShopFilters,
  NO_SHOP_FILTERS,
  SHOP_SORTS,
  shopChoiceOptions,
  toggled,
} from "@/libs/shopCatalog";

/**
 * The shop's order and filters. Only values that the open category's items have are offered,
 * and each rarity shows how many items it would leave.
 */
export function ShopFilterWindow({
  items,
  sort,
  onSort,
  filters,
  onFilters,
  shownCount,
  onClose,
  onCloseAutoFocus,
}: {
  /** What the open category and the search leave, before these filters. */
  items: Item[];
  sort: ShopSort;
  onSort: (sort: ShopSort) => void;
  filters: ShopFilters;
  onFilters: (filters: ShopFilters) => void;
  shownCount: number;
  onClose: () => void;
  onCloseAutoFocus: (event: Event) => void;
}) {
  const ofAnyRarity = items.filter((item) =>
    matchesShopFilters(item, { ...filters, rarities: [] }),
  );
  return (
    <FilterWindow
      sorts={SHOP_SORTS}
      sort={sort}
      onSort={onSort}
      // The item types are the tabs above the list.
      kinds={[]}
      kind=""
      onKind={() => {}}
      rarities={[...ItemRarities].reverse().map((rarity) => ({
        rarity,
        count: ofAnyRarity.filter((item) => item.rarity === rarity).length,
      }))}
      pickedRarities={filters.rarities}
      onRarity={(rarity) =>
        onFilters({ ...filters, rarities: toggled(filters.rarities, rarity) })
      }
      onClear={() => onFilters(NO_SHOP_FILTERS)}
      shownCount={shownCount}
      onClose={onClose}
      onCloseAutoFocus={onCloseAutoFocus}
    >
      <div className="mt-[14px] flex flex-col gap-[12px]">
        {shopChoiceOptions(items, filters).map(({ key, label, anyLabel, options }) => (
          <ChoiceSelect
            key={key}
            label={label}
            anyLabel={anyLabel}
            options={options}
            picked={filters[key]}
            onToggle={(value) =>
              onFilters({ ...filters, [key]: toggled(filters[key], value) })
            }
          />
        ))}
      </div>
    </FilterWindow>
  );
}

/** A list to pick several values from; picking one again takes it off. */
function ChoiceSelect({
  label,
  anyLabel,
  options,
  picked,
  onToggle,
}: {
  label: string;
  anyLabel: string;
  options: { value: string; label: string }[];
  picked: string[];
  onToggle: (value: string) => void;
}) {
  const id = useId();
  const pickedLabels = options
    .filter(({ value }) => picked.includes(value))
    .map((option) => option.label);
  return (
    <div>
      <span
        id={`${id}-label`}
        className="text-muted-foreground mb-[8px] block text-[1.083rem]/[1.23] font-bold"
      >
        {label}
      </span>
      {/* It never holds a value itself, so the same option can be chosen again. */}
      <Select value="" onValueChange={onToggle}>
        <SelectTrigger
          id={`${id}-trigger`}
          aria-labelledby={`${id}-label ${id}-trigger`}
          className="h-[40px] rounded-[10px] text-[1.083rem] pointer-coarse:h-[44px]"
        >
          <SelectValue placeholder={pickedLabels.join(", ") || anyLabel} />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem
              key={option.value}
              value={option.value}
              className="pointer-coarse:min-h-[44px]"
            >
              <span className="flex items-center gap-[6px]">
                {option.label}
                {picked.includes(option.value) && (
                  <>
                    <Check className="h-[16px] w-[16px] shrink-0" aria-hidden />
                    <span className="sr-only">, chosen</span>
                  </>
                )}
              </span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
