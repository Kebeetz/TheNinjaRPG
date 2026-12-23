"use client";

import { BookOpen, Gem, Hammer, Info, Star, Wrench, Zap } from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import { api } from "@/app/_trpc/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import {
  CRAFTING_MAX_IMBUED_ITEMS,
  CRAFTING_RANKS,
  CRAFTING_REQUIRED_EXP,
  CRAFTING_TIMES_MINS,
} from "@/drizzle/constants";
import type { UserItemWithRelations } from "@/drizzle/schema";
import { useMutationFeedback } from "@/hooks/useMutationFeedback";
import { useNow } from "@/hooks/useNow";
import type { RecipeBookQuery } from "@/hooks/useRecipeBook";
import { useSingleFlight } from "@/hooks/useSingleFlight";
import Accordion from "@/layout/Accordion";
import Confirm from "@/layout/Confirm";
import ContentBox from "@/layout/ContentBox";
import Countdown from "@/layout/Countdown";
import CraftingCatalog from "@/layout/CraftingCatalog";
import { ImbuedItems, imbuedItemRowId } from "@/layout/crafting/ImbuedItems";
import { type ImbueOption, ImbueSteps } from "@/layout/crafting/ImbueSteps";
import { LARGE_ART, OwnedItemRow } from "@/layout/crafting/OwnedItemRow";
import { RepairList } from "@/layout/crafting/RepairList";
import { FeedbackAlert } from "@/layout/FeedbackAlert";
import ItemWithEffects from "@/layout/ItemWithEffects";
import { ItemRow } from "@/layout/items/ItemRow";
import Modal from "@/layout/Modal";
import { TimedQueue } from "@/layout/TimedQueue";
import { getPreferredDamageElement } from "@/libs/combat/elementalDamage";
import {
  getCraftingRankProgress,
  getCurrentCraftingStatus,
  getEffectiveMaxImbuements,
  getImbueBlockedMessage,
} from "@/libs/crafting";
import { getActiveServiceForSlot } from "@/libs/craftingServices";
import {
  getCrystalBlockReason,
  getImbueItemBlockReason,
  getImbueUserBlockReason,
  getStatusBlockReason,
} from "@/libs/imbue";
import { finishedImbuements, isImbuing } from "@/libs/item";
import { effectRows, effectText } from "@/libs/itemStats";
import { calcRepairAllCost, needsInventoryRepair } from "@/libs/repair";
import { showRetryableErrorToast } from "@/libs/retryableToast";
import { showMutationToast } from "@/libs/toast";
import { canChangeContent, getContentRole } from "@/utils/permissions";
import { capitalizeFirstLetter, formatConjunctionList } from "@/utils/string";
import { formatExactLength } from "@/utils/time";
import { useRequiredUserData } from "@/utils/UserContext";

