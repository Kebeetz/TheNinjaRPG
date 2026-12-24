"use client";

import { BarChartBig, Loader2, OctagonX, Star } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  RANKED_LOADOUT_MAX_CONSUMABLES,
  RANKED_LOADOUT_MAX_INCREASECOST_ITEMS,
  RANKED_LOADOUT_MAX_JUTSUS,
  RANKED_LOADOUT_MAX_POISON_ITEMS,
  RANKED_LOADOUT_MAX_WEAPONS,
} from "@/drizzle/constants";
import type { Item, Jutsu, UserItem } from "@/drizzle/schema";
import { useMutationFeedback } from "@/hooks/useMutationFeedback";
import { useSingleFlight } from "@/hooks/useSingleFlight";
import BanInfo from "@/layout/BanInfo";
import { ActionSelector } from "@/layout/CombatActions";
import ContentBox from "@/layout/ContentBox";
import { FeedbackAlert } from "@/layout/FeedbackAlert";
import ItemWithEffects from "@/layout/ItemWithEffects";
import { MAIN_ACTION } from "@/layout/items/controls";
import { PackDetails } from "@/layout/items/GoodDetails";
import { ItemDetails, ItemHeading } from "@/layout/items/ItemDetails";
import { ItemEffects } from "@/layout/items/ItemRow";
import { ItemTile, TILE_GRID } from "@/layout/items/ItemTile";
import JutsuFiltering, { getFilter, useFiltering } from "@/layout/JutsuFiltering";
import Link from "@/layout/Link";
import Loader from "@/layout/Loader";
import Modal from "@/layout/Modal";
import { QueryError } from "@/layout/QueryError";
import { showsItemLevelBadge } from "@/libs/item";
import { asUserItem, itemKindWord, shownEffectRows } from "@/libs/itemStats";
import {
  buildJutsuEquipCaps,
  getJutsuCapFlags,
  getJutsuCategoryDef,
} from "@/libs/jutsu";
import { isKessenPackId } from "@/libs/kessen/packs";
import {
  isRankedSelectableJutsu,
  validateItemLoadout,
  validateJutsuLoadout,
} from "@/libs/ranked_pvp";
import { showRetryableErrorToast } from "@/libs/retryableToast";
import { cn } from "@/libs/shadui";
import { showMutationToast } from "@/libs/toast";
import { useRequireInVillage } from "@/utils/UserContext";
import type { RankedLoadoutSchema } from "@/validators/pvpRank";

type RankedLoadoutSaveKind =
  | "unequip-all"
  | "favorite-jutsu"
  | "favorite-weapon"
  | "favorite-consumable"
  | "equip-jutsu"
  | "equip-weapon"
  | "equip-consumable";

interface RankedLoadoutSaveSnapshot {
  userId: string;
  loadoutId: string;
  kind: RankedLoadoutSaveKind;
  targetId: string | null;
  loadout: RankedLoadoutSchema;
}

/**
 * Component for selecting a ranked loadout
 * @returns The ranked loadout selector component
 */
