"use client";

import { AlertCircle, BarChartBig, Hammer, Info, Loader2, Timer } from "lucide-react";
import { useRef, useState } from "react";
import { api } from "@/app/_trpc/client";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { NumberInput } from "@/components/ui/number-input";
import {
  AUCTION_HOUSE_MIN_LEVEL,
  auctionHouseLevelMessage,
  IMG_AVATAR_DEFAULT,
} from "@/drizzle/constants";
import { useKessenCardMoves } from "@/hooks/kessen/useKessenHubCache";
import { useAuctionBidCacheUpdate } from "@/hooks/useAuctionBidCacheUpdate";
import { useMutationFeedback } from "@/hooks/useMutationFeedback";
import { useAvatarRenditionWidth } from "@/layout/Avatar";
import Countdown from "@/layout/Countdown";
import { FeedbackAlert, type MutationFeedback } from "@/layout/FeedbackAlert";
import Image from "@/layout/Image";
import ItemWithEffects from "@/layout/ItemWithEffects";
import { MAIN_ACTION } from "@/layout/items/controls";
import { ItemDetails, ItemHeading } from "@/layout/items/ItemDetails";
import { RyoAmount } from "@/layout/items/RyoAmount";
import Link from "@/layout/Link";
import Loader from "@/layout/Loader";
import Modal from "@/layout/Modal";
import { QueryError } from "@/layout/QueryError";
import Table from "@/layout/Table";
import { showsItemLevelBadge } from "@/libs/item";
import { asUserItem, isGoodsItem, showsDurability } from "@/libs/itemStats";
import { isKessenGood } from "@/libs/kessen/cardSale";
import { cn } from "@/libs/shadui";
import { showMutationToast } from "@/libs/toast";
import {
  type AuctionListingRow,
  auctionCurrencyUnit,
  formatAuctionCurrency,
  formatAuctionPerUnitLine,
  formatUnitPrice,
} from "@/screens/auctionhouse/format";
import { capitalizeFirstLetter } from "@/utils/string";
import { useRequiredUserDataSelector } from "@/utils/UserContext";

/**
 * @param auctionId - Auction ID
 * @param isOpen - Whether the dialog is open
 * @param setIsOpen - Function to set the dialog open state
 * @param search - Listing search the auction was opened from, patched after a bid
 * @returns Auction details dialog
 */
