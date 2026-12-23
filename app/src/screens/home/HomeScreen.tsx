"use client";

import {
  BadgeMinus,
  BadgePlus,
  Home,
  House,
  MinusCircle,
  PawPrint,
  Pencil,
  PlusCircle,
} from "lucide-react";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  HOME_DOWNGRADE_REFUND_PERCENT,
  HomeTypeDetails,
  IMG_HOME_KITCHEN,
  MAP_WAKE_ISLAND_SECTOR,
  PET_SANCTUARY_NAME,
} from "@/drizzle/constants";
import { useNavigationRouter } from "@/hooks/navigation";
import { useSleepToggle } from "@/hooks/sleep";
import { useMutationFeedback } from "@/hooks/useMutationFeedback";
import BanInfo from "@/layout/BanInfo";
import ContentBox from "@/layout/ContentBox";
import { FeedbackAlert } from "@/layout/FeedbackAlert";
import { HomeFurnitureList } from "@/layout/HomeFurnitureList";
import { type HomeDraft, HomeScene } from "@/layout/HomeScene";
import { HomeSharing } from "@/layout/HomeSharing";
import Image from "@/layout/Image";
import Link from "@/layout/Link";
import Loader from "@/layout/Loader";
import Modal from "@/layout/Modal";
import { SystemIntroBanner } from "@/layout/SystemIntroBanner";
import { canAttemptAwakeAction } from "@/libs/actionReadiness";
import { getHomeRooms } from "@/libs/homeProperty";
import { calcMaxHouseSpecialItems } from "@/libs/item";
import { showMutationToast } from "@/libs/toast";
import { useRequireInVillage } from "@/utils/UserContext";
import { getStrucBoost } from "@/utils/village";

/** Keep the residence's query-driven dialogs behind the same boundary as other deep links. */
export function HomeScreen() {
  return (
    <Suspense fallback={<Loader explanation="Loading home" />}>
      <Residence />
    </Suspense>
  );
}

// Load the farm and food menu only when their dialogs are opened.
const HomeFarm = dynamic(() => import("@/layout/OccupationFarming"), {
  loading: () => <Loader explanation="Loading farm" />,
});

const HomeKitchen = dynamic(() => import("@/layout/Kitchen"), {
  loading: () => <Loader explanation="Loading kitchen" />,
});

/** The player's home storage, a view of the Items page. */
const HOME_STORAGE_HREF = "/items?view=home";

/**
 * Residence hub for shared sleep actions and owner-only home management, with the player's
 * furniture. Everything else kept at home is stored and taken out on the Items page.
 */