export const RankedLoadoutSelector: React.FC = () => {
  const actionFeedback = useMutationFeedback();
  const limitsQuery = api.misc.getJutsuEquipLimits.useQuery();
  const caps = buildJutsuEquipCaps(limitsQuery.data ?? [], "ranked");
  const utils = api.useUtils();

  // Two-level filtering for jutsu
  const state = useFiltering();
  const [isOpen, setIsOpen] = useState<boolean>(false);
  const [selectedJutsu, setSelectedJutsu] = useState<Jutsu | undefined>(undefined);
  const [selectedItem, setSelectedItem] = useState<Item | undefined>(undefined);
  const [isItemModalOpen, setIsItemModalOpen] = useState<boolean>(false);

  // The opened tile, which takes the focus back when its details close.
  const itemTileRef = useRef<HTMLButtonElement>(null);
  const itemListsRef = useRef<HTMLDivElement>(null);

  // Ensure user is in village
  const { userData, access } = useRequireInVillage("/battlearena");

  // Track which tab is active
  const [activeTab, setActiveTab] = useState<"weapons" | "consumables" | "jutsu">(
    "weapons",
  );

  const weaponsQuery = api.item.getAll.useQuery(
    { itemType: "WEAPON", ...RANKED_SHOP_ITEMS },
    {
      enabled: activeTab === "weapons",
    },
  );
  const weapons = weaponsQuery.data;

  const consumablesQuery = api.item.getAll.useQuery(
    { itemType: "CONSUMABLE", ...RANKED_SHOP_ITEMS },
    {
      enabled: activeTab === "consumables",
    },
  );
  const consumables = consumablesQuery.data;

  const {
    data: allJutsu,
    isFetching: isLoadingJutsu,
    fetchNextPage,
    hasNextPage,
  } = api.jutsu.getAll.useInfiniteQuery(
    { limit: 100, hideAi: true, ...getFilter(state) },
    {
      getNextPageParam: (lastPage) => lastPage.nextCursor,
      // Only fetch jutsu when the user actually opens the jutsu tab
      enabled: !!userData && activeTab === "jutsu",
    },
  );

  // Ranked battles use the level and upgrades of the player's own copy of an item.
  const inventoryQuery = api.item.getUserItems.useQuery(undefined, {
    enabled: !!userData && activeTab !== "jutsu",
  });
  const carried = inventoryQuery.data;

  const loadoutQuery = api.pvpRank.getRankedLoadout.useQuery();
  const rankedLoadout = loadoutQuery.data;

  // All seven controls replace the same JSON document, so they share one editor-scoped lock.
  const updateLoadout = api.pvpRank.updateRankedLoadout.useMutation({
    meta: { handlesTransportError: true },
  });
  const saveFlight = useSingleFlight<RankedLoadoutSaveSnapshot>();
  const pendingSave = saveFlight.pending;
  const isSaving = saveFlight.isPending;

  const saveLoadout = async (
    loadout: RankedLoadoutSchema,
    kind: RankedLoadoutSaveKind,
    targetId: string | null,
  ) => {
    if (!rankedLoadout || !userData) return false;

    const snapshot: RankedLoadoutSaveSnapshot = {
      userId: userData.userId,
      loadoutId: rankedLoadout.id,
      kind,
      targetId,
      loadout,
    };

    const saved = await saveFlight.run(snapshot, async () => {
      try {
        const result = await updateLoadout.mutateAsync({
          ...snapshot.loadout,
        });
        if (!saveFlight.owns(snapshot)) return false;

        if (!result.success) {
          showMutationToast(result);
          return false;
        }
        showMutationToast(result, { hideSuccess: true });

        if (kind === "equip-weapon" || kind === "equip-consumable") {
          setIsItemModalOpen(false);
          setSelectedItem((current) =>
            current?.id === targetId ? undefined : current,
          );
        } else if (kind === "equip-jutsu") {
          setIsOpen(false);
          setSelectedJutsu((current) =>
            current?.id === targetId ? undefined : current,
          );
        }
        void utils.pvpRank.getRankedLoadout.invalidate();
        return true;
      } catch (error) {
        showRetryableErrorToast(
          error,
          "Could not save the ranked loadout. Check your connection and retry.",
        );
        return false;
      }
    });
    return saved ?? false;
  };

  // Ignore a late response if the authenticated user or selected loadout changes underneath it.
  useEffect(() => {
    const pending = saveFlight.current();
    if (
      pending &&
      (pending.userId !== userData?.userId || pending.loadoutId !== rankedLoadout?.id)
    ) {
      saveFlight.release();
    }
  }, [rankedLoadout?.id, userData?.userId]);

  // Equipping moves an item to the other list, where a new tile takes over the focus of the
  // removed one. The page stays where it is, so several items can be picked in a row.
  useEffect(() => {
    const tile = itemTileRef.current;
    if (!tile || tile.isConnected) return;
    const tiles =
      itemListsRef.current?.querySelectorAll<HTMLButtonElement>("button[data-item-id]");
    itemTileRef.current =
      [...(tiles ?? [])].find(
        ({ dataset }) => dataset.itemId === tile.dataset.itemId,
      ) ?? null;
    if (document.activeElement === document.body)
      itemTileRef.current?.focus({ preventScroll: true });
  }, [rankedLoadout]);

  // Auto-paginate when the jutsu tab is active
  useEffect(() => {
    if (activeTab === "jutsu" && hasNextPage) {
      void fetchNextPage();
    }
  }, [activeTab, hasNextPage, fetchNextPage]);

  // Get number of equipped jutsus, weapons and items
  const loadoutJutsus = rankedLoadout?.loadout.jutsuIds ?? [];
  const loadoutWeapons = rankedLoadout?.loadout.weaponIds ?? [];
  const loadoutConsumables = rankedLoadout?.loadout.consumableIds ?? [];

  // Get favorite arrays
  const favoriteJutsus = rankedLoadout?.loadout.favoriteJutsuIds ?? [];
  const favoriteWeapons = rankedLoadout?.loadout.favoriteWeaponIds ?? [];
  const favoriteConsumables = rankedLoadout?.loadout.favoriteConsumableIds ?? [];

  const handleUnequipAll = () => {
    if (!rankedLoadout || saveFlight.current()) return;
    void saveLoadout(
      {
        ...rankedLoadout.loadout,
        jutsuIds: [],
        weaponIds: [],
        consumableIds: [],
      },
      "unequip-all",
      null,
    );
  };

  // Process data with favorite sorting. Restricted items/jutsu are hidden unless
  // already equipped so players can unequip them before queueing.
  const filteredWeapons =
    weapons?.data.filter((weapon) => isRankedItemShown(weapon, loadoutWeapons)) || [];
  const filteredConsumables =
    consumables?.data.filter((consumable) =>
      isRankedItemShown(consumable, loadoutConsumables),
    ) || [];
  const flatJutsu = allJutsu?.pages.flatMap((page) => page.data) ?? [];
  const equippedItems = rankedLoadout
    ? [...rankedLoadout.loadout.weaponIds, ...rankedLoadout.loadout.consumableIds]
    : [];

  // Sort items with equipped first, then favorites, then normal ordering
  const sortedWeapons = filteredWeapons.sort(
    equippedThenFavorite(loadoutWeapons, favoriteWeapons),
  );
  const sortedConsumables = filteredConsumables.sort(
    equippedThenFavorite(loadoutConsumables, favoriteConsumables),
  );

  const processedJutsu = flatJutsu
    .map((jutsu) => ({
      ...jutsu,
      highlight: loadoutJutsus.includes(jutsu.id),
      isFavorite: favoriteJutsus.includes(jutsu.id),
    }))
    // Only NORMAL, non-summon jutsu; updateRankedLoadout enforces the same rule
    .filter(isRankedSelectableJutsu)
    // Skill-gated / PVE-only / village jutsu stay visible only when already equipped
    .filter((jutsu) => !jutsu.requiredSkillId || loadoutJutsus.includes(jutsu.id))
    .filter(
      (jutsu) => jutsu.battleUsageType !== "PVE" || loadoutJutsus.includes(jutsu.id),
    )
    .filter((jutsu) => !jutsu.villageId || loadoutJutsus.includes(jutsu.id))
    .sort(equippedThenFavorite(loadoutJutsus, favoriteJutsus, true));

  // Handle favorite toggling
  const handleToggleFavorite = (kind: keyof typeof FAVORITE_FIELDS, id: string) => {
    if (!rankedLoadout || saveFlight.current()) return;
    const field = FAVORITE_FIELDS[kind];
    void saveLoadout(
      {
        ...rankedLoadout.loadout,
        [field]: toggleId(rankedLoadout.loadout[field] ?? [], id),
      },
      kind,
      id,
    );
  };

  // Handle jutsu equipping
  const handleToggleJutsu = (jutsu: Jutsu) => {
    actionFeedback.clear();
    if (!rankedLoadout || saveFlight.current()) return;
    const alreadyEquipped = loadoutJutsus.includes(jutsu.id);

    // If equipping (not unequipping), check limits
    if (!alreadyEquipped) {
      if (limitsQuery.data === undefined) return;
      const newJutsuLoadout = processedJutsu.filter((j) =>
        [...loadoutJutsus, jutsu.id].includes(j.id),
      );
      const jutsuCheck = validateJutsuLoadout(newJutsuLoadout, caps);
      if (!jutsuCheck.check) {
        actionFeedback.report({
          success: false,
          message: jutsuCheck.message,
        });
        return;
      }
    }

    void saveLoadout(
      {
        ...rankedLoadout.loadout,
        jutsuIds: toggleId(loadoutJutsus, jutsu.id),
      },
      "equip-jutsu",
      jutsu.id,
    );
  };

  /** Validate new item in terms of loadout constraints */
  const validateNewItemLoadout = (newItem: Item) => {
    actionFeedback.clear();
    const newItemLoadout = [...filteredWeapons, ...filteredConsumables].filter((item) =>
      [...loadoutWeapons, ...loadoutConsumables, newItem.id].includes(item.id),
    );
    const itemCheck = validateItemLoadout(newItemLoadout);
    if (!itemCheck.check) {
      actionFeedback.report({
        success: false,
        message: itemCheck.message,
      });
      return false;
    }
    return true;
  };

  const handleToggleWeapon = (weapon: Item) => {
    if (!rankedLoadout || saveFlight.current()) return;
    const alreadyEquipped = loadoutWeapons.includes(weapon.id);

    // If equipping (not unequipping), check limits
    if (!alreadyEquipped) {
      const check = validateNewItemLoadout(weapon);
      if (!check) return;
    }

    void saveLoadout(
      {
        ...rankedLoadout.loadout,
        weaponIds: toggleId(loadoutWeapons, weapon.id),
      },
      "equip-weapon",
      weapon.id,
    );
  };

  const handleToggleConsumable = (consumable: Item) => {
    if (!rankedLoadout || saveFlight.current()) return;
    const alreadyEquipped = loadoutConsumables.includes(consumable.id);

    // If equipping (not unequipping), check limits
    if (!alreadyEquipped) {
      const check = validateNewItemLoadout(consumable);
      if (!check) return;
    }

    void saveLoadout(
      {
        ...rankedLoadout.loadout,
        consumableIds: toggleId(loadoutConsumables, consumable.id),
      },
      "equip-consumable",
      consumable.id,
    );
  };

  const itemListProps = {
    carried: carried ?? [],
    onOpen: (item: Item, tile: HTMLButtonElement) => {
      if (saveFlight.current()) return;
      itemTileRef.current = tile;
      setSelectedItem(item);
      actionFeedback.clear();
      setIsItemModalOpen(true);
    },
  };
  const selectedCopy = selectedItem && rankedCopy(selectedItem.id, carried ?? []);
  const isSelectedFavorite =
    !!selectedItem &&
    [...favoriteWeapons, ...favoriteConsumables].includes(selectedItem.id);

  // Item tiles need the loadout, and the player's own copies for their amounts. When only the
  // copies cannot be read the loadout stays editable, and a notice explains the amounts.
  // Without data, isFetched means the read failed; it persists while the read is retried.
  const canShowItems = !!rankedLoadout && inventoryQuery.isFetched;
  const itemsNotice = !rankedLoadout ? (
    loadoutQuery.isFetched ? (
      <QueryError
        layout="panel"
        className="mt-3"
        message="Could not load your ranked loadout."
        isRetrying={loadoutQuery.isFetching}
        onRetry={() => void loadoutQuery.refetch()}
      />
    ) : (
      <Loader explanation="Loading ranked loadout" />
    )
  ) : carried ? null : inventoryQuery.isFetched ? (
    <QueryError
      layout="panel"
      className="mt-3"
      message="Could not load the items you own. The amounts shown are for level 1."
      isRetrying={inventoryQuery.isFetching}
      onRetry={() => void inventoryQuery.refetch()}
    />
  ) : (
    <Loader explanation="Loading the items you own" />
  );

  // Guards
  if (!access) return <Loader explanation="Accessing Ranked PvP" />;
  if (!userData) return <Loader explanation="Loading user" />;
  if (userData?.isBanned) return <BanInfo />;

  return (
    <>
      {!isItemModalOpen && !isOpen && actionFeedback.feedback && (
        <FeedbackAlert feedback={actionFeedback.feedback} />
      )}
      <div aria-busy={isSaving}>
        {pendingSave && (
          <div
            className="mb-3 flex items-center justify-center gap-2 rounded-lg border border-blue-400/50 bg-blue-950/40 px-3 py-2 text-sm text-blue-100"
            role="status"
            aria-live="polite"
          >
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            Saving
          </div>
        )}
        <div
          ref={itemListsRef}
          className={isSaving ? "pointer-events-none opacity-60" : undefined}
        >
          <ContentBox
            title="Ranked Loadout"
            subtitle={`Select up to ${RANKED_LOADOUT_MAX_WEAPONS} weapons, ${RANKED_LOADOUT_MAX_CONSUMABLES} consumables and ${RANKED_LOADOUT_MAX_JUTSUS} jutsu`}
            initialBreak={true}
            topRightContent={
              activeTab === "jutsu" && !isOpen ? (
                <div className="flex flex-row items-center gap-2">
                  <JutsuFiltering state={state} disabled={isSaving} />
                </div>
              ) : undefined
            }
            bottomRightContent={
              activeTab === "jutsu" ? (
                <Button onClick={() => handleUnequipAll()} disabled={isSaving}>
                  {pendingSave?.kind === "unequip-all" ? (
                    <Loader2 className="mr-2 h-6 w-6 animate-spin" />
                  ) : (
                    <OctagonX className="mr-2 h-6 w-6" />
                  )}
                  {pendingSave?.kind === "unequip-all" ? "Saving" : "Unequip All"}
                </Button>
              ) : undefined
            }
          >
            <Tabs
              value={activeTab}
              onValueChange={(val) =>
                setActiveTab(val as "weapons" | "consumables" | "jutsu")
              }
              className="w-full"
            >
              <TabsList className="grid w-full grid-cols-3">
                <TabsTrigger value="weapons" disabled={isSaving}>
                  Weapons
                </TabsTrigger>
                <TabsTrigger value="consumables" disabled={isSaving}>
                  Consumables
                </TabsTrigger>
                <TabsTrigger value="jutsu" disabled={isSaving}>
                  Jutsu
                </TabsTrigger>
              </TabsList>

              {/* Weapons */}
              <TabsContent value="weapons">
                {weaponsQuery.isFetching && <Loader explanation="Loading Weapons" />}
                {!weapons && weaponsQuery.isFetched && (
                  <QueryError
                    layout="panel"
                    className="mt-3"
                    message="Could not load the weapons."
                    isRetrying={weaponsQuery.isFetching}
                    onRetry={() => void weaponsQuery.refetch()}
                  />
                )}
                {weapons && itemsNotice}
                {weapons && canShowItems && (
                  <RankedItems
                    {...itemListProps}
                    heading="Weapons"
                    items={sortedWeapons}
                    equippedIds={loadoutWeapons}
                    favoriteIds={favoriteWeapons}
                    max={RANKED_LOADOUT_MAX_WEAPONS}
                  />
                )}
              </TabsContent>

              {/* Consumables */}
              <TabsContent value="consumables">
                {consumablesQuery.isFetching && (
                  <Loader explanation="Loading Consumables" />
                )}
                {!consumables && consumablesQuery.isFetched && (
                  <QueryError
                    layout="panel"
                    className="mt-3"
                    message="Could not load the consumables."
                    isRetrying={consumablesQuery.isFetching}
                    onRetry={() => void consumablesQuery.refetch()}
                  />
                )}
                {consumables && itemsNotice}
                {consumables && canShowItems && (
                  <RankedItems
                    {...itemListProps}
                    heading="Consumables"
                    items={sortedConsumables}
                    equippedIds={loadoutConsumables}
                    favoriteIds={favoriteConsumables}
                    max={RANKED_LOADOUT_MAX_CONSUMABLES}
                  />
                )}
              </TabsContent>

              {/* Jutsu */}
              <TabsContent value="jutsu">
                {isLoadingJutsu && <Loader explanation="Loading Jutsu" />}
                <ActionSelector
                  items={processedJutsu}
                  showBgColor={false}
                  showLabels={true}
                  onClick={(id) => {
                    if (saveFlight.current()) return;
                    setSelectedJutsu(processedJutsu?.find((jutsu) => jutsu.id === id));
                    actionFeedback.clear();
                    setIsOpen(true);
                  }}
                  isLoading={isLoadingJutsu}
                  emptyText="No jutsu match the current filters."
                />
              </TabsContent>
            </Tabs>
          </ContentBox>
        </div>
      </div>

      {/* Item Modal */}
      {isItemModalOpen && selectedItem && (
        <Modal
          title="Item details"
          titleLabel={`Item details: ${selectedItem.name}`}
          guardsSecondPress
          isOpen={isItemModalOpen}
          setIsOpen={setIsItemModalOpen}
          isLoading={isSaving}
          keepOpenOnAccept={true}
          returnFocusRef={itemTileRef}
          proceed_label={equippedItems.includes(selectedItem.id) ? "Unequip" : "Equip"}
          proceed_loading_label="Saving"
          onAccept={() => {
            if (selectedItem.itemType === "WEAPON") {
              handleToggleWeapon(selectedItem);
            } else {
              handleToggleConsumable(selectedItem);
            }
          }}
        >
          <div className="flex flex-col gap-[14px]">
            <ItemHeading
              item={selectedItem}
              level={carried && (selectedCopy?.level ?? 1)}
              titleAs="h3"
            />
            {actionFeedback.feedback && (
              <FeedbackAlert feedback={actionFeedback.feedback} />
            )}
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                className={MAIN_ACTION}
                disabled={isSaving}
                onClick={() =>
                  handleToggleFavorite(
                    selectedItem.itemType === "WEAPON"
                      ? "favorite-weapon"
                      : "favorite-consumable",
                    selectedItem.id,
                  )
                }
              >
                {pendingSave?.targetId === selectedItem.id &&
                (pendingSave.kind === "favorite-weapon" ||
                  pendingSave.kind === "favorite-consumable") ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                    Saving
                  </>
                ) : (
                  <>
                    <Star
                      className={cn(
                        "h-4 w-4",
                        isSelectedFavorite
                          ? "fill-amber-400 text-amber-600"
                          : "text-muted-foreground",
                      )}
                      aria-hidden
                    />
                    {isSelectedFavorite ? "Unfavorite" : "Favorite"}
                  </>
                )}
              </Button>
              <Button variant="outline" className={MAIN_ACTION} asChild>
                <Link href={`/manual/item/statistics/${selectedItem.id}`}>
                  <BarChartBig className="h-4 w-4" aria-hidden />
                  Statistics
                </Link>
              </Button>
            </div>
            {!equippedItems.includes(selectedItem.id) &&
              rankedLimitNotes(selectedItem).map((note) => (
                <p key={note} className="text-muted-foreground text-[1.083rem]/[1.31]">
                  {note}
                </p>
              ))}
            <ItemDetails
              item={selectedItem}
              owned={selectedCopy}
              facts={
                isKessenPackId(selectedItem.id) && <PackDetails item={selectedItem} />
              }
            />
          </div>
        </Modal>
      )}

      {/* Jutsu Modal */}
      {isOpen && selectedJutsu && (
        <Modal
          title={selectedJutsu.name}
          isOpen={isOpen}
          setIsOpen={setIsOpen}
          isLoading={isSaving}
          keepOpenOnAccept={true}
          proceed_label={loadoutJutsus.includes(selectedJutsu.id) ? "Unequip" : "Equip"}
          proceedDisabled={
            !loadoutJutsus.includes(selectedJutsu.id) && limitsQuery.data === undefined
          }
          proceed_loading_label="Saving"
          onAccept={() => {
            handleToggleJutsu(selectedJutsu);
          }}
        >
          <div className="flex flex-col gap-4">
            {actionFeedback.feedback && (
              <FeedbackAlert feedback={actionFeedback.feedback} />
            )}
            <ItemWithEffects item={selectedJutsu} showStatistic="jutsu" />
            {limitsQuery.data === undefined &&
              (limitsQuery.isError ? (
                <div role="alert" className="text-sm">
                  <p>Could not load jutsu limits.</p>
                  <Button
                    variant="outline"
                    disabled={limitsQuery.isFetching}
                    onClick={() => void limitsQuery.refetch()}
                  >
                    Try again
                  </Button>
                </div>
              ) : (
                <p role="status" className="text-muted-foreground text-sm">
                  Loading jutsu limits
                </p>
              ))}
            <div className="flex gap-2">
              <Button
                variant="outline"
                disabled={isSaving}
                onClick={() => handleToggleFavorite("favorite-jutsu", selectedJutsu.id)}
                className="flex items-center gap-2"
              >
                {pendingSave?.kind === "favorite-jutsu" &&
                pendingSave.targetId === selectedJutsu.id ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Saving
                  </>
                ) : (
                  <>
                    <Star
                      className={`h-4 w-4 ${favoriteJutsus.includes(selectedJutsu.id) ? "fill-yellow-400 text-yellow-400" : "text-gray-400"}`}
                    />
                    {favoriteJutsus.includes(selectedJutsu.id)
                      ? "Unfavorite"
                      : "Favorite"}
                  </>
                )}
              </Button>
            </div>
            {!loadoutJutsus.includes(selectedJutsu.id) &&
              caps.map((cap) => {
                const key = cap.key;
                const flags = getJutsuCapFlags(selectedJutsu);
                if (!flags[key]) return null;

                const label = getJutsuCategoryDef(key).label;
                return (
                  <div key={key} className="text-muted-foreground text-sm">
                    <p>
                      ⚠️ This is a {label} jutsu. You can equip up to {cap.max} {label}{" "}
                      jutsu in ranked PvP.
                    </p>
                  </div>
                );
              })}
          </div>
        </Modal>
      )}
    </>
  );
};