export const AuctionDetailsDialog: React.FC<AuctionDetailsDialogProps> = ({
  auctionId,
  isOpen,
  setIsOpen,
  search,
}) => {
  const actionFeedback = useMutationFeedback();
  // User data
  const {
    data: userData,
    prepareUserUpdate,
    updateUser,
    timeDiff,
  } = useRequiredUserDataSelector((u) => ({
    userId: u.userId,
    bank: u.bank,
    level: u.level,
    reputationPoints: u.reputationPoints,
  }));

  // State
  const [bidAmount, setBidAmount] = useState("");
  const [showBidConfirmation, setShowBidConfirmation] = useState(false);
  const [showBuyoutConfirmation, setShowBuyoutConfirmation] = useState(false);
  const [showCancelConfirmation, setShowCancelConfirmation] = useState(false);
  const [pendingBidAmount, setPendingBidAmount] = useState<number | null>(null);
  const placeBidInFlightRef = useRef(false);

  // Utils
  const utils = api.useUtils();
  const { prepareBidUpdate, updateBid } = useAuctionBidCacheUpdate(auctionId, search);
  const { reconcileCardMoves } = useKessenCardMoves();

  // Query single auction listing
  const {
    data: listing,
    isPending,
    isError: isListingError,
    isFetching: isFetchingListing,
    refetch: refetchListing,
  } = api.auction.getAuctionListing.useQuery(
    { auctionId },
    { enabled: isOpen && !!auctionId },
  );

  // Mutations
  const {
    mutate: placeBid,
    isPending: isPlacingBid,
    variables: placeBidVariables,
  } = api.auction.placeBid.useMutation({
    onMutate: () => ({ user: prepareUserUpdate(), bid: prepareBidUpdate() }),
    onSuccess: (data, _variables, context) => {
      actionFeedback.report(data);
      if (data.success) {
        // Clear state after successful bid
        setBidAmount("");
        setPendingBidAmount(null);
        setShowBidConfirmation(false);
        setShowBuyoutConfirmation(false);
        // Caches reconcile in the background; the dialog is released once the bid lands.
        void Promise.all([
          updateUser(data, { revision: context.user }),
          updateBid(data, context.bid),
          // A buyout delivers the item, which may join a carried stack.
          data.placedBid
            ? undefined
            : Promise.all([
                utils.item.getUserItems.invalidate(),
                reconcileCardMoves([listing?.item?.itemType]),
              ]),
        ]);
      }
    },
    onSettled: () => {
      placeBidInFlightRef.current = false;
    },
  });

  const { mutate: cancelAuction, isPending: isCancellingAuction } =
    api.auction.cancelAuction.useMutation({
      onSuccess: async (data) => {
        showMutationToast(data);
        if (data.success) {
          setShowCancelConfirmation(false);
          setIsOpen(false);
          void Promise.all([
            utils.auction.getAuctionListings.invalidate(),
            utils.auction.getAuctionListing.invalidate(),
            utils.item.getUserItems.invalidate(),
            reconcileCardMoves([listing?.item?.itemType]),
          ]);
        }
      },
    });

  // Guards
  if (isListingError && !listing) {
    return (
      <Modal title="Auction Details" isOpen={isOpen} setIsOpen={setIsOpen}>
        <QueryError
          layout="stacked"
          className="space-y-3 p-4 text-center"
          message="Could not load this auction."
          onRetry={() => void refetchListing()}
          isRetrying={isFetchingListing}
        />
      </Modal>
    );
  }
  if (isPending) {
    return (
      <Modal title="Auction Details" isOpen={isOpen} setIsOpen={setIsOpen}>
        <Loader />
      </Modal>
    );
  }
  if (!listing?.item) {
    return (
      <Modal title="Auction Details" isOpen={isOpen} setIsOpen={setIsOpen}>
        <div className="p-4 text-center">
          <p className="text-red-600">This auction is no longer available.</p>
          {listing && (
            <p className="text-muted-foreground mt-2 text-sm">
              The item associated with this auction could not be found.
            </p>
          )}
        </div>
      </Modal>
    );
  }
  if (!userData) return null;

  // Derived
  const userBid = listing.bids.find((bid) => bid.bidderId === userData.userId);
  const spendBalanceForListing =
    listing.currencyType === "MONEY" ? userData.bank : userData.reputationPoints;
  const availableFunds = userBid
    ? spendBalanceForListing + userBid.amount
    : spendBalanceForListing;
  const spendCurrencyLabel = listing.currencyType === "MONEY" ? "bank" : "reputation";
  const spendCurrencyUnit = auctionCurrencyUnit(listing.currencyType);
  const isExpired = new Date(listing.expiresAt) < new Date();
  const isOwner = listing.sellerId === userData.userId;
  const isActive = listing.status === "ACTIVE";
  const { item } = listing;
  const copy = listedCopy(listing);
  const lostFacts = copy ? [] : copyFacts(item);
  const stackQuantity = listing.quantity;
  const showPerUnitPricing = item.canStack && stackQuantity > 1;

  const { bidderMinLevel, bidderMaxLevel } = listing;
  const meetsAuctionHouseMinLevel = userData.level >= AUCTION_HOUSE_MIN_LEVEL;
  const canBidByLevel =
    listing.listingType !== "AUCTION" ||
    (userData.level >= bidderMinLevel && userData.level <= bidderMaxLevel);
  const canBid = meetsAuctionHouseMinLevel && canBidByLevel;
  const canSellerCancel = isOwner && isActive && listing.bids.length === 0;
  const viewerCanAct =
    isActive &&
    !isExpired &&
    !isOwner &&
    (!listing.targetUserId || listing.targetUserId === userData.userId);

  const minIntegerBid = Math.floor(listing.currentPrice) + 1;
  const parsedBidAmount = bidAmount.trim() === "" ? Number.NaN : Number(bidAmount);
  const isBidInputValid =
    Number.isInteger(parsedBidAmount) &&
    parsedBidAmount > listing.currentPrice &&
    parsedBidAmount <= availableFunds;
  const isSubmittingThisAuction =
    isPlacingBid && placeBidVariables?.auctionId === auctionId;
  const submittedBidAmount = isSubmittingThisAuction
    ? placeBidVariables.amount
    : pendingBidAmount;

  // Handlers
  const handlePlaceBid = (auctionId: string, amount: number) => {
    actionFeedback.clear();
    if (placeBidInFlightRef.current || isPlacingBid) return;
    placeBidInFlightRef.current = true;
    placeBid({ auctionId, amount });
  };

  const handleBid = () => {
    if (bidAmount && isBidInputValid) {
      setPendingBidAmount(parsedBidAmount);
      setShowBidConfirmation(true);
    }
  };

  const handleBuyoutClick = () => {
    if (listing.buyoutPrice) {
      setPendingBidAmount(listing.buyoutPrice);
      setShowBuyoutConfirmation(true);
    }
  };

  const confirmBid = () => {
    if (pendingBidAmount !== null) {
      handlePlaceBid(auctionId, pendingBidAmount);
    }
  };

  const confirmBuyout = () => {
    if (pendingBidAmount !== null && listing.buyoutPrice) {
      handlePlaceBid(auctionId, listing.buyoutPrice);
    }
  };

  return (
    <Modal
      title={`Auction Details: ${item.name}`}
      isOpen={isOpen}
      setIsOpen={setIsOpen}
      className="max-w-2xl"
      bodyClassName="!space-y-1 py-2 sm:py-3"
      footerExtra={
        canSellerCancel ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="border-red-200 text-red-800 hover:bg-red-50 hover:text-red-900 dark:border-red-900/60 dark:text-red-200 dark:hover:bg-red-950/40"
            onClick={() => setShowCancelConfirmation(true)}
          >
            Cancel listing
          </Button>
        ) : null
      }
    >
      {actionFeedback.feedback && <FeedbackAlert feedback={actionFeedback.feedback} />}
      <div className="flex flex-col gap-[14px]">
        <ItemHeading
          item={{ ...item, cardKind: item.cardData?.kind }}
          level={lotLevel(item, copy)}
          titleAs="h3"
          artClassName="h-[120px] w-[120px]"
        >
          {item.canStack && stackQuantity > 1 && (
            <span className="text-foreground text-[1.083rem] font-bold tabular-nums">
              ×{stackQuantity.toLocaleString()}
            </span>
          )}
          <Link
            href={`/manual/item/statistics/${item.id}`}
            aria-label={`Statistics of ${item.name}`}
            className="hover:text-foreground ml-auto flex h-[28px] w-[28px] items-center justify-center pointer-coarse:h-[44px] pointer-coarse:w-[44px]"
          >
            <BarChartBig className="h-[20px] w-[20px]" aria-hidden />
          </Link>
        </ItemHeading>

        <section
          aria-label="Lot and pricing"
          className="bg-muted/40 flex flex-col gap-[10px] rounded-[12px] p-[12px] text-base/[1.33]"
        >
          <div className="flex flex-wrap items-start justify-between gap-x-[16px] gap-y-[8px]">
            <div className="tabular-nums">
              <p className="text-muted-foreground" aria-hidden>
                Current price
              </p>
              <p>
                <LotPrice
                  label="Current price"
                  amount={listing.currentPrice}
                  currencyType={listing.currencyType}
                  className="text-[1.417rem]"
                />
              </p>
              {showPerUnitPricing && (
                <p className="text-muted-foreground">
                  {priceOfOne(
                    listing.currentPrice,
                    stackQuantity,
                    listing.currencyType,
                  )}
                </p>
              )}
              {listing.buyoutPrice != null && (
                <p className="mt-[4px]">
                  Buyout{" "}
                  {formatAuctionCurrency(listing.buyoutPrice, listing.currencyType)}
                </p>
              )}
              {listing.buyoutPrice != null && showPerUnitPricing && (
                <p className="text-muted-foreground">
                  {priceOfOne(listing.buyoutPrice, stackQuantity, listing.currencyType)}
                </p>
              )}
            </div>
            <div>
              <p className="text-muted-foreground">
                {listing.listingType === "AUCTION" ? "Auction" : "Direct sale"}
                {isActive && !isExpired && ", ends in"}
              </p>
              <p className="text-[1.083rem]/[1.38] font-bold tabular-nums">
                {isActive && !isExpired ? (
                  <>
                    <Timer
                      className="mr-[4px] inline h-[14px] w-[14px] align-[-2px]"
                      aria-hidden
                    />
                    <Countdown targetDate={listing.expiresAt} timeDiff={timeDiff} />
                  </>
                ) : (
                  capitalizeFirstLetter(listing.status)
                )}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-x-[16px] gap-y-[6px]">
            <LotPerson
              label="Seller"
              name={listing.seller?.username ?? "Deleted User"}
              avatar={listing.seller?.avatar}
            />
            {listing.listingType === "DIRECT" && listing.targetUser && (
              <LotPerson
                label="Buyer"
                name={listing.targetUser.username}
                avatar={listing.targetUser.avatar}
              />
            )}
          </div>
          <p className="text-muted-foreground">
            {listing.listingType === "DIRECT" && listing.targetUser
              ? `Offered to ${listing.targetUser.username}`
              : listing.listingType === "AUCTION"
                ? `Open to character levels ${bidderMinLevel}–${bidderMaxLevel}.`
                : "Visible to all eligible bidders in the village."}
          </p>

          {viewerCanAct && canBid && (
            <div className="border-input flex flex-col gap-[8px] border-t pt-[10px]">
              <div>
                <h3 className="text-[1.083rem]/[1.38] font-bold">Raise your bid</h3>
                <p className="text-muted-foreground">
                  {listing.currencyType === "MONEY"
                    ? "Above current price; bank holds ryo on confirm."
                    : "Above current price; reputation is held on confirm."}
                </p>
              </div>
              <div className="flex justify-between gap-[8px]">
                <span className="text-muted-foreground">
                  Available {spendCurrencyLabel}
                </span>
                <span className="font-bold tabular-nums">
                  {availableFunds.toLocaleString()} {spendCurrencyUnit}
                </span>
              </div>
              {userBid && (
                <div className="flex justify-between gap-[8px]">
                  <span className="text-muted-foreground">Your bid</span>
                  <span className="font-bold tabular-nums">
                    {userBid.amount.toLocaleString()} {spendCurrencyUnit}
                  </span>
                </div>
              )}
              <div className="flex flex-col gap-[8px] sm:flex-row">
                <NumberInput
                  inputMode="numeric"
                  placeholder="Bid amount (whole numbers)"
                  value={bidAmount}
                  onTextChange={setBidAmount}
                  min={minIntegerBid}
                  step={1}
                  className="h-[36px] sm:flex-1 pointer-coarse:h-[44px]"
                  disabled={isSubmittingThisAuction}
                  aria-busy={isSubmittingThisAuction}
                />
                <Button
                  onClick={handleBid}
                  disabled={!isBidInputValid || isSubmittingThisAuction}
                  aria-busy={isSubmittingThisAuction}
                  className={cn(MAIN_ACTION, "shrink-0")}
                >
                  {isSubmittingThisAuction ? (
                    <Loader2 className="h-[15px] w-[15px] animate-spin" />
                  ) : (
                    <Hammer className="h-[15px] w-[15px]" />
                  )}
                  {isSubmittingThisAuction
                    ? "Submitting"
                    : userBid
                      ? "Raise to"
                      : "Place bid"}
                </Button>
              </div>
              {listing.buyoutPrice && availableFunds >= listing.buyoutPrice && (
                <Button
                  onClick={handleBuyoutClick}
                  disabled={isSubmittingThisAuction}
                  aria-busy={isSubmittingThisAuction}
                  className={cn(MAIN_ACTION, "w-full")}
                >
                  Buy it now —{" "}
                  {formatAuctionCurrency(listing.buyoutPrice, listing.currencyType)}
                </Button>
              )}
            </div>
          )}

          {isOwner && (
            <LotNotice tone="info">
              This is your listing — you cannot bid on your own lot.
            </LotNotice>
          )}
          {isOwner && !canSellerCancel && isActive && (
            <p className="text-muted-foreground">
              Bids have been placed — this listing can no longer be cancelled.
            </p>
          )}
          {isExpired && <LotNotice tone="error">This auction has ended.</LotNotice>}
          {isActive &&
            !isExpired &&
            !isOwner &&
            listing.targetUserId &&
            listing.targetUserId !== userData.userId && (
              <LotNotice tone="error">
                Direct lot for {listing.targetUser?.username}. You are not eligible to
                bid.
              </LotNotice>
            )}
          {viewerCanAct && !meetsAuctionHouseMinLevel && (
            <LotNotice tone="warning">{auctionHouseLevelMessage}</LotNotice>
          )}
          {viewerCanAct &&
            listing.listingType === "AUCTION" &&
            meetsAuctionHouseMinLevel &&
            !canBidByLevel && (
              <LotNotice tone="warning">
                Your character is level {userData.level}. This auction only accepts
                levels {bidderMinLevel}–{bidderMaxLevel}.
              </LotNotice>
            )}
        </section>

        {hasOwnSheet(item) ? (
          <ItemWithEffects item={item} hideHeader hideImage hideDates />
        ) : (
          <>
            {lostFacts.length > 0 && (
              <p className="text-muted-foreground text-base/[1.33]">
                The {lostFacts.join(" and ")} this lot had{" "}
                {lostFacts.length > 1 ? "are" : "is"} no longer known, so the item is
                shown as new.
              </p>
            )}
            <ItemDetails item={item} owned={copy ?? undefined} isCompared={!!copy} />
          </>
        )}

        <section
          aria-label="Bid register"
          className="border-input flex flex-col gap-[6px] border-t pt-[10px] text-base/[1.33]"
        >
          <h3 className="text-[1.083rem]/[1.38] font-bold">Bid register</h3>
          <p className="text-muted-foreground">
            {listing.bids.length === 0
              ? "No bids yet — be the first to open the lot."
              : `${listing.bids.length} recorded ${listing.bids.length === 1 ? "bid" : "bids"}`}
          </p>
          {listing.bids.length > 0 && (
            <div className="overflow-x-auto">
              <Table
                compact
                data={listing.bids.map((bid) => ({
                  ...bid,
                  bidder: bid.bidder?.avatar ?? IMG_AVATAR_DEFAULT,
                }))}
                columns={[
                  { key: "bidder", header: "Bidder", type: "avatar" },
                  { key: "amount", header: "Amount", type: "number" },
                  { key: "status", header: "Status", type: "capitalized" },
                  { key: "createdAt", header: "Date", type: "date" },
                ]}
                onRowClick={() => {}}
              />
            </div>
          )}
        </section>
      </div>

      {/* Bid Confirmation Dialog */}
      <ConfirmPurchaseDialog
        feedback={actionFeedback.feedback}
        open={showBidConfirmation}
        onOpenChange={setShowBidConfirmation}
        title="Confirm Bid"
        confirmLabel="Confirm Bid"
        pendingLabel="Submitting"
        isPending={isSubmittingThisAuction}
        onConfirm={confirmBid}
      >
        Are you sure you want to place a bid of{" "}
        <span className="font-semibold">
          {submittedBidAmount?.toLocaleString()}{" "}
          {auctionCurrencyUnit(listing.currencyType)}
        </span>{" "}
        on this auction?
        {showPerUnitPricing &&
        submittedBidAmount != null &&
        listing.currencyType != null ? (
          <span className="mt-2 block text-muted-foreground text-sm">
            {formatAuctionPerUnitLine(
              submittedBidAmount,
              stackQuantity,
              listing.currencyType,
            )}
          </span>
        ) : null}
        {userBid && (
          <span className="mt-2 block text-sm">
            Your current bid of {userBid.amount.toLocaleString()} will be replaced.
          </span>
        )}
      </ConfirmPurchaseDialog>

      <AlertDialog
        open={showCancelConfirmation}
        onOpenChange={setShowCancelConfirmation}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cancel listing?</AlertDialogTitle>
            <AlertDialogDescription>
              This will end the listing and return{" "}
              <span className="font-semibold">{listing.item.name}</span> to your
              inventory. You can only do this while there are no bids.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isCancellingAuction}>
              Keep listing
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={isCancellingAuction}
              className="bg-red-600 text-white hover:bg-red-700"
              onClick={(e) => {
                e.preventDefault();
                cancelAuction({ auctionId });
              }}
            >
              {isCancellingAuction ? "Cancelling" : "Cancel listing"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Buyout Confirmation Dialog */}
      <ConfirmPurchaseDialog
        feedback={actionFeedback.feedback}
        open={showBuyoutConfirmation}
        onOpenChange={setShowBuyoutConfirmation}
        title="Confirm Buyout"
        confirmLabel="Confirm Buyout"
        pendingLabel="Purchasing"
        isPending={isSubmittingThisAuction}
        onConfirm={confirmBuyout}
      >
        Are you sure you want to buyout this auction for{" "}
        <span className="font-semibold">
          {listing.buyoutPrice?.toLocaleString()}{" "}
          {auctionCurrencyUnit(listing.currencyType)}
        </span>
        ? This will immediately complete the auction and transfer the item to you.
        {showPerUnitPricing &&
        listing.buyoutPrice != null &&
        listing.currencyType != null ? (
          <span className="mt-2 block text-muted-foreground text-sm">
            {formatAuctionPerUnitLine(
              listing.buyoutPrice,
              stackQuantity,
              listing.currencyType,
            )}
          </span>
        ) : null}
      </ConfirmPurchaseDialog>
    </Modal>
  );
};

