"use client";

import { useEffect, useRef, useState } from "react";
import { api } from "@/app/_trpc/client";
import { NumberInput } from "@/components/ui/number-input";
import type { Item, UserItemWithRelations } from "@/drizzle/schema";
import { useActivityBonusRefresh } from "@/hooks/useActivityBonusRefresh";
import { useCraftingCacheUpdate } from "@/hooks/useCraftingCacheUpdate";
import { useMutationFeedback } from "@/hooks/useMutationFeedback";
import { RecipeBrowser } from "@/layout/crafting/RecipeBrowser";
import { RecipeDetails } from "@/layout/crafting/RecipeDetails";
import { FeedbackAlert } from "@/layout/FeedbackAlert";
import { ItemDetails } from "@/layout/items/ItemDetails";
import Modal from "@/layout/Modal";
import { getActivityBonuses } from "@/libs/activityBonuses";
import {
  formatCraftingRank,
  getCraftingExperienceGain,
  getCraftingRank,
  getCraftingSeconds,
  getMissingCraftingRank,
} from "@/libs/crafting";
import { affordableBatches, recipeEntries } from "@/libs/recipes";
import { getTerritoryWarBoost } from "@/libs/territoryWar";
import { showMutationToast } from "@/libs/toast";
import type { UserWithRelations } from "@/routers/profile";
import { formatWorkTime } from "@/utils/time";
import { useUserInfo } from "@/utils/UserContext";
import { countBoostingShrines, getShrineBoost } from "@/utils/village";

type CraftableItem = Item & {
  craftingRequirements: {
    quantity: number;
    requirementItemId: string;
    requirementItem: Pick<Item, "name" | "image" | "rarity"> | null;
  }[];
};

interface CraftingCatalogProps {
  craftableItems: CraftableItem[] | undefined;
  userItems: UserItemWithRelations[] | undefined;
  /** Reading the inventory failed, so its materials stay unknown until it is read again */
  hasInventoryError?: boolean;
  userData: UserWithRelations | undefined;
  /** Something is crafting or queued, so a new craft joins the queue */
  isBusy: boolean;
  isQueueFull: boolean;
  isCraftSlotServing?: boolean;
}

/**
 * The player's recipes with what can be crafted now, and a window that starts a craft or adds
 * it to the queue.
 */