/**
 * One tab's items as named tiles: what the loadout holds, counted against its limit, then
 * everything else on offer. A tile shows what the item does first and opens its details.
 */
const RankedItems = ({
  heading,
  items,
  equippedIds,
  favoriteIds,
  max,
  carried,
  onOpen,
}: {
  heading: string;
  items: Item[];
  equippedIds: string[];
  favoriteIds: string[];
  max: number;
  carried: CarriedItem[];
  onOpen: (item: Item, tile: HTMLButtonElement) => void;
}) => {
  const id = useId();
  const equipped = items.filter((item) => equippedIds.includes(item.id));
  const others = items.filter((item) => !equippedIds.includes(item.id));
  const tiles = (shown: Item[]) => (
    <ul className={TILE_GRID}>
      {shown.map((item) => {
        const copy = rankedCopy(item.id, carried);
        const effects = shownEffectRows(asUserItem(item, copy));
        return (
          <li key={item.id}>
            <ItemTile
              item={item}
              level={copy && showsItemLevelBadge(item) ? copy.level : undefined}
              isFavorite={favoriteIds.includes(item.id)}
              note={
                effects.length > 0 ? (
                  <ItemEffects rows={effects.slice(0, 1)} />
                ) : (
                  itemKindWord({ ...item, isPack: isKessenPackId(item.id) })
                )
              }
              onClick={(event) => onOpen(item, event.currentTarget)}
            />
          </li>
        );
      })}
    </ul>
  );
  return (
    <div className="@container flex flex-col gap-[16px] pt-[8px]">
      <section aria-labelledby={`${id}-equipped`} className="flex flex-col gap-[8px]">
        <div className="flex items-baseline justify-between gap-[8px]">
          <h3 id={`${id}-equipped`} className={GROUP_TITLE}>
            Equipped
          </h3>
          <span className="text-muted-foreground text-[1.083rem] tabular-nums">
            {equippedIds.length} of {max}
          </span>
        </div>
        {equipped.length > 0 && tiles(equipped)}
        {equippedIds.length === 0 && (
          <p className="text-muted-foreground text-[1.083rem]">
            Nothing equipped. Choose from the {heading.toLowerCase()} below.
          </p>
        )}
      </section>
      <section aria-labelledby={`${id}-others`} className="flex flex-col gap-[8px]">
        <h3 id={`${id}-others`} className={GROUP_TITLE}>
          {heading}
        </h3>
        {others.length > 0 ? (
          tiles(others)
        ) : (
          <p className="text-muted-foreground text-[1.083rem]">Nothing available</p>
        )}
      </section>
    </div>
  );
};