/**
 * The physical copy a lot sells, held for the winner while the lot is open. Once it has
 * ended the copy is back in play and may have been levelled, used or merged, so it no
 * longer tells what was listed.
 */
export const listedCopy = <T,>(listing: {
  status: AuctionListingRow["status"];
  userItem: T | null;
}) => (listing.status === "ACTIVE" ? listing.userItem : null);

/** The level a lot's copy is known to have; goods never gain one, whatever their type. */
export const lotLevel = (
  item: AuctionListingRow["item"],
  copy: { level: number } | null,
) => (hasLevel(item) ? copy?.level : undefined);

const hasLevel = (item: AuctionListingRow["item"]) =>
  showsItemLevelBadge(item) && !isGoodsItem(item);

/** What the details state of a copy, and only a known copy can tell. */
const copyFacts = (item: AuctionListingRow["item"]) => [
  ...(hasLevel(item) ? ["level"] : []),
  ...(showsDurability(asUserItem(item)) ? ["wear"] : []),
];

/** A lot's price: whole ryo with their coin, anything else in words. */
export const LotPrice = ({ label, amount, currencyType, className }: LotPriceProps) =>
  currencyType === "MONEY" && Number.isInteger(amount) ? (
    <RyoAmount amount={amount} label={label} isSmall className={className} />
  ) : (
    <span className={cn("font-bold tabular-nums", className)}>
      <span className="sr-only">{label} </span>
      {formatAuctionCurrency(amount, currencyType)}
    </span>
  );

