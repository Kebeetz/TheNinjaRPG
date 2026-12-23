"use client";

import { useRef, useState } from "react";
import type { RouterOutputs } from "@/app/_trpc/client";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { NumberInput } from "@/components/ui/number-input";
import { Progress } from "@/components/ui/progress";
import { MAX_COOKING_BATCHES } from "@/drizzle/constants";
import { useActivityBonusRefresh } from "@/hooks/useActivityBonusRefresh";
import { useCraftingCacheUpdate } from "@/hooks/useCraftingCacheUpdate";
import { useRefreshAt } from "@/hooks/useRefreshAt";
import { ActiveTimedBuffs } from "@/layout/ActiveTimedBuffs";
import ContentBox from "@/layout/ContentBox";
import ContentImage from "@/layout/ContentImage";
import { RecipeBrowser } from "@/layout/crafting/RecipeBrowser";
import { RecipeDetails } from "@/layout/crafting/RecipeDetails";
import Link from "@/layout/Link";
import Loader from "@/layout/Loader";
import Modal from "@/layout/Modal";
import { TimedQueue } from "@/layout/TimedQueue";
import { canAttemptAwakeAction } from "@/libs/actionReadiness";
import { getActivityBonuses } from "@/libs/activityBonuses";
import {
  describeMealEffect,
  getCookingExperience,
  getCookingLevel,
  getCookingRankProgress,
  getCookingSeconds,
} from "@/libs/cooking";
import { effectText, mealEffectRows } from "@/libs/itemStats";
import { affordableBatches, recipeEntries } from "@/libs/recipes";
import { getTerritoryWarBoost } from "@/libs/territoryWar";
import { showMutationToast } from "@/libs/toast";
import { formatWorkTime } from "@/utils/time";
import { useRequiredUserData } from "@/utils/UserContext";
import { countBoostingShrines, getShrineBoost } from "@/utils/village";
import type { ZodAllTags } from "@/validators/combat";