const GROUP_TITLE = "font-bold text-lg/[1.26]";

type CarriedItem = Pick<
  UserItem,
  | "itemId"
  | "level"
  | "experience"
  | "fortification"
  | "equipped"
  | "quantity"
  | "isInAuction"
  | "craftingFinishedAt"
>;

/**
 * Ranked battles take an item's level and upgrades from the player's own copy, the worn one
 * first and then the highest, as `initiateBattle` does; without one it fights at level 1.
 * Imbuements and wear stay out of them.
 */
const rankedCopy = (itemId: string, carried: CarriedItem[]) => {
  const [copy] = carried
    .filter(
      (owned) =>
        owned.itemId === itemId &&
        owned.quantity > 0 &&
        !owned.isInAuction &&
        (!owned.craftingFinishedAt || owned.craftingFinishedAt < new Date()),
    )
    .sort(
      (a, b) =>
        Number(b.equipped !== "NONE") - Number(a.equipped !== "NONE") ||
        b.level - a.level ||
        b.experience - a.experience,
    );
  if (!copy) return undefined;
  const { level, experience, fortification } = copy;
  return { level, experience, fortification };
};

/** Limits on single effects, told before the player tries to equip a second one. */
const rankedLimitNotes = ({ effects }: Pick<Item, "effects">) => [
  ...(effects.some(({ type }) => type === "poison")
    ? [
        `This item poisons. A ranked loadout can hold ${RANKED_LOADOUT_MAX_POISON_ITEMS} like it.`,
      ]
    : []),
  ...(effects.some(({ type }) => type === "increasepoolcost")
    ? [
        `This item raises pool costs. A ranked loadout can hold ${RANKED_LOADOUT_MAX_INCREASECOST_ITEMS} like it.`,
      ]
    : []),
];