/** What one of a stack costs, where the stack's size already stands beside it. */
export const priceOfOne = (
  total: number,
  quantity: number,
  currencyType: AuctionListingRow["currencyType"],
) => `${formatUnitPrice(total, quantity)} ${auctionCurrencyUnit(currencyType)} each`;

/** Items whose own facts, such as a card's face or a seed's growth, need their own sheet. */
const hasOwnSheet = (item: AuctionListingRow["item"]) =>
  item.itemType === "FURNITURE" ||
  isKessenGood(item) ||
  item.isFarmSeed ||
  item.isFarmFertilizer ||
  item.farmSellValue > 0 ||
  item.farmExtractSeedCount > 0;

/** The seller or the chosen buyer, by picture and name. */
const LotPerson = ({ label, name, avatar }: LotPersonProps) => {
  const avatarWidth = useAvatarRenditionWidth(24);
  return (
    <span className="flex min-w-0 items-center gap-[6px]">
      <span className="text-muted-foreground shrink-0">{label}</span>
      <Image
        src={avatar ?? IMG_AVATAR_DEFAULT}
        alt=""
        width={avatarWidth}
        height={avatarWidth}
        className="size-[24px] shrink-0 rounded-full border object-cover"
        unoptimized
      />
      <span className="truncate font-bold">{name}</span>
    </span>
  );
};

