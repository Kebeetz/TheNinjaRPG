"use client";

import type { LucideIcon } from "lucide-react";
import {
  Boxes,
  Diamond,
  FlaskConical,
  Gem,
  KeyRound,
  Lamp,
  Layers,
  LayoutGrid,
  Shapes,
  Shield,
  Shirt,
  Soup,
  Swords,
  Wheat,
} from "lucide-react";
import { type Dispatch, type SetStateAction, useId } from "react";
import { MultiSelect } from "@/components/ui/multi-select";
import { NumberInput } from "@/components/ui/number-input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { ItemType } from "@/drizzle/constants";
import {
  AttackMethods,
  AttackTargets,
  BattleUsageTypes,
  ItemRarities,
  ItemSlotTypes,
  ItemTypes,
} from "@/drizzle/constants";
import type { ItemFilteringState } from "@/layout/ItemFiltering";
import { FilterWindow } from "@/layout/items/FilterWindow";
import { rarityLabel } from "@/layout/items/rarity";
import { effectLabel } from "@/libs/itemStats";
import { cn } from "@/libs/shadui";
import {
  formatAttackMethod,
  formatAttackTarget,
  formatBattleUsageType,
  formatEnumLabel,
} from "@/utils/string";
import { tagTypes } from "@/validators/combat";

/**
 * The filters of the manual's item list. The list loads page by page in one order, so
 * neither counts nor an order are offered, and it can show one rarity at a time.
 */
export function ItemFilterWindow({
  state,
  canEdit,
  shownCount,
  onClose,
  onCloseAutoFocus,
}: {
  state: ItemFilteringState;
  /** Content editors can also list hidden items. */
  canEdit: boolean;
  shownCount: number | undefined;
  onClose: () => void;
  onCloseAutoFocus: (event: Event) => void;
}) {
  const id = useId();
  const { setters, values } = state.cf;
  return (
    <FilterWindow
      title="Filter"
      sorts={[]}
      sort=""
      onSort={() => {}}
      kinds={KINDS}
      kind={values.itemType}
      onKind={(kind) => setters.itemType(kind)}
      rarities={RARITIES}
      pickedRarities={values.itemRarity === "ANY" ? [] : [values.itemRarity]}
      onRarity={(rarity) =>
        setters.itemRarity(rarity === values.itemRarity ? "ANY" : rarity)
      }
      onClear={() => clearItemFilters(state)}
      shownCount={shownCount}
      onClose={onClose}
      onCloseAutoFocus={onCloseAutoFocus}
    >
      <div className="mt-[14px] grid grid-cols-1 gap-[12px] min-[400px]:grid-cols-2">
        {choicesFor(canEdit).map((choice) =>
          choice.id === "effect" ? (
            <EffectSelect key={choice.id} state={state} />
          ) : (
            <ChoiceSelect key={choice.id} choice={choice} state={state} />
          ),
        )}
        <div>
          <label htmlFor={`${id}-cost`} className={FIELD_LABEL}>
            Action cost (%)
          </label>
          <NumberInput
            id={`${id}-cost`}
            optional
            step="any"
            min={0}
            placeholder="Any"
            value={values.actionCostPerc ?? ""}
            onOptionalValueChange={setters.actionCostPerc}
            className={cn(FIELD, "pointer-coarse:text-[16px]")}
          />
        </div>
      </div>
    </FilterWindow>
  );
}

/**
 * The effects, too many to scroll through: a list with a search that stays open for several
 * picks. Items that have any of them are shown.
 */
function EffectSelect({ state }: { state: ItemFilteringState }) {
  const { setters, values } = state.cf;
  const names = values.effect.map(effectLabel);
  return (
    <div className="min-w-0">
      <span className={FIELD_LABEL}>Effects</span>
      <MultiSelect
        aria-label={["Effects", ...names].join(", ")}
        modal
        options={EFFECTS}
        selected={values.effect}
        // Its picks are the values of these options.
        onChange={setters.effect as Dispatch<SetStateAction<string[]>>}
        placeholder="Any"
        triggerClassName="min-h-[40px] rounded-[10px] text-[1.083rem] pointer-coarse:min-h-[44px]"
        className="pointer-coarse:[&_[cmdk-item]]:min-h-[44px] pointer-coarse:[&_input]:h-[44px] pointer-coarse:[&_input]:text-[16px]"
      />
    </div>
  );
}