/** Manages recipes, the crafting queue, item imbuements and repairs. */
export default function OccupationCrafting({
  renderHeader,
  recipes,
}: {
  recipes: RecipeBookQuery;
  renderHeader: (repairAllAction: ReactNode) => ReactNode;
}) {
  const actionFeedback = useMutationFeedback();
  // Utils
  const utils = api.useUtils();

  // State
  const {
    data: userData,
    prepareUserUpdate,
    updateUser,
    timeDiff,
  } = useRequiredUserData();
  const now = new Date(Date.now() - timeDiff);
  const incoming = userData?.serviceRequests;
  const craftService = getActiveServiceForSlot(incoming, "CRAFT", now);
  const imbuingService = getActiveServiceForSlot(incoming, "IMBUE", now);
  const isCraftSlotServing =
    !!userData?.serviceCraftUntil && userData.serviceCraftUntil > now;
  // Service work and a hospital stay end by themselves, so their notices follow the clock.
  useNow(NOTICE_CLOCK_MS, {
    enabled:
      userData?.status === "HOSPITALIZED" ||
      isCraftSlotServing ||
      !!craftService ||
      !!imbuingService,
  });
  const [openCatalog, setOpenCatalog] = useState("Catalog / Queue");
  const [openImbue, setOpenImbue] = useState("Imbue");
  const [openRepair, setOpenRepair] = useState("Repair Items");

  // API calls
  const { data: userItems, isError: hasInventoryError } =
    api.item.getUserItems.useQuery(undefined, {
      enabled: userData?.occupation === "CRAFTING",
    });
  const { data: craftingQueue } = api.occupation.getCraftingQueue.useQuery();
  const { mutate: cancelQueuedCraft, isPending: isCancellingQueuedCraft } =
    api.occupation.cancelQueuedCraft.useMutation({
      onMutate: prepareUserUpdate,
      onSuccess: async (data, _variables, revision) => {
        showMutationToast(data, { hideSuccess: true });
        await Promise.all([
          utils.occupation.getCraftingQueue.invalidate(),
          utils.item.getUserItems.invalidate(),
          ...(data.success ? [updateUser(data, { revision })] : []),
        ]);
      },
    });

  // Get currently imbuing items
  const activeImbuingItem = userItems?.find((userItem) => isImbuing(userItem, now));
  const activeImbuement = activeImbuingItem?.imbuements.find(
    (imbuement) => imbuement.craftingFinishedAt > now,
  );

  const imbueItemMutation = api.occupation.imbueItem.useMutation({
    meta: { handlesTransportError: true },
  });

  const finishCraftingImmediatelyMutation =
    api.occupation.finishCraftingImmediately.useMutation({
      onSuccess: async (data) => {
        showMutationToast(data, { hideSuccess: true });
        // Finishing early may have started the next queued craft.
        await Promise.all([
          utils.item.getUserItems.invalidate(),
          utils.occupation.getCraftingQueue.invalidate(),
          utils.profile.getSidebarTimers.invalidate(),
        ]);
      },
    });

  const finishImbuingImmediatelyMutation =
    api.occupation.finishImbuingImmediately.useMutation({
      onSuccess: async (data) => {
        showMutationToast(data, { hideSuccess: true });
        await Promise.all([
          utils.item.getUserItems.invalidate(),
          utils.profile.getSidebarTimers.invalidate(),
        ]);
      },
    });

  const removeImbuementMutation = api.occupation.removeImbuement.useMutation({
    meta: { handlesTransportError: true },
  });

  const repairItem = api.item.repair.useMutation({
    onMutate: prepareUserUpdate,
    onSuccess: async (data, _variables, revision) => {
      showMutationToast(data, { hideSuccess: true });
      if (data.userRecovery && !data.success) void updateUser(data, { revision });
      if (data.success) {
        await Promise.all([
          utils.item.getUserItems.invalidate(),
          updateUser(data, { revision, delta: data.userDelta }),
        ]);
      }
    },
  });
  const repairAll = api.item.repairAll.useMutation({
    onMutate: prepareUserUpdate,
    onSuccess: async (data, _variables, revision) => {
      actionFeedback.report(data);
      if (data.userRecovery && !data.success) void updateUser(data, { revision });
      if (data.success) {
        await Promise.all([
          utils.item.getUserItems.invalidate(),
          updateUser(data, { revision, delta: data.userDelta }),
        ]);
      }
    },
  });

  const [chosenItemId, setChosenItemId] = useState<string>();
  const [chosenCrystalId, setChosenCrystalId] = useState<string>();
  // What gets the focus when a confirmation closes: the button that opened it, or a heading
  // where the action took that button away.
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const imbuePanelRef = useRef<HTMLDivElement>(null);
  const startedRef = useRef<HTMLElement>(null);
  const manageHeadingRef = useRef<HTMLHeadingElement>(null);
  const removedFromRef = useRef<string>(undefined);
  const imbueFlight = useSingleFlight<{
    userItemId: string;
    userCrystalItemId: string;
    crystalItemId: string;
    targetName: string;
    crystalName: string;
  }>();
  const [committedImbue, setCommittedImbue] = useState<{
    userItemId: string;
    imbuementItemId: string;
    targetName: string;
    crystalName: string;
  } | null>(null);
  const [removeImbuementTarget, setRemoveImbuementTarget] =
    useState<ImbuementRemoval | null>(null);
  const removeImbuementFlight = useSingleFlight<ImbuementRemoval>();
  const pendingRemoveImbuement = removeImbuementFlight.pending;
  const [removedImbuementIds, setRemovedImbuementIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );

  // An item that keeps another crystal takes the focus itself, so the list stays in place.
  // The panel's first heading names the running or started imbuement, or the way to a new one.
  useEffect(() => {
    if (removedImbuementIds.size === 0) return;
    returnFocusRef.current =
      document.getElementById(imbuedItemRowId(removedFromRef.current)) ??
      manageHeadingRef.current ??
      imbuePanelRef.current?.querySelector("h3") ??
      null;
  }, [removedImbuementIds]);

  // Clear the optimistic success marker only after authoritative inventory data contains the
  // exact imbuement. Until then it prevents stale cache data from exposing another imbue action.
  useEffect(() => {
    if (!committedImbue) return;
    const heading = imbuePanelRef.current?.querySelector("h3") ?? null;
    const returnTarget = returnFocusRef.current;
    // Another confirmation may be open by now, whose button keeps its claim to the focus.
    if (!returnTarget?.isConnected || startedRef.current?.contains(returnTarget))
      returnFocusRef.current = heading;
    const committedTarget = userItems?.find(
      (userItem) => userItem.id === committedImbue.userItemId,
    );
    if (
      committedTarget?.imbuements.some(
        (imbuement) => imbuement.imbuementItemId === committedImbue.imbuementItemId,
      )
    ) {
      // The "Imbuement Started" heading leaves; the running imbuement's stands above it now.
      if (startedRef.current?.contains(document.activeElement)) heading?.focus();
      setCommittedImbue(null);
    }
  }, [committedImbue, userItems]);

  // Derive crafting status from user data and items
  const canFinishInstantly = !!userData && canChangeContent(getContentRole(userData));
  const craftingStatus = userData
    ? getCurrentCraftingStatus(userData, userItems || [], now)
    : null;
  const currentCraftingUserItemId = craftingStatus?.currentCraftingUserItemId;

  const crystals = (userItems || []).filter(
    (userItem) => userItem.item?.itemType === "CRYSTAL" && userItem.quantity > 0,
  );
  const imbuableItems = (userItems || []).filter(
    (userItem) => userItem.item?.canBeImbued && userItem.quantity > 0,
  );

  /** Imbuements in effect: finished, and not removed by this session's mutations. */
  const shownImbuements = <
    T extends { id: string; craftingFinishedAt: Date | null },
  >(userItem: {
    imbuements: T[];
  }) =>
    finishedImbuements(userItem, now).filter(
      (imbuement) => !removedImbuementIds.has(imbuement.id),
    );

  // Calculate max crystals per item based on crafting rank
  const userCraftingRank = craftingStatus?.craftingRank || "NOVICE";
  const maxCrystalsPerItem = CRAFTING_MAX_IMBUED_ITEMS[userCraftingRank];

  // What can be imbued, and why the rest cannot. The rank's limit shows until it is reached,
  // then the item's own, which its reason explains.
  const imbueOptions: ImbueOption[] = imbuableItems.map((userItem) => {
    const imbuements = shownImbuements(userItem);
    const itemLimit = userItem.item.maxImbueNumber || 1;
    const rankLimit = getEffectiveMaxImbuements(userCraftingRank, itemLimit);
    return {
      userItem,
      imbuements,
      limit: imbuements.length < rankLimit ? rankLimit : itemLimit,
      reason: getImbueItemBlockReason(userItem, userCraftingRank, imbuements.length),
    };
  });
  const chosenOption = imbueOptions.find(
    ({ userItem, reason }) => userItem.id === chosenItemId && !reason,
  );
  const crystalOptions = chosenOption
    ? crystals.map((userItem) => ({
        userItem,
        reason: getCrystalBlockReason(
          userItem,
          chosenOption.userItem.item,
          chosenOption.imbuements.map((imbuement) => imbuement.imbuementItemId),
          userCraftingRank,
          userData ?? {},
          now,
        ),
      }))
    : [];
  const chosenCrystal = crystalOptions.find(
    ({ userItem, reason }) => userItem.id === chosenCrystalId && !reason,
  )?.userItem;
  const crystalMinutes =
    chosenCrystal && CRAFTING_TIMES_MINS[userCraftingRank][chosenCrystal.item.rarity];
  const hasRoomForCrystal = ({ imbuements, userItem }: ImbueOption) =>
    imbuements.length <
    getEffectiveMaxImbuements(userCraftingRank, userItem.item.maxImbueNumber || 1);
  const statusNotice = userData ? getStatusBlockReason(userData, now) : null;
  const imbueNotice = imbuingService
    ? "You can imbue items when the service request finishes."
    : (getImbueBlockedMessage(
        userCraftingRank,
        imbuableItems.length,
        imbueOptions.filter(hasRoomForCrystal).length,
        crystals.length,
      ) ??
      statusNotice ??
      (userData ? getImbueUserBlockReason(userData) : null));

  // A confirmation that can no longer show is dropped, so it does not come back by itself.
  const canConfirmImbue =
    !!chosenCrystal && !imbueNotice && !activeImbuingItem && !committedImbue;
  if (chosenCrystalId && !canConfirmImbue) setChosenCrystalId(undefined);

  const imbuedItems = (userItems || [])
    .map((userItem) => ({ userItem, imbuements: shownImbuements(userItem) }))
    .filter(({ imbuements }) => imbuements.length > 0);

  // Guard
  if (userData?.occupation !== "CRAFTING") return null;

  /** Submit the captured item/crystal pair once and retain its committed success marker. */
  const handleImbueItem = async () => {
    if (committedImbue || !chosenOption || !chosenCrystal) return;

    // Capture the exact target and crystal for the whole request.
    const request = {
      userItemId: chosenOption.userItem.id,
      userCrystalItemId: chosenCrystal.id,
      crystalItemId: chosenCrystal.itemId,
      targetName: chosenOption.userItem.item.name,
      crystalName: chosenCrystal.item.name,
    };

    await imbueFlight.run(request, async () => {
      const revision = prepareUserUpdate();
      try {
        const data = await imbueItemMutation.mutateAsync({
          userItemId: request.userItemId,
          userCrystalItemId: request.userCrystalItemId,
        });
        showMutationToast(data, { hideSuccess: true });
        if (data.success || ("userRecovery" in data && data.userRecovery))
          await updateUser(data, { revision, refetch: false });
        if (!data.success) return;

        // Commit local truth before closing or refreshing. A failed/stale refetch cannot expose a
        // second charge while the server is already imbuing this exact target with this crystal.
        setCommittedImbue({
          userItemId: request.userItemId,
          imbuementItemId: request.crystalItemId,
          targetName: request.targetName,
          crystalName: request.crystalName,
        });
        setChosenItemId(undefined);
        setChosenCrystalId(undefined);
        void Promise.allSettled([
          utils.item.getUserItems.invalidate(),
          utils.profile.getSidebarTimers.invalidate(),
        ]);
      } catch (error) {
        // The exact item/crystal selection stays in place for a retry.
        showRetryableErrorToast(
          error,
          "Could not imbue this item. Check your connection and try again.",
        );
      }
    });
  };

  /** Remove the captured imbuement once while preserving a separately changed selection. */
  const handleRemoveImbuement = async () => {
    const target = removeImbuementTarget;
    if (!target) return;

    // Capture the exact inventory row and imbuement for the whole request.
    const request = { ...target };

    await removeImbuementFlight.run(request, async () => {
      try {
        const data = await removeImbuementMutation.mutateAsync({
          userItemImbuementId: request.userItemImbuementId,
        });
        actionFeedback.report(data);
        if (!data.success) return;

        // Hide only the committed imbuement before any refresh. The marker deliberately survives
        // stale inventory results, so the destructive action cannot reappear after the server has
        // already removed it; sibling items and imbuements remain available.
        removedFromRef.current = request.userItemId;
        setRemovedImbuementIds((current) => {
          const next = new Set(current);
          next.add(request.userItemImbuementId);
          return next;
        });
        setRemoveImbuementTarget((current) =>
          current?.userItemImbuementId === request.userItemImbuementId ? null : current,
        );
        void utils.item.getUserItems.invalidate();
      } catch (error) {
        // The exact target stays in place for a retry.
        showRetryableErrorToast(
          error,
          `Could not remove ${request.crystalName}. Check your connection and try again.`,
        );
      }
    });
  };

  const rankProgress = getCraftingRankProgress(userData?.craftingExperience || 0);
  const currentCraft = craftingStatus?.isCurrentlyCrafting
    ? craftingStatus.currentCraftingItem?.name
    : undefined;
  const queuedCount = craftingQueue?.waiting.length ?? 0;
  const usedSlots = queuedCount + (craftingStatus?.isCurrentlyCrafting ? 1 : 0);
  const queueCapacity = craftingQueue?.capacity ?? 1;
  const craftSummary = [
    currentCraft && `Crafting ${currentCraft}`,
    queuedCount > 0 && `${queuedCount} queued`,
  ]
    .filter(Boolean)
    .join(" · ");
  const imbueTarget = committedImbue?.targetName ?? activeImbuingItem?.item.name;
  const imbueSummary = imbueTarget ? `Imbuing ${imbueTarget}` : undefined;

  const { itemsNeedingRepair, totalCost } = calcRepairAllCost(userItems);
  const unreachableNote = unreachableDamageNote(userItems);
  const count = itemsNeedingRepair.length;
  const itemLabel = `${count} item${count === 1 ? "" : "s"}`;
  const canAffordRepair = userData.money >= totalCost;
  const isRepairPending = repairItem.isPending || repairAll.isPending;
  const isRepairAllDisabled =
    !count || !canAffordRepair || isRepairPending || !!statusNotice;
  const repairStatus = !userItems
    ? hasInventoryError
      ? "Inventory unavailable"
      : "Loading inventory"
    : !count
      ? "No items need repair"
      : undefined;
  const unavailableReason =
    repairStatus ??
    statusNotice ??
    (!canAffordRepair
      ? `You need ${totalCost.toLocaleString()} ryo to repair all items`
      : undefined);
  const repairAllAction = (
    <Confirm
      title="Repair All Items"
      proceed_label="Repair All"
      disabled={isRepairAllDisabled}
      confirmDisabled={isRepairAllDisabled}
      button={
        <Button variant="secondary" className="gap-2" title={unavailableReason}>
          <Wrench className="h-4 w-4" aria-hidden="true" />
          {repairAll.isPending ? "Repairing…" : "Repair All"}
        </Button>
      }
      onAccept={() => {
        if (!isRepairAllDisabled) repairAll.mutate();
      }}
    >
      <p>
        Repair all {itemLabel} for <strong>{totalCost.toLocaleString()} ryo</strong>?
      </p>
    </Confirm>
  );

  const craftingPanel = (
    <ContentBox title="Crafting" initialBreak>
      <div className="space-y-6">
        {/* Crafting Status */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Star className="h-5 w-5" />
              Crafting Rank:{" "}
              {capitalizeFirstLetter(craftingStatus?.craftingRank || "NOVICE")}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              <div className="flex justify-between text-sm">
                <span>Experience: {craftingStatus?.craftingExperience || 0}</span>
                {rankProgress.nextRankExperience && (
                  <span>
                    Next rank: {rankProgress.nextRankExperience.toLocaleString()} exp
                  </span>
                )}
              </div>
              <Progress value={rankProgress.progress} className="h-2" />
            </div>
          </CardContent>
        </Card>

        <Accordion
          title="Catalog / Queue"
          icon={BookOpen}
          selectedTitle={openCatalog}
          unselectedSubtitle={craftSummary}
          onClick={setOpenCatalog}
          collapsible
          keepMounted
        >
          <div className="space-y-4 py-3">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <BookOpen className="h-5 w-5" />
                  Crafting Catalog
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="mb-4 text-muted-foreground text-sm">
                  Browse your available recipes by category. Use recipe items to learn
                  more.
                </p>
                {recipes.isError ? (
                  <div role="alert">
                    Could not load recipes.{" "}
                    <Button variant="secondary" onClick={() => void recipes.refetch()}>
                      Try again
                    </Button>
                  </div>
                ) : recipes.isPending ? (
                  <p role="status">Loading recipes…</p>
                ) : (
                  <CraftingCatalog
                    craftableItems={recipes.data}
                    userItems={userItems}
                    userData={userData}
                    isBusy={usedSlots > 0}
                    isQueueFull={usedSlots >= queueCapacity}
                    isCraftSlotServing={isCraftSlotServing}
                  />
                )}
              </CardContent>
            </Card>

            <TimedQueue
              title="Crafting queue"
              subtitle="Crafts that start when the current one is ready"
              initialBreak={false}
              capacity={queueCapacity}
              timeDiff={timeDiff}
              help="Choose a recipe while crafting to queue it. Its materials are set aside when queued and returned if you cancel before it starts. Crafting experience and quest progress are granted when a queued craft starts, also while you are offline. Waiting times are base durations; Territory War bonuses active when a job starts can shorten them."
              waitingDurationLabel="base time"
              active={
                craftingStatus?.isCurrentlyCrafting &&
                craftingStatus.craftingFinishedAt &&
                craftingStatus.currentCraftingItem
                  ? {
                      title: craftingStatus.currentCraftingItem.name,
                      finishesAt: craftingStatus.craftingFinishedAt,
                    }
                  : null
              }
              waiting={(craftingQueue?.waiting ?? []).map((job) => ({
                id: job.id,
                title: `${job.quantity}x ${job.name}`,
                detail: job.materials.map((m) => `${m.quantity} ${m.name}`).join(", "),
                startsAt: job.startsAt,
                finishesAt: job.finishesAt,
              }))}
              cancelLabel="Cancel and return materials"
              onCancel={(queueId) => cancelQueuedCraft({ queueId })}
              isPending={isCancellingQueuedCraft}
              emptyText={
                isCraftSlotServing
                  ? "You can start or queue crafts when the service request finishes."
                  : "Nothing crafting. Pick a recipe from the catalog to start."
              }
              onActiveFinish={() => {
                // Reading the queue starts the next craft, so the inventory is read after it.
                void utils.occupation.getCraftingQueue
                  .invalidate()
                  .then(() => utils.item.getUserItems.invalidate());
              }}
            />

            {/* Current Crafting */}
            {craftingStatus?.isCurrentlyCrafting && (
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Hammer className="h-5 w-5" />
                    Currently Crafting
                    {craftingStatus.craftingFinishedAt && (
                      <span className="font-normal text-muted-foreground text-sm">
                        (
                        <Countdown
                          targetDate={craftingStatus.craftingFinishedAt}
                          timeDiff={timeDiff}
                          onEndShow="Ready!"
                          onFinish={() => {
                            void utils.item.getUserItems.invalidate();
                          }}
                        />
                        )
                      </span>
                    )}
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="flex flex-col gap-4">
                    {craftingStatus.currentCraftingItem && (
                      <ItemWithEffects item={craftingStatus.currentCraftingItem} />
                    )}
                    {currentCraftingUserItemId && canFinishInstantly && (
                      <Button
                        onClick={() =>
                          finishCraftingImmediatelyMutation.mutate({
                            userItemId: currentCraftingUserItemId,
                          })
                        }
                        disabled={finishCraftingImmediatelyMutation.isPending}
                        loading={finishCraftingImmediatelyMutation.isPending}
                        variant="outline"
                        size="sm"
                        className="w-fit"
                      >
                        <Zap className="mr-2 h-4 w-4" />
                        Instant Finish (Staff)
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            )}
          </div>
        </Accordion>

        <Accordion
          title="Imbue"
          icon={Gem}
          selectedTitle={openImbue}
          unselectedSubtitle={imbueSummary}
          onClick={setOpenImbue}
          collapsible
          keepMounted
        >
          <div ref={imbuePanelRef} className="space-y-4 py-3">
            {/* Current Imbuing */}
            {activeImbuement && activeImbuingItem && (
              <section aria-label="Currently Imbuing" className="space-y-2">
                <h3 tabIndex={-1} className={SECTION_HEADING}>
                  Currently Imbuing{" "}
                  <span className="text-muted-foreground text-sm font-normal">
                    (
                    <Countdown
                      targetDate={activeImbuement.craftingFinishedAt}
                      timeDiff={timeDiff}
                      onEndShow="Ready!"
                      onFinish={() => {
                        void utils.item.getUserItems.invalidate();
                      }}
                    />
                    )
                  </span>
                </h3>
                <p className="text-muted-foreground text-sm">
                  You can imbue one item at a time. You can choose the next one when
                  this one finishes.
                </p>
                <OwnedItemRow
                  userItem={activeImbuingItem}
                  imbuements={shownImbuements(activeImbuingItem)}
                >
                  <span>Adding {activeImbuement.item.name}.</span>
                </OwnedItemRow>
                {canFinishInstantly && (
                  <Button
                    onClick={() =>
                      finishImbuingImmediatelyMutation.mutate({
                        userItemImbuementId: activeImbuement.id,
                      })
                    }
                    disabled={finishImbuingImmediatelyMutation.isPending}
                    loading={finishImbuingImmediatelyMutation.isPending}
                    variant="outline"
                    size="sm"
                    className="w-fit"
                  >
                    <Zap className="mr-2 h-4 w-4" />
                    Instant Finish (Staff)
                  </Button>
                )}
              </section>
            )}

            {/* Imbue New Item */}
            {!activeImbuingItem && !committedImbue && (
              <section aria-label="Imbue an item" className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 tabIndex={-1} className={SECTION_HEADING}>
                    Imbue an item
                  </h3>
                  <Badge variant="outline">
                    {capitalizeFirstLetter(userCraftingRank)} rank: up to{" "}
                    {maxCrystalsPerItem} per item
                  </Badge>
                </div>
                {userItems ? (
                  <ImbueSteps
                    // At a rank without imbuing the notice says it for every item at once.
                    items={maxCrystalsPerItem > 0 ? imbueOptions : []}
                    chosen={chosenOption}
                    crystals={crystalOptions}
                    notice={imbueNotice}
                    onChoose={setChosenItemId}
                    onImbue={(crystalUserItemId, opener) => {
                      returnFocusRef.current = opener;
                      setChosenCrystalId(crystalUserItemId);
                    }}
                  />
                ) : (
                  <p role="status" className="text-muted-foreground text-sm">
                    {hasInventoryError ? "Inventory unavailable" : "Loading inventory"}
                  </p>
                )}
                {chosenOption && chosenCrystal && !imbueNotice && (
                  <Modal
                    title="Imbue Item"
                    proceed_label="Imbue Item"
                    proceed_loading_label="Imbuing"
                    isOpen
                    setIsOpen={(open) => {
                      if (!open) setChosenCrystalId(undefined);
                    }}
                    returnFocusRef={returnFocusRef}
                    guardsSecondPress
                    className="md:max-w-lg"
                    // The rows reach this far past their column.
                    bodyClassName="-mx-[8px] px-[8px]"
                    isLoading={imbueFlight.isPending}
                    keepOpenOnAccept
                    onAccept={() => void handleImbueItem()}
                  >
                    <ItemRow item={chosenOption.userItem.item} artClassName={LARGE_ART}>
                      {chosenOption.imbuements.length > 0 && (
                        <span className="text-muted-foreground">
                          Already has{" "}
                          {formatConjunctionList(
                            chosenOption.imbuements.map(({ item }) => item.name),
                          )}
                        </span>
                      )}
                    </ItemRow>
                    <ItemRow item={chosenCrystal.item} artClassName={LARGE_ART}>
                      {effectRows(
                        chosenCrystal.item.effects,
                        chosenOption.userItem.level,
                        chosenOption.userItem.item,
                      ).map((row) => {
                        const { title, text } = effectText(
                          row,
                          getPreferredDamageElement(userData),
                        );
                        return (
                          <span key={row.key} className="text-muted-foreground">
                            <b className="text-foreground">{title}</b>
                            {text && `: ${text}`}
                          </span>
                        );
                      })}
                    </ItemRow>
                    <p className="text-muted-foreground text-sm">
                      This permanently adds the effects of {chosenCrystal.item.name} to
                      your {chosenOption.userItem.item.name} and uses up the crystal. It
                      takes {crystalMinutes} minutes, and nothing else can be imbued
                      meanwhile.
                    </p>
                  </Modal>
                )}
              </section>
            )}

            {committedImbue && (
              <section ref={startedRef} aria-busy="true" className="space-y-2">
                <h3 tabIndex={-1} className={SECTION_HEADING}>
                  Imbuement Started
                </h3>
                <p
                  role="status"
                  aria-live="polite"
                  className="text-muted-foreground text-sm"
                >
                  {committedImbue.targetName} is being imbued with{" "}
                  {committedImbue.crystalName}. Updating your inventory…
                </p>
              </section>
            )}

            {imbuedItems.length > 0 && (
              <section aria-label="Manage imbuements" className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 ref={manageHeadingRef} tabIndex={-1} className={SECTION_HEADING}>
                    Manage imbuements
                  </h3>
                  <Badge variant="outline">
                    {imbuedItems.length} item{imbuedItems.length === 1 ? "" : "s"}
                  </Badge>
                </div>
                <ImbuedItems
                  items={imbuedItems}
                  pendingId={pendingRemoveImbuement?.userItemImbuementId}
                  onRemove={(userItem, imbuement, opener) => {
                    returnFocusRef.current = opener;
                    setRemoveImbuementTarget({
                      userItemId: userItem.id,
                      userItemImbuementId: imbuement.id,
                      targetName: userItem.item.name,
                      crystalName: imbuement.item.name,
                      returnsCrystal: !userItem.item.canBeImbued,
                    });
                  }}
                />
              </section>
            )}

            <Modal
              id="remove-imbuement-confirmation"
              title="Remove Imbuement"
              isOpen={removeImbuementTarget !== null}
              setIsOpen={(open) => {
                if (!open && !pendingRemoveImbuement) {
                  setRemoveImbuementTarget(null);
                }
              }}
              proceed_label="Remove"
              proceed_loading_label="Removing"
              tone="destructive"
              returnFocusRef={returnFocusRef}
              guardsSecondPress
              isLoading={removeImbuementFlight.isPending}
              keepOpenOnAccept
              onAccept={() => void handleRemoveImbuement()}
            >
              {removeImbuementTarget && (
                <div className="space-y-3">
                  <p>
                    Remove the <strong>{removeImbuementTarget.crystalName}</strong>{" "}
                    imbuement from <strong>{removeImbuementTarget.targetName}</strong>?
                  </p>
                  {removeImbuementTarget.returnsCrystal ? (
                    <p className="text-muted-foreground text-sm">
                      Imbuing is disabled on this item, so the crystal will be returned
                      to your inventory.
                    </p>
                  ) : (
                    <p className="text-destructive text-sm font-medium dark:text-red-400">
                      This cannot be undone. The crystal will be destroyed and will not
                      be returned to your inventory.
                    </p>
                  )}
                  {pendingRemoveImbuement && (
                    <p role="status" aria-live="polite" className="text-sm">
                      Removing
                    </p>
                  )}
                </div>
              )}
            </Modal>
          </div>
        </Accordion>

        <Accordion
          title="Repair Items"
          icon={Wrench}
          selectedTitle={openRepair}
          unselectedSubtitle={repairStatus ?? `Items needing repair: ${count}`}
          onClick={setOpenRepair}
          collapsible
        >
          <div className="space-y-3 py-3">
            {count > 0 ? (
              <>
                {statusNotice && (
                  <p className="text-muted-foreground">{statusNotice}</p>
                )}
                <p className="text-muted-foreground text-sm">
                  Total repair cost: {totalCost.toLocaleString()} ryo.
                  {!canAffordRepair &&
                    ` You have ${userData.money.toLocaleString()} ryo.`}
                </p>
                <RepairList
                  items={itemsNeedingRepair.map((userItem) => ({
                    userItem,
                    imbuements: shownImbuements(userItem),
                  }))}
                  money={userData.money}
                  isBusy={isRepairPending}
                  isBlocked={!!statusNotice}
                  pendingId={
                    repairItem.isPending ? repairItem.variables?.userItemId : undefined
                  }
                  onRepair={(userItemId) => repairItem.mutate({ userItemId })}
                />
              </>
            ) : (
              <p className="text-muted-foreground text-sm">{repairStatus}</p>
            )}
            {unreachableNote && (
              <p className="text-muted-foreground text-sm">{unreachableNote}</p>
            )}
          </div>
        </Accordion>

        <CraftingInfoCard />
      </div>
    </ContentBox>
  );

  return (
    <>
      {actionFeedback.feedback && <FeedbackAlert feedback={actionFeedback.feedback} />}
      {renderHeader(repairAllAction)}
      {(craftService || imbuingService) && (
        <div className="space-y-1 rounded border px-3 py-2 text-sm">
          <strong>Active service requests</strong>
          {[
            { service: craftService, slot: "Crafting slot" },
            {
              service: imbuingService,
              // An imbuing receipt can also hold the crafting slot until it expires.
              slot:
                isCraftSlotServing && !craftService
                  ? "Crafting and imbuing slots"
                  : "Imbuing slot",
            },
          ].map(
            ({ service, slot }) =>
              service?.finishesAt && (
                <div
                  key={service.id}
                  className="flex items-center justify-between gap-2"
                >
                  <span className="min-w-0 break-words">
                    {slot} · {service.service === "IMBUE" && "Adding crystal to "}
                    {service.service === "DISIMBUE" && "Removing crystal from "}
                    {service.itemName}
                  </span>
                  <Countdown
                    className="shrink-0 tabular-nums"
                    targetDate={service.finishesAt}
                    timeDiff={timeDiff}
                    format={(ms) => formatExactLength(Math.ceil(ms / 1000))}
                    onEndShow="Ready"
                  />
                </div>
              ),
          )}
        </div>
      )}
      {craftingPanel}
    </>
  );
}

/** How often the reasons that end by themselves are checked again. */
const NOTICE_CLOCK_MS = 5_000;

/** Headings of the Imbue panel, which take the focus after an action. */
const SECTION_HEADING = "text-lg font-bold outline-none";

/** Crafting rank experience ranges, rarity times and the crafting rules. */
const CraftingInfoCard = () => (
  <Card>
    <CardHeader>
      <CardTitle className="flex items-center gap-2">
        <Info className="h-5 w-5" />
        Crafting Information
      </CardTitle>
    </CardHeader>
    <CardContent>
      <div className="space-y-4">
        <div>
          <div className="grid grid-cols-1 gap-4 text-sm md:grid-cols-2">
            {CRAFTING_RANKS.map((rank, index) => {
              const nextRank = CRAFTING_RANKS[index + 1];
              const minExp = CRAFTING_REQUIRED_EXP[rank].toLocaleString();
              return (
                <div key={rank}>
                  <Badge variant="outline" className="mb-2">
                    {capitalizeFirstLetter(rank)} (
                    {nextRank
                      ? `${minExp}-${(CRAFTING_REQUIRED_EXP[nextRank] - 1).toLocaleString()}`
                      : `${minExp}+`}{" "}
                    exp)
                  </Badge>
                  <ul className="space-y-1 text-muted-foreground">
                    {Object.entries(CRAFTING_TIMES_MINS[rank])
                      .filter(([, minutes]) => minutes > 0)
                      .map(([rarity, minutes]) => (
                        <li key={rarity}>
                          • {capitalizeFirstLetter(rarity)}: {minutes} minutes
                        </li>
                      ))}
                  </ul>
                </div>
              );
            })}
          </div>
        </div>
        <div>
          <h4 className="mb-2 font-medium">How Crafting Works</h4>
          <ul className="space-y-1 text-muted-foreground text-sm">
            <li>• Items need crafting requirements set by administrators</li>
            <li>• One item crafts at a time; more can wait in your crafting queue</li>
            <li>
              • Crafting and imbuing have separate slots, also for service requests
            </li>
            <li>• Required materials are consumed when you start or queue a craft</li>
            <li>• Experience is gained when a craft starts, queued ones included</li>
            <li>• Higher ranks unlock new rarities and faster crafting times</li>
            <li>• Items are automatically finished when the timer expires</li>
          </ul>
        </div>
      </div>
    </CardContent>
  </Card>
);

/**
 * Damaged items a repair skips because of where they are: in storage, or reserved for an
 * auction or trade.
 */
const unreachableDamageNote = (userItems: UserItemWithRelations[] = []) => {
  const skipped = userItems.filter(
    (userItem) =>
      !needsInventoryRepair(userItem) &&
      needsInventoryRepair({ ...userItem, storedAtHome: false, isInAuction: false }),
  );
  const reserved = skipped.filter(({ isInAuction }) => isInAuction).length;
  const stored = skipped.length - reserved;
  const notes = [
    stored > 0 &&
      `${stored} damaged item${stored === 1 ? " is" : "s are"} in storage: take ${stored === 1 ? "it" : "them"} out to repair ${stored === 1 ? "it" : "them"}.`,
    reserved > 0 &&
      `${reserved} damaged item${reserved === 1 ? " is" : "s are"} reserved for an auction or trade and cannot be repaired now.`,
  ];
  return notes.filter(Boolean).join(" ");
};

type ImbuementRemoval = {
  userItemId: string;
  userItemImbuementId: string;
  targetName: string;
  crystalName: string;
  returnsCrystal: boolean;
};