export const CraftingCatalog: React.FC<CraftingCatalogProps> = ({
  craftableItems,
  userItems,
  hasInventoryError,
  userData,
  isBusy,
  isQueueFull,
  isCraftSlotServing = false,
}) => {
  const actionFeedback = useMutationFeedback();
  // Utils
  const utils = api.useUtils();
  useActivityBonusRefresh(userData, () => {
    void utils.profile.getUser.invalidate();
  });
  const { timeDiff = 0, prepareUserUpdate, updateUser } = useUserInfo();
  const craftingReductionPercent = userData
    ? getActivityBonuses(userData, new Date(Date.now() - timeDiff))
        .craftingReductionPercent
    : 0;
  const { prepareCraftUpdate, updateCraft } = useCraftingCacheUpdate();
  const territoryWarBoost = userData
    ? getTerritoryWarBoost(userData, new Date(Date.now() - timeDiff))
    : 0;

  // State
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const selectedItem = selectedItemId
    ? (craftableItems?.find((item) => item.id === selectedItemId) ?? null)
    : null;
  const [craftQuantityInput, setCraftQuantity] = useState<number>(1);
  const craftQuantity = craftQuantityInput || 1;
  const craftingExperienceGain = getCraftingExperienceGain(
    (selectedItem?.craftingExperience ?? 0) * craftQuantity,
    userData,
    territoryWarBoost,
    userData?.pvpBoost?.totalPercent ?? 0,
  );
  const craftRequestInFlight = useRef(false);
  const messageRef = useRef<HTMLDivElement>(null);
  // Closing the window gives the focus to the recipe's tile, or to the message after a craft.
  const returnFocusRef = useRef<HTMLElement>(null);

  // Craft mutation
  const craftItemMutation = api.occupation.craftItem.useMutation({
    onMutate: () => ({ user: prepareUserUpdate(), craft: prepareCraftUpdate() }),
    onSuccess: (data, _variables, context) => {
      actionFeedback.report(data);
      if (data.userRecovery && !data.success)
        void updateUser(data, { revision: context.user });
      if (data.success) {
        returnFocusRef.current = messageRef.current;
        setSelectedItemId(null);
        setCraftQuantity(1);
        void Promise.allSettled([
          updateCraft(data, context.craft),
          updateUser(data, { revision: context.user }),
        ]);
      }
    },
    onError: (error) => {
      showMutationToast({ success: false, message: error.message });
    },
    onSettled: () => {
      craftRequestInFlight.current = false;
    },
  });

  const isCraftPending = craftItemMutation.isPending;

  const maxCraftable =
    selectedItem && userItems ? affordableBatches(selectedItem, userItems) : 0;

  // Sync craftQuantity when maxCraftable changes
  useEffect(() => {
    if (craftQuantity > maxCraftable) {
      setCraftQuantity(Math.max(1, maxCraftable));
    }
  }, [maxCraftable, craftQuantity]);

  const userCraftingRank = getCraftingRank(userData?.craftingExperience || 0);
  const rankLock = (item: Pick<Item, "itemType" | "rarity">) => {
    const missingRank = userData && getMissingCraftingRank(item, userCraftingRank);
    return missingRank ? `Requires ${formatCraftingRank(missingRank)} rank` : null;
  };
  const requiredRankLabel = selectedItem && rankLock(selectedItem);

  const craftingTimeDisplay =
    selectedItem && userData
      ? formatWorkTime(
          getCraftingSeconds(
            selectedItem,
            userCraftingRank,
            craftQuantity,
            getShrineBoost(
              countBoostingShrines(userData.village?.sectors),
              "Crafting",
              userData.village,
            ),
            userData.clan?.craftingTimeBoost,
            craftingReductionPercent,
            territoryWarBoost,
          ),
        )
      : "";

  const blockedLabel = isCraftSlotServing
    ? "Service in Progress"
    : isQueueFull
      ? "Crafting Queue Full"
      : requiredRankLabel;
  const canCraft =
    !!selectedItem &&
    !blockedLabel &&
    Number.isFinite(craftQuantityInput) &&
    craftQuantity <= maxCraftable;

  // Handle craft
  const handleCraft = () => {
    if (!selectedItem || !canCraft || craftRequestInFlight.current) return;

    // React's mutation pending state is asynchronous, so guard synchronously too.
    craftRequestInFlight.current = true;
    craftItemMutation.mutate({ itemId: selectedItem.id, quantity: craftQuantity });
  };

  return (
    <>
      <div ref={messageRef} tabIndex={-1} className="outline-none">
        {!selectedItem && actionFeedback.feedback && (
          <div className="pb-[10px]">
            <FeedbackAlert feedback={actionFeedback.feedback} />
          </div>
        )}
      </div>
      <RecipeBrowser
        entries={recipeEntries(craftableItems ?? [], userItems, rankLock)}
        readyLabel="Ready to craft"
        missingLabel="Missing materials"
        emptyText="Use a recipe item to learn your first recipe."
        detailsOf={(item) =>
          item.craftingOutputQuantity > 1 && (
            <span className="block">Makes {item.craftingOutputQuantity}</span>
          )
        }
        onOpen={(item, opener) => {
          returnFocusRef.current = opener;
          actionFeedback.clear();
          setSelectedItemId(item.id);
          setCraftQuantity(1);
        }}
      />

      <Modal
        title="Recipe Details"
        titleLabel={selectedItem ? `Recipe Details: ${selectedItem.name}` : undefined}
        isOpen={selectedItem !== null}
        setIsOpen={(open) => {
          if (!open && !isCraftPending) {
            setSelectedItemId(null);
            setCraftQuantity(1);
          }
        }}
        returnFocusRef={returnFocusRef}
        focusTitleOnOpen
        guardsSecondPress
        proceed_label={
          blockedLabel ??
          (!Number.isFinite(craftQuantityInput)
            ? "Enter a quantity"
            : !userItems
              ? hasInventoryError
                ? "Inventory unavailable"
                : "Loading inventory"
              : !canCraft
                ? "Missing Materials"
                : isBusy
                  ? "Add to Queue"
                  : "Start Crafting")
        }
        proceed_loading_label="Crafting"
        isLoading={isCraftPending}
        keepOpenOnAccept
        proceedDisabled={!canCraft}
        onAccept={handleCraft}
      >
        {actionFeedback.feedback && (
          <FeedbackAlert feedback={actionFeedback.feedback} />
        )}
        {selectedItem && (
          <RecipeDetails
            recipe={selectedItem}
            userItems={userItems}
            batches={craftQuantity}
            materialsLabel="Required Materials"
            facts={[
              {
                label: "Output:",
                value: itemCount(craftQuantity * selectedItem.craftingOutputQuantity),
              },
              {
                label: isBusy ? "Estimated Crafting Time:" : "Total Crafting Time:",
                value: requiredRankLabel ? (
                  <span className="text-red-700 dark:text-red-400">
                    {requiredRankLabel}
                  </span>
                ) : (
                  craftingTimeDisplay
                ),
              },
              ...((selectedItem.craftingExperience ?? 0) > 0
                ? [
                    {
                      label: isBusy
                        ? "Estimated Experience Gain:"
                        : "Total Experience Gain:",
                      value: `+${craftingExperienceGain} EXP`,
                    },
                  ]
                : []),
            ]}
            about={<ItemDetails item={selectedItem} isCompared />}
          >
            <div className="text-[1.083rem]/[1.31]">
              <label htmlFor="craft-quantity" className="mb-[6px] block font-bold">
                Batches ({userItems && `Max: ${maxCraftable}, `}
                {selectedItem.craftingOutputQuantity} per batch)
              </label>
              <NumberInput
                id="craft-quantity"
                inputMode="numeric"
                min={maxCraftable > 0 ? 1 : 0}
                max={maxCraftable}
                value={maxCraftable > 0 ? craftQuantityInput : 0}
                onValueChange={setCraftQuantity}
                emptyFallback={1}
                disabled={maxCraftable === 0 || isCraftPending}
                className="w-full pointer-coarse:h-[44px]"
              />
              {isBusy && !isCraftSlotServing && (
                <p className="text-muted-foreground mt-[8px]">
                  {isQueueFull
                    ? "Your crafting queue is full. Wait for a craft to start or cancel a queued one."
                    : "Materials are reserved now. This craft starts after earlier jobs; time and XP use the bonuses active then. Estimates use current bonuses."}
                </p>
              )}
            </div>
          </RecipeDetails>
        )}
      </Modal>
    </>
  );
};

const itemCount = (count: number) => `${count} ${count === 1 ? "item" : "items"}`;

export default CraftingCatalog;