/** A list to pick one from; the first entry takes the filter off. */
function ChoiceSelect({
  choice,
  state,
}: {
  choice: ItemChoice;
  state: ItemFilteringState;
}) {
  const id = useId();
  const [picked] = pickedOptions(choice, state);
  return (
    <div className="min-w-0">
      <span id={`${id}-label`} className={FIELD_LABEL}>
        {choice.label}
      </span>
      <Select
        value={picked ? String(picked.value) : ANY_OPTION}
        onValueChange={(value) => {
          const option = choice.options.find((entry) => String(entry.value) === value);
          setChoice(choice, option ? option.value : choice.none, state);
        }}
      >
        <SelectTrigger
          id={`${id}-trigger`}
          aria-labelledby={`${id}-label ${id}-trigger`}
          className={FIELD}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ANY_OPTION} className={OPTION}>
            Any
          </SelectItem>
          {choice.options.map((option) => (
            <SelectItem
              key={String(option.value)}
              value={String(option.value)}
              className={OPTION}
            >
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

/** The filters that are on, for the chips above the list; the search is not one of them. */
export const itemFilterChips = (state: ItemFilteringState, canEdit: boolean) => {
  const { setters, values } = state.cf;
  const { itemType, itemRarity, actionCostPerc } = values;
  return [
    ...(itemType === "ANY"
      ? []
      : [
          {
            key: "itemType",
            label: ITEM_TYPES[itemType].label,
            onRemove: () => setters.itemType("ANY"),
          },
        ]),
    ...(itemRarity === "ANY"
      ? []
      : [
          {
            key: "itemRarity",
            label: rarityLabel[itemRarity],
            onRemove: () => setters.itemRarity("ANY"),
          },
        ]),
    ...choicesFor(canEdit).flatMap((choice) =>
      pickedOptions(choice, state).map((option) => ({
        key: `${choice.id}:${option.value}`,
        label: option.chipLabel ?? option.label,
        onRemove: () => removeOption(choice, option, state),
      })),
    ),
    ...(actionCostPerc === undefined || !Number.isFinite(actionCostPerc)
      ? []
      : [
          {
            key: "actionCostPerc",
            label: `${actionCostPerc}% action cost`,
            onRemove: () => setters.actionCostPerc(undefined),
          },
        ]),
  ];
};

/** Takes every filter off and keeps the search. */
export const clearItemFilters = (state: ItemFilteringState) => {
  const { setters } = state.cf;
  setters.itemType("ANY");
  setters.itemRarity("ANY");
  for (const choice of CHOICES) setChoice(choice, choice.none, state);
  setters.actionCostPerc(undefined);
};

const choicesFor = (canEdit: boolean) =>
  CHOICES.filter((choice) => canEdit || !choice.isForEditors);

const pickedOptions = ({ id, options }: ItemChoice, state: ItemFilteringState) => {
  const current: unknown = state.cf.values[id];
  return options.filter(({ value }) =>
    Array.isArray(current) ? current.includes(value) : current === value,
  );
};

const removeOption = (
  choice: ItemChoice,
  { value }: ChoiceOption,
  state: ItemFilteringState,
) => {
  const current: unknown = state.cf.values[choice.id];
  setChoice(
    choice,
    Array.isArray(current) ? current.filter((entry) => entry !== value) : choice.none,
    state,
  );
};

/** Every value comes from the choice's own options, which hold what its filter accepts. */
const setChoice = ({ id }: ItemChoice, value: unknown, state: ItemFilteringState) =>
  (state.cf.setters[id] as (value: unknown) => void)(value);

const yesNo = (yes: string, no: string): ChoiceOption[] => [
  { value: true, label: yes },
  { value: false, label: no },
];

const ANY_OPTION = "ANY";

const EFFECTS = tagTypes
  .map((value) => ({ value, label: effectLabel(value) }))
  .sort((a, b) => a.label.localeCompare(b.label));

/** The filters besides type, rarity and action cost, with their options in player words. */
const CHOICES: ItemChoice[] = [
  {
    id: "effect",
    label: "Effects",
    none: [],
    options: EFFECTS,
  },
  {
    id: "slot",
    label: "Slot",
    none: "ANY",
    options: ItemSlotTypes.map((value) => ({
      value,
      label: value === "NONE" ? "No slot" : formatEnumLabel(value),
      chipLabel: value === "NONE" ? undefined : `${formatEnumLabel(value)} slot`,
    })),
  },
  {
    id: "target",
    label: "Target",
    none: "ANY",
    options: AttackTargets.map((value) => ({
      value,
      label: formatAttackTarget(value),
      chipLabel: `Target: ${formatAttackTarget(value).toLowerCase()}`,
    })),
  },
  {
    id: "method",
    label: "Reach",
    none: "ANY",
    options: AttackMethods.map((value) => ({
      value,
      label: formatAttackMethod(value),
    })),
  },
  {
    id: "battleUsageType",
    label: "Battle type",
    none: "ANY",
    options: BattleUsageTypes.map((value) => ({
      value,
      label: formatBattleUsageType(value),
    })),
  },
  {
    id: "onlyInShop",
    label: "Shop",
    none: undefined,
    options: yesNo("Sold in shops", "Not sold in shops"),
  },
  {
    id: "eventItems",
    label: "Events",
    none: undefined,
    options: yesNo("Event items", "No event items"),
  },
  {
    id: "canBeCrafted",
    label: "Crafting",
    none: undefined,
    options: yesNo("Can be crafted", "Cannot be crafted"),
  },
  {
    id: "canBeImbued",
    label: "Imbuing",
    none: undefined,
    options: yesNo("Can be imbued", "Cannot be imbued"),
  },
  {
    id: "canBeHunted",
    label: "Hunting",
    none: undefined,
    options: yesNo("Found by hunting", "Not found by hunting"),
  },
  {
    id: "canBeGathered",
    label: "Gathering",
    none: undefined,
    options: yesNo("Found by gathering", "Not found by gathering"),
  },
  {
    id: "canBeTraded",
    label: "Trading",
    none: undefined,
    options: yesNo("Can be traded", "Cannot be traded"),
  },
  {
    id: "hidden",
    label: "Visibility",
    none: undefined,
    options: yesNo("Hidden", "Visible"),
    isForEditors: true,
  },
];

const ITEM_TYPES: Record<ItemType, { label: string; icon: LucideIcon }> = {
  WEAPON: { label: "Weapons", icon: Swords },
  CONSUMABLE: { label: "Consumables", icon: FlaskConical },
  ARMOR: { label: "Armor", icon: Shield },
  ACCESSORY: { label: "Accessories", icon: Gem },
  MATERIAL: { label: "Materials", icon: Boxes },
  COOKING: { label: "Cooking", icon: Wheat },
  MEAL: { label: "Meals", icon: Soup },
  KEYSTONE: { label: "Keystones", icon: KeyRound },
  CRYSTAL: { label: "Crystals", icon: Diamond },
  FURNITURE: { label: "Furniture", icon: Lamp },
  COSMETIC: { label: "Cosmetics", icon: Shirt },
  CARD: { label: "Cards", icon: Layers },
  OTHER: { label: "Other", icon: Shapes },
};

const KINDS: { value: ItemType | "ANY"; label: string; icon: LucideIcon }[] = [
  { value: "ANY", label: "All types", icon: LayoutGrid },
  ...ItemTypes.map((value) => ({ value, ...ITEM_TYPES[value] })),
];

const RARITIES = ItemRarities.map((rarity) => ({ rarity }));

const FIELD_LABEL =
  "text-muted-foreground mb-[8px] block text-[1.083rem]/[1.23] font-bold";

const FIELD = "h-[40px] rounded-[10px] text-[1.083rem] pointer-coarse:h-[44px]";

const OPTION = "pointer-coarse:min-h-[44px]";

interface ItemChoice {
  id: Exclude<
    keyof ItemFilteringState["cf"]["values"],
    "name" | "itemType" | "itemRarity" | "actionCostPerc"
  >;
  label: string;
  options: ChoiceOption[];
  /** What its filter holds while nothing is picked. */
  none: string | string[] | undefined;
  isForEditors?: boolean;
}

interface ChoiceOption {
  value: string | boolean;
  label: string;
  /** The chip's words, where the label alone does not say what it filters. */
  chipLabel?: string;
}