/** Why the viewer cannot bid, or what holds for this lot. */
const LotNotice = ({ tone, children }: LotNoticeProps) => {
  const Icon = tone === "info" ? Info : AlertCircle;
  return (
    <div
      className={cn(
        "flex gap-[8px] rounded-[10px] border p-[10px] text-base/[1.33]",
        noticeClass[tone],
      )}
    >
      <Icon className="mt-[1px] h-[15px] w-[15px] shrink-0" aria-hidden />
      <p>{children}</p>
    </div>
  );
};

const noticeClass = {
  info: "border-blue-200 bg-blue-50/90 text-blue-900 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-100",
  warning:
    "border-amber-200 bg-amber-50/90 text-amber-950 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100",
  error:
    "border-red-200 bg-red-50/90 text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-100",
};

/** Confirm spending on a listing; the dialog stays open while the purchase is in flight. */
const ConfirmPurchaseDialog: React.FC<ConfirmPurchaseDialogProps> = ({
  open,
  onOpenChange,
  title,
  confirmLabel,
  pendingLabel,
  isPending,
  onConfirm,
  children,
  feedback,
}) => (
  <AlertDialog
    open={open}
    onOpenChange={(next) => {
      if (!isPending) onOpenChange(next);
    }}
  >
    <AlertDialogContent aria-busy={isPending}>
      <AlertDialogHeader>
        <AlertDialogTitle>{title}</AlertDialogTitle>
        <AlertDialogDescription>
          {children}
          {isPending ? (
            <span
              className="mt-3 flex items-center gap-2 font-medium text-foreground"
              role="status"
            >
              <Loader2 className="h-4 w-4 animate-spin" />
              {pendingLabel}
            </span>
          ) : null}
        </AlertDialogDescription>
      </AlertDialogHeader>
      {feedback && !isPending && <FeedbackAlert feedback={feedback} />}
      <AlertDialogFooter>
        <AlertDialogCancel disabled={isPending}>Cancel</AlertDialogCancel>
        <AlertDialogAction
          disabled={isPending}
          aria-busy={isPending}
          onClick={(event) => {
            event.preventDefault();
            onConfirm();
          }}
        >
          {isPending ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              {pendingLabel}
            </>
          ) : (
            confirmLabel
          )}
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
);

interface AuctionDetailsDialogProps {
  auctionId: string;
  isOpen: boolean;
  setIsOpen: React.Dispatch<React.SetStateAction<boolean>>;
  search?: Parameters<typeof useAuctionBidCacheUpdate>[1];
}

interface LotPriceProps {
  /** What the amount is, for screen readers. */
  label: string;
  amount: number;
  currencyType: AuctionListingRow["currencyType"];
  className?: string;
}

interface LotPersonProps {
  label: string;
  name: string;
  avatar: string | null | undefined;
}

interface LotNoticeProps {
  tone: keyof typeof noticeClass;
  children: React.ReactNode;
}

interface ConfirmPurchaseDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  confirmLabel: string;
  pendingLabel: string;
  isPending: boolean;
  onConfirm: () => void;
  children: React.ReactNode;
  feedback?: MutationFeedback | null;
}