/** Recipe selection, batch production, Cooking progression, and active meal effects. */
export default function Kitchen({ image }: { image?: string }) {
  const {
    data: user,
    timeDiff = 0,
    prepareUserUpdate,
    updateUser,
  } = useRequiredUserData();
  const territoryWarBoost = user
    ? getTerritoryWarBoost(user, new Date(Date.now() - timeDiff))
    : 0;
  const utils = api.useUtils();
  useActivityBonusRefresh(user, () => {
    void utils.profile.getUser.invalidate();
  });
  const [selectedId, setSelectedId] = useState("");
  const [batches, setBatches] = useState(1);
  const [message, setMessage] = useState<string | null>(null);
  const inFlight = useRef(false);
  const messageRef = useRef<HTMLDivElement>(null);
  // Closing the window gives the focus to the recipe's tile, or to the message once it cooks.
  const returnFocusRef = useRef<HTMLElement>(null);
  const recipes = api.occupation.getCookingRecipes.useQuery();
  const inventory = api.item.getUserItems.useQuery();
  const queue = api.occupation.getCraftingQueue.useQuery();
  const refresh = async () => {
    await Promise.all([
      utils.item.getUserItems.invalidate(),
      utils.item.getUserItemsWithVariants.invalidate(),
      utils.occupation.getCraftingQueue.invalidate(),
      utils.profile.getSidebarTimers.invalidate(),
    ]);
  };
  /** Reading the queue starts a job whose turn has come, so the inventory is read after it. */
  const refreshAtBoundary = async () => {
    await queue.refetch({ cancelRefetch: false });
    await Promise.all([
      utils.item.getUserItems.invalidate(),
      utils.item.getUserItemsWithVariants.invalidate(),
      utils.profile.getSidebarTimers.invalidate(),
    ]);
  };
  // Waiting jobs change only at their own start and finish times, or through this player's actions.
  // Include past deadlines: a waiting job may become due in transit or while unmounted.
  // useRefreshAt reconciles each crossed boundary once, even if the read fails.
  useRefreshAt(
    queue.data?.waiting.flatMap((job) => [job.startsAt, job.finishesAt]) ?? [],
    () => void refreshAtBoundary(),
    timeDiff,
    true,
    new Date(0),
  );
  const { prepareCraftUpdate, updateCraft } = useCraftingCacheUpdate();
  const cook = api.occupation.craftItem.useMutation({
    onMutate: () => ({ user: prepareUserUpdate(), craft: prepareCraftUpdate() }),
    onSuccess: async (result, _variables, context) => {
      showMutationToast(result, { hideSuccess: true, hideError: true });
      if (result.userRecovery && !result.success)
        void updateUser(result, { revision: context.user });
      setMessage(result.message);
      if (result.success) {
        returnFocusRef.current = messageRef.current;
        setSelectedId("");
        setBatches(1);
        await Promise.all([
          updateCraft(result, context.craft),
          updateUser(result, { revision: context.user }),
        ]);
      }
    },
    onError: (error) => setMessage(error.message),
    onSettled: () => {
      inFlight.current = false;
    },
  });
  const cancel = api.occupation.cancelQueuedCraft.useMutation({
    onMutate: prepareUserUpdate,
    onSuccess: async (result, _variables, revision) => {
      showMutationToast(result, { hideSuccess: true, hideError: true });
      setMessage(result.message);
      await Promise.all([
        refresh(),
        ...(result.success ? [updateUser(result, { revision })] : []),
      ]);
    },
    onError: (error) => setMessage(error.message),
  });
  const selected = recipes.data?.find((recipe) => recipe.id === selectedId);
  const level = getCookingLevel(user?.cookingExperience ?? 0);
  const progress = getCookingRankProgress(user?.cookingExperience ?? 0);
  const active = inventory.data?.find(
    (owned) => owned.craftingFinishedAt && owned.craftingFinishedAt > new Date(),
  );
  const waiting = queue.data?.waiting ?? [];
  const isFull = (active ? 1 : 0) + waiting.length >= (queue.data?.capacity ?? 1);
  const validQuantity =
    Number.isInteger(batches) && batches >= 1 && batches <= MAX_COOKING_BATCHES;
  const hasIngredients =
    !!selected && affordableBatches(selected, inventory.data ?? []) >= batches;
  const shrineBoost = getShrineBoost(
    countBoostingShrines(user?.village?.sectors),
    "Crafting",
    user?.village,
  );
  const cookingReductionPercent = user
    ? getActivityBonuses(user, new Date(Date.now() - timeDiff)).cookingReductionPercent
    : 0;
  // The server requires at least one ingredient before a recipe can be cooked.
  const blocked = !canAttemptAwakeAction(user)
    ? "You must be awake to cook"
    : isFull
      ? "Your shared Crafting and Cooking queue is full"
      : !selected
        ? "Select a recipe"
        : selected.craftingRequirements.length === 0
          ? "Recipe unavailable"
          : level < selected.cookingMinLevel
            ? `Cooking level ${selected.cookingMinLevel} required`
            : !validQuantity
              ? `Choose 1–${MAX_COOKING_BATCHES} batches`
              : !hasIngredients
                ? "Missing ingredients"
                : null;
  const entries = recipeEntries(recipes.data ?? [], inventory.data ?? [], (recipe) =>
    recipe.craftingRequirements.length === 0
      ? "Recipe unavailable"
      : level < recipe.cookingMinLevel
        ? `Requires Cooking level ${recipe.cookingMinLevel}`
        : null,
  );
  // Recipes this player could cook now if they had the ingredients.
  const unlockedRecipes = entries.filter(({ lock }) => !lock);
  // Meals need crops, which come from the farm or the Auction House, not from shops.
  const needsIngredients =
    unlockedRecipes.length > 0 &&
    unlockedRecipes.every(({ status }) => status === "missing");
  /** Time and XP of a job, with the bonuses active now. */
  const timeOf = (recipe: MealRecipe, count: number) =>
    formatWorkTime(
      getCookingSeconds(
        recipe,
        count,
        shrineBoost,
        territoryWarBoost,
        cookingReductionPercent,
      ),
    );
  const experienceOf = (recipe: MealRecipe, count: number) =>
    getCookingExperience(
      recipe.cookingExperience,
      count * recipe.cookingOutputQuantity,
      territoryWarBoost,
    );

  if (!user || recipes.isPending || inventory.isPending || queue.isPending)
    return <Loader explanation="Loading kitchen" />;
  if (recipes.isError || inventory.isError || queue.isError)
    return (
      <div role="alert">
        Unable to load your kitchen.{" "}
        <Button
          onClick={() => {
            void recipes.refetch();
            void inventory.refetch();
            void queue.refetch();
          }}
        >
          Retry
        </Button>
      </div>
    );

  return (
    <div className="space-y-4">
      <ContentBox
        title="Your Kitchen"
        subtitle={`${progress.rank.title}, Cooking level ${level}`}
        topRightContent={
          image ? (
            <ContentImage
              image={image}
              alt="Your kitchen"
              className="h-16 w-16 object-contain"
              hideBorder
            />
          ) : undefined
        }
      >
        <p>{(user?.cookingExperience ?? 0).toLocaleString()} total Cooking XP</p>
        <Progress
          value={progress.progress}
          className="my-2"
          aria-label="Cooking rank progress"
        />
        <p className="text-muted-foreground text-sm">
          {progress.next
            ? `${progress.next.title} at level ${progress.next.level} (${progress.nextExperience?.toLocaleString()} XP)`
            : "Highest Cooking rank reached"}
        </p>
        <p className="mt-2 text-sm">
          Cooking XP is awarded when meals finish. Ingredients are reserved when you
          start. Meals continue cooking while you are offline.
        </p>
      </ContentBox>
      <TimedQueue
        title="Crafting & Cooking Queue"
        subtitle="Shared production capacity"
        capacity={queue.data?.capacity ?? 1}
        help="Cooking and Crafting share one active slot and the same waiting slots. Cancel a waiting job to return its reserved ingredients. Waiting times are base durations; Territory War bonuses active when a job starts can shorten them."
        waitingDurationLabel="base time"
        active={
          active
            ? {
                title: `${active.quantity}× ${active.item.name}`,
                finishesAt: active.craftingFinishedAt!,
              }
            : null
        }
        waiting={waiting.map((job) => ({
          id: job.id,
          title: `${job.quantity}× ${job.name}`,
          startsAt: job.startsAt,
          finishesAt: job.finishesAt,
        }))}
        onCancel={(id) => cancel.mutate({ queueId: id })}
        cancelLabel="Cancel and return ingredients"
        isPending={cancel.isPending || cook.isPending}
        emptyText="Choose a recipe to start cooking."
        onActiveFinish={() => {
          void refreshAtBoundary();
        }}
      />
      <ActiveTimedBuffs />
      <ContentBox title="Meal Recipes" subtitle="Prepare a meal">
        <div ref={messageRef} tabIndex={-1} className="outline-none">
          {message && !selected && (
            <p role="status" className="pb-3 text-sm">
              {message}
            </p>
          )}
        </div>
        {needsIngredients && (
          <div
            role="note"
            className="mb-3 flex flex-col gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 sm:flex-row sm:items-center dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100"
          >
            <p className="grow">
              You are missing ingredients for every recipe. Meals need crops: plant,
              water and harvest them on your Farm (seeds are in the farm Market), or buy
              them at the Auction House.
            </p>
            <div className="flex shrink-0 gap-2">
              <Button asChild size="sm">
                <Link href="/farm">Open your farm</Link>
              </Button>
              <Button asChild size="sm" variant="outline">
                <Link href="/auctionhouse">Auction House</Link>
              </Button>
            </div>
          </div>
        )}
        <RecipeBrowser
          entries={entries}
          readyLabel="Ready to cook"
          missingLabel="Missing ingredients"
          emptyText="No meal recipes available."
          detailsOf={(recipe) => (
            <>
              <span className="block">{describeMealEffect(recipe)}</span>
              <span className="block">
                {mealCount(recipe.cookingOutputQuantity)}, {timeOf(recipe, 1)},{" "}
                {experienceOf(recipe, 1)} XP
              </span>
            </>
          )}
          onOpen={(recipe, opener) => {
            returnFocusRef.current = opener;
            setSelectedId(recipe.id);
            setBatches(1);
            setMessage(null);
          }}
        />
      </ContentBox>
      <Modal
        title="Recipe Details"
        titleLabel={selected && `Recipe Details: ${selected.name}`}
        isOpen={!!selected}
        setIsOpen={(open) => {
          if (!open && !cook.isPending) {
            setSelectedId("");
            setBatches(1);
          }
        }}
        returnFocusRef={returnFocusRef}
        focusTitleOnOpen
        guardsSecondPress
        proceed_label={active || waiting.length ? "Queue meal" : "Start cooking"}
        proceed_loading_label="Preparing…"
        isLoading={cook.isPending}
        keepOpenOnAccept
        proceedDisabled={!!blocked}
        onAccept={() => {
          if (!selected || inFlight.current || blocked) return;
          inFlight.current = true;
          setMessage(null);
          cook.mutate({ itemId: selected.id, quantity: batches });
        }}
      >
        {selected && (
          <RecipeDetails
            recipe={selected}
            userItems={inventory.data}
            batches={validQuantity ? batches : 1}
            materialsLabel="Ingredients"
            facts={[
              { label: "Cooking level:", value: selected.cookingMinLevel },
              ...(validQuantity
                ? [
                    {
                      label: "Output:",
                      value: mealCount(batches * selected.cookingOutputQuantity),
                    },
                    { label: "Cooking time:", value: timeOf(selected, batches) },
                    {
                      label: "Experience when done:",
                      value: `${experienceOf(selected, batches)} XP`,
                    },
                  ]
                : []),
            ]}
            about={
              <div className="flex flex-col gap-[6px] text-[1.083rem]/[1.38]">
                {mealEffectRows(selected.effects as ZodAllTags[]).map((row) => {
                  const { title, text } = effectText(row);
                  return (
                    <p key={row.key}>
                      <b>{title}</b>
                      {text && `: ${text}`}
                    </p>
                  );
                })}
                <p>Lasts {formatWorkTime(selected.mealDurationSeconds)}</p>
                <p className="text-muted-foreground">{selected.description}</p>
              </div>
            }
          >
            <div className="text-[1.083rem]/[1.31]">
              <label className="mb-[6px] block font-bold" htmlFor="cooking-batches">
                Batches (each produces {mealCount(selected.cookingOutputQuantity)})
              </label>
              <NumberInput
                id="cooking-batches"
                value={batches}
                onValueChange={setBatches}
                min={1}
                max={MAX_COOKING_BATCHES}
                disabled={cook.isPending}
                className="w-full pointer-coarse:h-[44px]"
              />
              <p className="text-muted-foreground mt-[8px]">
                Time and XP use your current bonuses.
                {(active || waiting.length > 0) &&
                  " Queued meals keep passive time reductions from submission; Territory War time and XP bonuses apply when they start."}
              </p>
              {blocked && (
                <p className="mt-[8px] font-bold text-red-700 dark:text-red-400">
                  {blocked}
                </p>
              )}
              {message && (
                <p role="status" className="mt-[8px]">
                  {message}
                </p>
              )}
            </div>
          </RecipeDetails>
        )}
      </Modal>
    </div>
  );
}

const mealCount = (count: number) => `${count} ${count === 1 ? "meal" : "meals"}`;

type MealRecipe = RouterOutputs["occupation"]["getCookingRecipes"][number];