function Residence() {
  const saveFeedback = useMutationFeedback();
  const { userData, sectorVillage, access, ownVillage } = useRequireInVillage("/home");
  const router = useNavigationRouter();
  const searchParams = useSearchParams();
  const isOwnerView = !!userData && access && ownVillage;

  // State
  const [isManagementOpen, setIsManagementOpen] = useState(false);
  const [isFarmOpen, setIsFarmOpen] = useState(false);
  const [isKitchenOpen, setIsKitchenOpen] = useState(false);
  const [isDecorating, setIsDecorating] = useState(false);
  const [furnitureError, setFurnitureError] = useState<string | null>(null);
  // Either a scene hotspot or a text control can open each dialog.
  const managementTriggerRef = useRef<HTMLButtonElement>(null);
  const farmTriggerRef = useRef<HTMLButtonElement>(null);
  const kitchenTriggerRef = useRef<HTMLButtonElement>(null);

  // The storage link leads to the Items page in place of this entry, so going back returns
  // to wherever the player came from. The kitchen link opens the owner-only kitchen and is
  // consumed so closing stays final.
  useEffect(() => {
    const panel = searchParams.get("panel");
    if (access && panel === "storage") {
      router.replace(HOME_STORAGE_HREF);
      return;
    }
    if (!isOwnerView || panel !== "kitchen") return;
    setIsKitchenOpen(true);
    const params = new URLSearchParams(searchParams.toString());
    params.delete("panel");
    const query = params.toString();
    router.replace(query ? `/home?${query}` : "/home", { scroll: false });
  }, [access, isOwnerView, router, searchParams]);

  // Guests use common navigation without fetching owner-only data; hooks stay unconditional.
  const {
    data: homeData,
    isLoading: isHomeLoading,
    isFetching: isHomeFetching,
    isError: isHomeError,
    refetch: userHomeRefetch,
  } = api.home.getUserHome.useQuery(undefined, {
    enabled: isOwnerView,
    staleTime: 0,
  });
  const {
    data: availableUpgrades,
    isLoading: isUpgradesLoading,
    isError: isUpgradesError,
    refetch: upgradesRefetch,
  } = api.home.getAvailableUpgrades.useQuery(undefined, {
    enabled: isOwnerView,
  });
  const {
    data: userItems,
    isLoading: isItemsLoading,
    isFetching: isItemsFetching,
    isError: isItemsError,
    refetch: userItemsRefetch,
  } = api.item.getUserItems.useQuery(undefined, {
    enabled: isOwnerView,
  });
  const pets = api.pets.getCollection.useQuery(undefined, {
    enabled: isOwnerView,
  });

  const missingFurnitureIds =
    isOwnerView && userItems
      ? (homeData?.furniture
          .filter((piece) => !userItems.some((owned) => owned.id === piece.id))
          .map((piece) => piece.id)
          .sort()
          .join(",") ?? "")
      : "";
  // Home and inventory queries can return different ownership snapshots. Refresh once for each
  // missing-ID set while keeping an incomplete response retryable; refetch cancellation also
  // replaces any in-flight stale inventory read.
  useEffect(() => {
    if (missingFurnitureIds) void userItemsRefetch();
  }, [missingFurnitureIds, userItemsRefetch]);

  // Mutations
  const { mutate: upgradeHome, isPending: isUpgrading } =
    api.home.upgradeHome.useMutation({
      onSuccess: (data) => {
        showMutationToast(data, { hideSuccess: true });
        if (data.success) {
          void userHomeRefetch();
          void upgradesRefetch();
          void userItemsRefetch();
        }
      },
    });

  const { toggleSleep, isTogglingSleep } = useSleepToggle();
  const saveFurniture = api.home.saveFurnitureLayout.useMutation({
    onSuccess: async (result) => {
      if (result.success) saveFeedback.report(result, "Saved");
      else showMutationToast(result, { hideSuccess: true, hideError: true });
      if (!result.success) {
        setFurnitureError(result.message);
        await userHomeRefetch();
        return;
      }
      // Keep the editor disabled until its saved layout, revision and storage are refreshed.
      await Promise.all([userHomeRefetch(), userItemsRefetch()]);
    },
  });
  /** Keep unsaved edits available on rejection and refresh the server revision for recovery. */
  const saveLayout = async (draft: HomeDraft) => {
    setFurnitureError(null);
    try {
      const result = await saveFurniture.mutateAsync(draft);
      return result.success;
    } catch (error) {
      setFurnitureError(
        error instanceof Error
          ? error.message
          : "Unable to save your layout. Try again.",
      );
      return false;
    }
  };

  if (!userData) return <Loader explanation="Loading userdata" />;
  if (!access) return <Loader explanation="Accessing Residence" />;
  if (userData.isBanned) return <BanInfo />;

  const boost = 1 + getStrucBoost("sleepRegenPerLvl", sectorVillage?.structures);

  const homeType = ownVillage ? (homeData?.homeType ?? userData.homeType) : "NONE";
  const homeName = HomeTypeDetails[homeType].name;
  const homeRegen = homeData ? homeData.regen : 0;
  const homeStorage = homeData ? homeData.storage : 0;
  // Furniture still being crafted is not the player's yet.
  const finishedItems = userItems?.filter(
    (useritem) =>
      !useritem.craftingFinishedAt || useritem.craftingFinishedAt < new Date(),
  );

  const maxHouseMaterials =
    userData && homeData ? calcMaxHouseSpecialItems(homeData.storage) : 0;
  const maxHouseCooking =
    userData && homeData ? calcMaxHouseSpecialItems(homeData.storage) : 0;

  // Filter upgrades and downgrades
  const upgrades = availableUpgrades?.filter((upgrade) => upgrade.isUpgrade) || [];
  const downgrades = availableUpgrades?.filter((upgrade) => !upgrade.isUpgrade) || [];
  const canDecorate =
    ownVillage &&
    userData.sector === userData.village?.sector &&
    !!homeData &&
    !isHomeError;

  const kitchenImage =
    homeData?.furniture.find((piece) => piece.action === "kitchen")?.image ??
    IMG_HOME_KITCHEN;

  return (
    <>
      {!isDecorating && !furnitureError && saveFeedback.feedback && (
        <FeedbackAlert feedback={saveFeedback.feedback} />
      )}
      <ContentBox
        padding={false}
        title={ownVillage ? "Your Home" : "Guest Residence"}
        subtitle={
          ownVillage
            ? `${homeName} · +${boost}% regen sleeping.`
            : "Rest during your visit. Your storage is in your own village."
        }
        defaultBackHref="/village"
        topRightContent={
          ownVillage && (
            <div className="flex gap-1 pb-1 pl-2">
              {canDecorate && (
                <Button
                  variant="outline"
                  size="icon"
                  className="h-11 w-11"
                  aria-label="Decorate"
                  hoverText="Decorate"
                  aria-pressed={isDecorating}
                  disabled={isHomeFetching || isDecorating}
                  onClick={() => setIsDecorating(true)}
                >
                  <Pencil className="h-4 w-4" aria-hidden />
                </Button>
              )}
              <Button
                variant="outline"
                size="icon"
                className="h-11 w-11"
                aria-label="Manage home"
                hoverText="Manage home"
                ref={managementTriggerRef}
                disabled={isDecorating}
                onClick={() => setIsManagementOpen(true)}
              >
                <House className="h-4 w-4" aria-hidden />
              </Button>
            </div>
          )
        }
      >
        <SystemIntroBanner system="kitchen" className="m-3" />
        {isHomeLoading ? (
          <Loader explanation="Loading your home" />
        ) : (
          <HomeScene
            homeType={homeType}
            biome={homeData?.biome}
            styles={homeData?.styles}
            isGuest={!ownVillage}
            sleepStatus={userData.status}
            isTogglingSleep={isTogglingSleep}
            onSleep={() => {
              if (userData.status === "AWAKE" || userData.status === "ASLEEP")
                toggleSleep(userData.status);
            }}
            layout={homeData?.layout}
            furniture={homeData?.furniture}
            revision={homeData?.furnitureRevision}
            canDecorate={canDecorate}
            isDecorating={isDecorating}
            onDecoratingChange={setIsDecorating}
            isSaving={saveFurniture.isPending}
            isRefreshingFurniture={isHomeFetching}
            furnitureError={furnitureError}
            onSave={saveLayout}
            onFarm={(trigger) => {
              farmTriggerRef.current = trigger;
              setIsFarmOpen(true);
            }}
            onStorage={() => router.push(HOME_STORAGE_HREF)}
            onKitchen={(trigger) => {
              kitchenTriggerRef.current = trigger;
              setIsKitchenOpen(true);
            }}
          />
        )}
        {isHomeError && (
          <div role="alert" className="p-3 text-center">
            Unable to load your home details.
            <Button variant="outline" onClick={() => void userHomeRefetch()}>
              Retry
            </Button>
          </div>
        )}
      </ContentBox>
      {ownVillage && homeData && !isDecorating && (
        <div className="mb-4">
          <HomeSharing
            isPublic={homeData.isPublic}
            revision={homeData.furnitureRevision}
            userId={userData.userId}
            onChanged={userHomeRefetch}
          />
        </div>
      )}
      {ownVillage && (
        <ContentBox
          title="Your companions"
          subtitle="Your pet collection at home"
          initialBreak
        >
          {pets.isPending ? (
            <Loader explanation="Loading your companions..." />
          ) : pets.error ? (
            <div role="alert" className="space-y-2">
              <p>{pets.error.message}</p>
              <Button variant="outline" onClick={() => void pets.refetch()}>
                Try again
              </Button>
            </div>
          ) : pets.data?.pets.length ? (
            <ul
              className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4"
              aria-label="Pet collection"
            >
              {pets.data.pets.map((pet) => (
                <li key={pet.id} className="min-w-0">
                  <Link
                    href={`/profile?tab=pet&petId=${encodeURIComponent(pet.id)}`}
                    className="flex h-full flex-col items-center gap-2 rounded-lg border p-3 text-center hover:bg-muted/40"
                  >
                    {pet.avatar ? (
                      <Image
                        src={pet.avatar}
                        alt={pet.name}
                        width={112}
                        height={112}
                        className="h-28 w-28 object-contain"
                      />
                    ) : (
                      <PawPrint
                        className="h-28 w-28 p-6 text-muted-foreground"
                        aria-hidden="true"
                      />
                    )}
                    <span className="w-full break-words font-semibold">{pet.name}</span>
                    {pet.id === pets.data.activePetId && (
                      <span className="text-muted-foreground text-sm">
                        Active companion
                      </span>
                    )}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <div className="space-y-3">
              <p>
                Meet your first companion at the {PET_SANCTUARY_NAME} on Wake Island.
              </p>
              {userData.sector === MAP_WAKE_ISLAND_SECTOR ? (
                <Button variant="outline" asChild>
                  <Link href="/pets">Open sanctuary</Link>
                </Button>
              ) : canAttemptAwakeAction(userData) && !userData.battleId ? (
                <Button variant="outline" asChild>
                  <Link href={`/travel?sector=${MAP_WAKE_ISLAND_SECTOR}`}>
                    Travel to Wake Island
                  </Link>
                </Button>
              ) : (
                <>
                  <Button variant="outline" disabled>
                    Travel to Wake Island
                  </Button>
                  <p className="text-muted-foreground text-sm">
                    You must be awake and out of battle to travel.
                  </p>
                </>
              )}
            </div>
          )}
        </ContentBox>
      )}
      <Modal
        title="Kitchen"
        isOpen={isKitchenOpen}
        setIsOpen={setIsKitchenOpen}
        returnFocusRef={kitchenTriggerRef}
        className="sm:max-w-4xl md:max-w-4xl"
      >
        {isKitchenOpen && <HomeKitchen image={kitchenImage} />}
      </Modal>
      <Modal
        title="Your Farm"
        isOpen={isFarmOpen}
        setIsOpen={setIsFarmOpen}
        returnFocusRef={farmTriggerRef}
        className="sm:max-w-[min(1240px,calc(100vw-2rem))] md:max-w-[min(1240px,calc(100vw-2rem))]"
        closeButton={false}
      >
        {isFarmOpen && <HomeFarm embedded />}
      </Modal>
      {ownVillage && (
        <>
          {!isDecorating && (
            <ContentBox title="Furniture" initialBreak>
              {isHomeLoading ||
              isItemsLoading ||
              (missingFurnitureIds && isItemsFetching) ? (
                <Loader explanation="Loading your furniture" />
              ) : isHomeError ||
                isItemsError ||
                !homeData ||
                !finishedItems ||
                missingFurnitureIds ? (
                <div role="alert" className="space-y-2">
                  <p>Unable to load your furniture.</p>
                  <Button
                    variant="outline"
                    onClick={() => {
                      void userHomeRefetch();
                      void userItemsRefetch();
                    }}
                  >
                    Try again
                  </Button>
                </div>
              ) : (
                <HomeFurnitureList
                  userItems={finishedItems}
                  furniture={homeData.furniture}
                  placedIds={homeData.layout.map(({ id }) => id)}
                  userData={userData}
                />
              )}
            </ContentBox>
          )}
          <Modal
            title="Home Management"
            isOpen={isManagementOpen}
            setIsOpen={setIsManagementOpen}
            returnFocusRef={managementTriggerRef}
            className="sm:max-w-3xl"
          >
            {isHomeLoading || isUpgradesLoading ? (
              <Loader explanation="Loading home data" />
            ) : isHomeError || isUpgradesError || !homeData ? (
              <div role="alert">
                Unable to load home management.
                <Button
                  variant="outline"
                  onClick={() => {
                    void userHomeRefetch();
                    void upgradesRefetch();
                  }}
                >
                  Retry
                </Button>
              </div>
            ) : (
              <div className="space-y-4">
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center">
                      <Home className="mr-2" />{" "}
                      <div className="flex flex-col gap-1">
                        <span>Current Home: {homeName}</span>
                        <div className="font-normal text-muted-foreground italic">
                          {homeRegen > 0 && <span>+{homeRegen} Regeneration</span>}
                          {homeStorage > 0 && (
                            <span className="ml-2">+{homeStorage} Item Storage</span>
                          )}
                          {maxHouseMaterials > 0 && (
                            <span className="ml-2">
                              +{maxHouseMaterials} Material Storage
                            </span>
                          )}
                          {maxHouseCooking > 0 && (
                            <span className="ml-2">
                              +{maxHouseCooking} Cooking Storage
                            </span>
                          )}
                        </div>
                      </div>
                    </CardTitle>
                  </CardHeader>
                </Card>

                <Tabs defaultValue="upgrades" className="w-full">
                  <TabsList className="grid w-full grid-cols-2">
                    <TabsTrigger value="upgrades">
                      <BadgePlus className="mr-2 h-5 w-5" /> Buy New Home
                    </TabsTrigger>
                    <TabsTrigger value="downgrades">
                      <BadgeMinus className="mr-2 h-5 w-5" /> Downgrades
                    </TabsTrigger>
                  </TabsList>

                  <TabsContent value="upgrades">
                    {upgrades.length === 0 ? (
                      <div className="p-4 text-center">
                        You already have the best home available!
                      </div>
                    ) : (
                      <div className="h-64 overflow-y-auto pr-1">
                        <div className="space-y-2 p-1">
                          {upgrades.map((upgrade, i) => (
                            <Card key={`${upgrade.type}-${i}`} className="mb-2">
                              <CardHeader className="pb-2">
                                <CardTitle>
                                  <div className="flex justify-between">
                                    <div className="flex flex-col">
                                      <span className="font-semibold text-lg">
                                        {upgrade.name}
                                      </span>
                                      <div className="flex flex-col font-normal text-muted-foreground italic sm:flex-row sm:gap-3">
                                        <span>
                                          {
                                            getHomeRooms(upgrade.type).filter(
                                              (room) => !room.isYard,
                                            ).length
                                          }{" "}
                                          room(s) + yard
                                        </span>
                                        {upgrade.regen > 0 && (
                                          <span>+{upgrade.regen} Regen</span>
                                        )}
                                        {upgrade.storage > 0 && (
                                          <span>+{upgrade.storage} Item Storage</span>
                                        )}
                                      </div>
                                    </div>
                                    <div className="flex flex-col items-center">
                                      <span className="font-semibold text-lg">
                                        {upgrade.upgradeCost > 0
                                          ? `${upgrade.upgradeCost.toLocaleString()} Ryo`
                                          : "Free"}
                                      </span>
                                      <Button
                                        onClick={() =>
                                          upgradeHome({
                                            homeType: upgrade.type,
                                          })
                                        }
                                        disabled={
                                          isUpgrading ||
                                          (userData?.money ?? 0) < upgrade.upgradeCost
                                        }
                                        size="sm"
                                      >
                                        <PlusCircle className="mr-2 h-4 w-4" /> Buy
                                      </Button>
                                    </div>
                                  </div>
                                </CardTitle>
                              </CardHeader>
                            </Card>
                          ))}
                        </div>
                      </div>
                    )}
                  </TabsContent>

                  <TabsContent value="downgrades">
                    <p className="mb-3 text-sm">
                      Furniture in removed rooms returns to furniture storage. Room
                      bonuses are cosmetic; sleep, storage, kitchen and farm remain
                      global.
                    </p>
                    {downgrades.length === 0 ? (
                      <div className="p-4 text-center">
                        You already have the lowest tier home!
                      </div>
                    ) : (
                      <div className="h-64 overflow-y-auto pr-1">
                        <div className="space-y-2 p-1">
                          {downgrades.map((downgrade) => (
                            <Card key={downgrade.type} className="mb-2">
                              <CardHeader className="pb-2">
                                <CardTitle>
                                  <div className="flex justify-between">
                                    <div className="flex flex-col">
                                      <span className="font-semibold text-lg">
                                        {downgrade.name}
                                      </span>
                                      <div className="flex flex-col font-normal text-muted-foreground italic sm:flex-row sm:gap-3">
                                        {downgrade.regen > 0 && (
                                          <span>+{downgrade.regen} Regen</span>
                                        )}
                                        {downgrade.storage > 0 && (
                                          <span>+{downgrade.storage} Item Storage</span>
                                        )}
                                      </div>
                                    </div>
                                    <div className="flex flex-col items-center">
                                      <span className="font-semibold text-lg text-muted-foreground">
                                        {downgrade.downgradeRefund > 0
                                          ? `${downgrade.downgradeRefund.toLocaleString()} Ryo back (${HOME_DOWNGRADE_REFUND_PERCENT}%)`
                                          : "No cost"}
                                      </span>
                                      <Button
                                        onClick={() =>
                                          upgradeHome({
                                            homeType: downgrade.type,
                                          })
                                        }
                                        disabled={isUpgrading}
                                        size="sm"
                                      >
                                        <MinusCircle className="mr-2 h-4 w-4" />{" "}
                                        Downgrade
                                      </Button>
                                    </div>
                                  </div>
                                </CardTitle>
                              </CardHeader>
                            </Card>
                          ))}
                        </div>
                      </div>
                    )}
                  </TabsContent>
                </Tabs>
              </div>
            )}
          </Modal>
        </>
      )}
    </>
  );
}