/** Ranked battles draw from free shop items only. */
const RANKED_SHOP_ITEMS = {
  limit: 100,
  onlyInShop: true,
  eventItems: false,
  minRepsCost: 0,
  maxSeichiSilverCost: 0,
};

/** Loadout field behind each favorite save. */
const FAVORITE_FIELDS = {
  "favorite-jutsu": "favoriteJutsuIds",
  "favorite-weapon": "favoriteWeaponIds",
  "favorite-consumable": "favoriteConsumableIds",
} as const;

/** Add an id, or remove it when already present. */
const toggleId = (ids: string[], id: string) =>
  ids.includes(id) ? ids.filter((entry) => entry !== id) : [...ids, id];

/** Restricted items stay listed once equipped, so they can be taken off before queueing. */
const isRankedItemShown = (item: Item, equippedIds: string[]) =>
  item.repsCost === 0 &&
  (!item.requiredSkillId || equippedIds.includes(item.id)) &&
  (!item.bloodlineId || equippedIds.includes(item.id));

/** Order equipped entries first, then favorites; other ties keep their incoming order. */
const equippedThenFavorite =
  (equippedIds: string[], favoriteIds: string[], keepLoadoutOrder = false) =>
  (a: { id: string }, b: { id: string }) => {
    const aIsEquipped = equippedIds.includes(a.id);
    const bIsEquipped = equippedIds.includes(b.id);
    if (aIsEquipped !== bIsEquipped) return aIsEquipped ? -1 : 1;
    if (keepLoadoutOrder && aIsEquipped) {
      return equippedIds.indexOf(a.id) - equippedIds.indexOf(b.id);
    }
    const aIsFavorite = favoriteIds.includes(a.id);
    const bIsFavorite = favoriteIds.includes(b.id);
    if (aIsFavorite !== bIsFavorite) return aIsFavorite ? -1 : 1;
    return 0;
  };
