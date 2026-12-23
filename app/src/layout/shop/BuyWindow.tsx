"use client";

import {
  BarChartBig,
  ChevronDown,
  Gem,
  MessageSquarePlus,
  SquarePen,
  Star,
  X,
} from "lucide-react";
import type { ReactNode, RefObject } from "react";
import { useRef, useState } from "react";
import type { RouterOutputs } from "@/app/_trpc/client";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { NumberInput } from "@/components/ui/number-input";
import type { ItemType } from "@/drizzle/constants";
import { EXPRESS_TRIALS_SHURIKEN } from "@/drizzle/constants";
import type { Item } from "@/drizzle/schema";
import ItemWithEffects from "@/layout/ItemWithEffects";
import { CHOSEN, MAIN_ACTION, WINDOW, WINDOW_BODY } from "@/layout/items/controls";
import { ItemDetails, ItemHeading } from "@/layout/items/ItemDetails";
import { RyoAmount } from "@/layout/items/RyoAmount";
import Link from "@/layout/Link";
import Loader from "@/layout/Loader";
import { ShopItemPreview } from "@/layout/ShopItemPreview";
import { getTotalItemQuantity } from "@/libs/crafting";
import { isEquipment } from "@/libs/itemStats";
import { cn } from "@/libs/shadui";
import type { ShopCurrency, ShopPrice } from "@/libs/shop";
import {
  getMaxAffordableQuantity,
  getMaxItemShopPurchaseQuantity,
  getShopStackPrice,
  missingForPrices,
  shopCurrencyName,
  shopItemPrices,
  shopQuickAmounts,
} from "@/libs/shop";
import { SHOP_ART_WIDTH } from "@/libs/shopCatalog";
import { showMutationToast } from "@/libs/toast";
import type { UserWithRelations } from "@/routers/profile";
import { canChangeContent, isStaffRole } from "@/utils/permissions";
import { formatConjunctionList } from "@/utils/string";
import { useUserInfo } from "@/utils/UserContext";

/**
 * The shop's window for one item on every screen size: its picture and details, beside the
 * gear worn in its place, over a foot that stays in view with the price, how many to buy
 * and Buy. A refused purchase keeps it open with the server's message. The parent mounts it
 * per item, so each opens with its own quantity.
 */
export function BuyWindow({
  item,
  userData,
  ryoFactor,
  discounts,
  silverName,
  silverRoutes,
  isStarterPurchase = false,
  returnFocusRef,
  onClose,
  onPurchased,
}: BuyWindowProps) {
  const { prepareUserUpdate, updateUser } = useUserInfo();
  const utils = api.useUtils();
  const [requestedQuantity, setRequestedQuantity] = useState(
    isStarterPurchase && item.canStack ? EXPRESS_TRIALS_SHURIKEN : 1,
  );
  const [purchaseError, setPurchaseError] = useState<string | null>(null);
  // Set as the purchase is sent, so a second press before the next render cannot buy twice.
  const isPurchaseSent = useRef(false);

  const allowance = api.item.getPurchaseAllowance.useQuery(
    { id: item.id },
    { staleTime: 0, refetchInterval: 30_000 },
  );
  const hasBloodlineRoll = item.effects.some(
    (effect) => effect.type === "rollbloodline",
  );
  const rollOdds = api.item.getBloodlineRollOdds.useQuery(
    { id: item.id },
    { enabled: hasBloodlineRoll, staleTime: 0 },
  );
  const stackCapacity = item.canStack
    ? getMaxItemShopPurchaseQuantity(item.stackSize)
    : 1;
  // Only for goods bought by the number, as what the player owns bears on how many to buy.
  const showsOwned = stackCapacity > 1 && !isStarterPurchase;
  // Gear is counted in the list its comparison reads, so opening it reads the inventory once.
  const isGear = isEquipment(item);
  const { data: backpack } = api.item.getUserItems.useQuery(undefined, {
    enabled: showsOwned && !isGear,
    staleTime: 0,
  });
  const { data: gear } = api.item.getUserItemsWithVariants.useQuery(undefined, {
    enabled: showsOwned && isGear,
    staleTime: 0,
  });
  const inventory = isGear ? gear : backpack;
  const { mutate: purchase, isPending: isPurchasing } = api.item.buy.useMutation({
    onMutate: prepareUserUpdate,
    onSuccess: (data, variables, revision) => {
      if (data.success) {
        void updateUser(data.userPatch, { revision, delta: data.userDelta });
        void utils.item.getUserItems.invalidate();
        void utils.item.getPurchaseAllowance.invalidate();
        if (item.itemType === "FURNITURE") void utils.home.getUserHome.invalidate();
        onPurchased(data, variables.itemId);
      } else {
        // The window shows the reason; a toast only delivers what came along with it.
        showMutationToast(data, { hideSuccess: true, hideError: true });
        setPurchaseError(data.message);
        void allowance.refetch();
      }
    },
    onError: (error) => setPurchaseError(error.message),
    onSettled: () => {
      isPurchaseSent.current = false;
    },
  });

  const maxQuantity = Math.min(
    stackCapacity,
    allowance.data?.remaining ?? Number.POSITIVE_INFINITY,
  );
  // A cleared or invalid field reads as NaN: prices and the stepper use 1 meanwhile, while
  // the field keeps the player's draft and Buy stays off until the number is valid.
  const isQuantityEntered = Number.isFinite(requestedQuantity);
  const quantity = isQuantityEntered ? requestedQuantity : 1;
  const setQuantity = (next: number) => {
    setPurchaseError(null);
    setRequestedQuantity(next);
  };
  const isQuantityValid =
    !!allowance.data &&
    !allowance.isError &&
    isQuantityEntered &&
    quantity >= 1 &&
    quantity <= maxQuantity;
  const canReviewRollOdds =
    !hasBloodlineRoll ||
    (!rollOdds.isFetching &&
      !rollOdds.isError &&
      !!rollOdds.data?.length &&
      rollOdds.data.every((roll) => roll.outcomes.length > 0));

  const wallet: Record<ShopCurrency, number> = {
    ryo: userData.money,
    rep: userData.reputationPoints,
    silver: userData.seichiSilver,
  };
  const prices = shopItemPrices(item, ryoFactor, quantity);
  const missing = missingForPrices(prices, wallet);
  const amounts = (list: ShopPrice[]) =>
    list
      .map(
        ({ currency, amount }) =>
          `${amount.toLocaleString()} ${shopCurrencyName(currency, silverName)}`,
      )
      .join(", ");
  const affordable = getMaxAffordableQuantity(userData, item, ryoFactor, maxQuantity);
  const canBuy =
    missing.length === 0 && isQuantityValid && canReviewRollOdds && !isPurchasing;
  const buyLabel = isPurchasing
    ? "Buying…"
    : maxQuantity === 0
      ? "Limit reached"
      : missing.length > 0
        ? `Need ${amounts(missing)} more`
        : `Buy for ${amounts(prices)}`;

  const buy = () => {
    if (!canBuy || isPurchaseSent.current) return;
    isPurchaseSent.current = true;
    setPurchaseError(null);
    purchase({ itemId: item.id, stack: quantity, villageId: userData.villageId });
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !isPurchasing && onClose()}>
      <DialogContent
        // A lesson pointing at Buy lights the whole window where the screen has room, else
        // its foot: the window sits outside the page's `ContentBox`.
        data-spotlight-panel=""
        className={cn(WINDOW, "sm:max-w-[560px] md:max-w-[560px]", SHORT_SCREEN_WINDOW)}
        showCloseButton={false}
        aria-describedby={undefined}
        aria-busy={isPurchasing}
        // The window itself takes the focus, so no control opens with a focus ring.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement | null)?.focus();
        }}
        onCloseAutoFocus={(event) => {
          if (returnFocusRef.current?.isConnected) {
            event.preventDefault();
            returnFocusRef.current.focus();
          }
        }}
        // Enter buys straight after opening; a focused control keeps its own Enter.
        onKeyDown={(event) => {
          if (
            event.key === "Enter" &&
            !event.repeat &&
            event.target === event.currentTarget
          )
            buy();
        }}
      >
        <div
          className={cn(
            WINDOW_BODY,
            "flex flex-col gap-[14px] pb-[14px]",
            SHORT_SCREEN_BODY,
          )}
        >
          <div className="flex items-start gap-[4px]">
            <div className="min-w-0 flex-1">
              <ItemHeading
                item={item}
                titleAs={DialogTitle}
                artClassName={BIG_ART}
                artRenditionWidth={SHOP_ART_WIDTH}
              >
                {showsOwned && inventory && (
                  <span>
                    You own {getTotalItemQuantity(inventory, item.id).toLocaleString()}
                  </span>
                )}
                <ShopItemPreview item={item} className={MAIN_ACTION} />
              </ItemHeading>
            </div>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Close item"
              disabled={isPurchasing}
              className="text-foreground -mt-[8px] -mr-[10px] h-[44px] w-[44px] shrink-0 rounded-[12px]"
              onClick={onClose}
            >
              <X className="h-[20px] w-[20px]" aria-hidden />
            </Button>
          </div>
          {item.expireFromStoreAt && (
            <p className={NOTE}>Leaves the shop on {item.expireFromStoreAt} (UTC)</p>
          )}
          {item.itemType === "FURNITURE" && (
            <p className={NOTE}>Furniture is delivered to your home storage.</p>
          )}
          {hasBloodlineRoll && <BloodlineOdds rollOdds={rollOdds} />}
          {isStarterPurchase ? (
            <>
              <div className="text-[1.083rem]/[1.38]">
                <p>Range: {item.range} tiles.</p>
                {item.destroyOnUse && <p>One is used up each time you throw it.</p>}
              </div>
              <details className="group bg-muted/40 rounded-[12px] border">
                <summary className="text-link flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-2 px-[12px] font-bold [&::-webkit-details-marker]:hidden">
                  Advanced item details
                  <ChevronDown
                    className="h-[16px] w-[16px] shrink-0 group-open:rotate-180 motion-safe:transition-transform"
                    aria-hidden
                  />
                </summary>
                <div className="p-[12px] pt-0">
                  <ShopItemDetails
                    item={item}
                    role={userData.role}
                    ryoFactor={ryoFactor}
                  />
                </div>
              </details>
            </>
          ) : (
            <ShopItemDetails
              item={item}
              role={userData.role}
              ryoFactor={ryoFactor}
              isCompared
            />
          )}
        </div>
        {/* Not a form: Enter in the quantity field must not buy, as an on-screen keyboard
            can cover the price. */}
        <div
          data-spotlight-panel=""
          className="border-input/50 bg-card -mx-[16px] flex shrink-0 flex-col gap-[10px] border-t px-[16px] pt-[12px]"
        >
          <div className="flex flex-wrap items-center justify-between gap-x-[14px] gap-y-[2px]">
            <span className="flex flex-wrap items-center gap-x-[12px] text-lg">
              {prices.map((price) => (
                <PriceAmount
                  key={price.currency}
                  price={price}
                  silverName={silverName}
                />
              ))}
              {quantity > 1 && (
                <span className={NOTE}>
                  {amounts(shopItemPrices(item, ryoFactor))} each
                </span>
              )}
            </span>
            <span className={NOTE}>
              You have{" "}
              {formatConjunctionList(
                prices.map(({ currency }) =>
                  amounts([{ currency, amount: wallet[currency] }]),
                ),
              )}
            </span>
          </div>
          <Discounts
            item={item}
            quantity={quantity}
            ryoFactor={ryoFactor}
            discounts={discounts}
          />
          {stackCapacity > 1 && (
            <QuantityPicker
              quantity={quantity}
              fieldValue={requestedQuantity}
              maxQuantity={maxQuantity}
              // The first purchase of a new player keeps to the plain stepper.
              quickAmounts={
                isStarterPurchase ? [] : shopQuickAmounts(maxQuantity, affordable)
              }
              affordable={isStarterPurchase ? undefined : affordable}
              onChange={setQuantity}
            />
          )}
          {allowance.isPending && <p className={NOTE}>Checking purchase limits…</p>}
          {allowance.isError && (
            <p role="alert" className="text-[1.083rem]">
              Could not load purchase limits.{" "}
              <Button
                type="button"
                variant="link"
                className="text-link h-auto p-0 pointer-coarse:min-h-[44px]"
                onClick={() => void allowance.refetch()}
              >
                Retry
              </Button>
            </p>
          )}
          {allowance.data?.limit != null && (
            <p className={NOTE}>
              Bought {allowance.data.purchased} of {allowance.data.limit}{" "}
              {PURCHASE_PERIODS[allowance.data.period] ?? ""}
            </p>
          )}
          {maxQuantity > 0 && !isQuantityEntered && (
            <p role="status" className="text-destructive text-[1.083rem]">
              {maxQuantity === 1
                ? "You can buy 1 at the moment."
                : `Enter a whole number from 1 to ${maxQuantity}.`}
            </p>
          )}
          {maxQuantity > 0 && quantity > maxQuantity && (
            <p role="alert" className="text-destructive text-[1.083rem]">
              Quantity exceeds the current limit of {maxQuantity}.
            </p>
          )}
          {maxQuantity > 0 && missing.length > 0 && (
            <CurrencySources
              missing={missing}
              bank={userData.bank}
              silverRoutes={silverRoutes}
            />
          )}
          {purchaseError && (
            <p role="alert" className="text-destructive text-[1.083rem]">
              {purchaseError}
            </p>
          )}
          <Button
            type="button"
            id="tutorial-itemshop-confirmPurchase-proceed"
            disabled={!canBuy}
            onClick={buy}
            className="h-auto min-h-[44px] w-full rounded-[12px] text-[1.167rem] font-bold whitespace-normal"
          >
            {buyLabel}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * What the item does, with the staff and statistics links. Goods that never enter a battle
 * keep the sections made for them, such as a furniture's size.
 */
function ShopItemDetails({
  item,
  role,
  ryoFactor,
  isCompared,
}: {
  item: Item;
  role: NonNullable<UserWithRelations>["role"];
  ryoFactor: number;
  isCompared?: boolean;
}) {
  if (NON_BATTLE_TYPES.includes(item.itemType))
    return (
      <ItemWithEffects
        item={item}
        hideTitle
        hideImage
        hideDates
        showEdit="item"
        showStatistic="item"
        shopRyoPrice={getShopStackPrice(item, 1, ryoFactor).ryoCost}
      />
    );
  const canEdit = canChangeContent(role);
  const EditIcon = canEdit ? SquarePen : MessageSquarePlus;
  return (
    <>
      <ItemDetails item={item} isCompared={isCompared} isInBuyWindow />
      <div className="flex flex-wrap gap-x-[16px]">
        <Link href={`/manual/item/statistics/${item.id}`} className={DETAIL_LINK}>
          <BarChartBig className="h-[16px] w-[16px]" aria-hidden />
          Statistics
        </Link>
        {isStaffRole(role) && (
          <Link href={`/manual/item/edit/${item.id}`} className={DETAIL_LINK}>
            <EditIcon className="h-[16px] w-[16px]" aria-hidden />
            {canEdit ? "Edit item" : "Suggest a change"}
          </Link>
        )}
      </div>
    </>
  );
}

/** An amount in its currency's sign; screen readers hear the currency's name. */
function PriceAmount({ price, silverName }: { price: ShopPrice; silverName: string }) {
  if (price.currency === "ryo") return <RyoAmount amount={price.amount} />;
  const Icon = price.currency === "rep" ? Star : Gem;
  return (
    <span className="inline-flex items-center gap-[6px] font-bold tabular-nums">
      <Icon
        className="h-[1.5rem] w-[1.5rem] shrink-0 text-amber-600 dark:text-amber-400"
        aria-hidden
      />
      {price.amount.toLocaleString()}
      <span className="sr-only"> {shopCurrencyName(price.currency, silverName)}</span>
    </span>
  );
}

/** What the player saves on ryo and why; the price floor can cap the sum of discounts. */
function Discounts({
  item,
  quantity,
  ryoFactor,
  discounts,
}: {
  item: Item;
  quantity: number;
  ryoFactor: number;
  discounts: ShopDiscount[];
}) {
  const percent = Math.round((1 - ryoFactor) * 100);
  if (item.cost <= 0 || percent <= 0) return null;
  const listPrice = getShopStackPrice(item, quantity, 1).ryoCost.toLocaleString();
  const reasons = discounts.map(({ label, value }) =>
    discounts.length > 1 ? `${label} ${value}%` : label,
  );
  return (
    <p className="text-success text-base/[1.33]">
      {percent}% off {listPrice} ryo: {reasons.join(", ")}
    </p>
  );
}

/** How many to buy: one at a time, typed, or a quick amount up to what the player can pay. */
function QuantityPicker({
  quantity,
  fieldValue,
  maxQuantity,
  quickAmounts,
  affordable,
  onChange,
}: {
  quantity: number;
  /** The typed value, not a number while the field is empty or out of range. */
  fieldValue: number;
  maxQuantity: number;
  quickAmounts: number[];
  /** The most the player can pay for; without it there is no Max. */
  affordable?: number;
  onChange: (quantity: number) => void;
}) {
  return (
    <fieldset className="flex flex-wrap items-center justify-between gap-[8px]">
      <legend className="sr-only">How many to buy</legend>
      <span className="flex items-center gap-[6px]">
        <Button
          type="button"
          variant="outline"
          size="icon"
          className={STEP}
          aria-label="One less"
          disabled={quantity <= 1}
          onClick={() => onChange(Math.max(1, quantity - 1))}
        >
          −
        </Button>
        <NumberInput
          aria-label="How many to buy"
          className="h-[36px] w-[64px] rounded-[10px] text-center font-bold tabular-nums pointer-coarse:h-[44px]"
          min={1}
          max={maxQuantity}
          enterKeyHint="done"
          value={fieldValue}
          onValueChange={onChange}
          onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
        />
        <Button
          type="button"
          variant="outline"
          size="icon"
          className={STEP}
          aria-label="One more"
          disabled={quantity >= maxQuantity}
          onClick={() => onChange(Math.min(maxQuantity, quantity + 1))}
        >
          +
        </Button>
      </span>
      {affordable !== undefined && maxQuantity > 1 && (
        <span className="flex items-center gap-[6px]">
          {quickAmounts.map((amount) => (
            <Button
              key={amount}
              type="button"
              variant="outline"
              aria-pressed={fieldValue === amount}
              className={cn(QUICK, fieldValue === amount && CHOSEN)}
              onClick={() => onChange(amount)}
            >
              {amount}
            </Button>
          ))}
          <Button
            type="button"
            variant="outline"
            disabled={affordable === 0}
            aria-pressed={fieldValue === affordable}
            className={cn(QUICK, fieldValue === affordable && CHOSEN)}
            onClick={() => onChange(affordable)}
          >
            Max
            {affordable > 0 && <span className="sr-only">, {affordable}</span>}
          </Button>
        </span>
      )}
    </fieldset>
  );
}

/** Where to get the currencies the player is short of. */
function CurrencySources({
  missing,
  bank,
  silverRoutes,
}: {
  missing: ShopPrice[];
  bank: number;
  silverRoutes?: ReactNode;
}) {
  const isShortOf = (currency: ShopCurrency) =>
    missing.some((entry) => entry.currency === currency);
  return (
    <>
      {(isShortOf("ryo") || isShortOf("rep")) && (
        <p className="flex flex-wrap items-center gap-x-[12px] text-[1.083rem]/[1.38]">
          {isShortOf("ryo") &&
            (bank > 0 ? (
              <span>
                {bank.toLocaleString()} ryo in your bank.{" "}
                <Link href="/bank" className={SOURCE_LINK}>
                  Open the bank
                </Link>
              </span>
            ) : (
              <span>
                Missions pay ryo.{" "}
                <Link href="/missionhall" className={SOURCE_LINK}>
                  Open the Mission Hall
                </Link>
              </span>
            ))}
          {isShortOf("rep") && (
            <Link href="/points" className={SOURCE_LINK}>
              Get reputation points
            </Link>
          )}
        </p>
      )}
      {isShortOf("silver") && silverRoutes}
    </>
  );
}

/** The bloodlines a roll item can give with the player's current village and roll history. */
function BloodlineOdds({
  rollOdds,
}: {
  rollOdds: {
    data?: RouterOutputs["item"]["getBloodlineRollOdds"];
    isFetching: boolean;
    isError: boolean;
    refetch: () => unknown;
  };
}) {
  return (
    <div
      className="rounded-[12px] border p-[12px] text-[1.083rem]/[1.38]"
      aria-live="polite"
    >
      <h3 className="font-bold">Bloodline odds</h3>
      {rollOdds.isFetching ? (
        <Loader explanation="Loading your possible bloodlines" />
      ) : rollOdds.isError || !rollOdds.data?.length ? (
        <div className="space-y-2">
          <p>Could not load the odds. Please retry before buying.</p>
          <Button
            variant="outline"
            className="pointer-coarse:h-[44px]"
            onClick={() => void rollOdds.refetch()}
          >
            Retry
          </Button>
        </div>
      ) : (
        <div className="space-y-2">
          <p className="text-muted-foreground">
            Odds per use with your current village and roll history. Each use rolls
            again; changing villages or rolling bloodlines can change the pool. A
            successful roll replaces your equipped bloodline.
          </p>
          {rollOdds.data.length > 1 && (
            <p>
              Rolls run in order; the last successful roll determines your bloodline.
            </p>
          )}
          {rollOdds.data.map((roll, index) => (
            <div key={`${roll.rank}-${index}`}>
              <p className="font-medium">
                {roll.rank}-rank roll
                {roll.outcomes.length > 0 && `: ${roll.successChance}% success`}
              </p>
              {roll.outcomes.length === 0 ? (
                <p role="alert">No bloodlines are currently available for this roll.</p>
              ) : (
                <ul>
                  {roll.outcomes.map((outcome) => (
                    <li key={outcome.id} className="flex justify-between gap-3">
                      <span className="min-w-0 break-words">{outcome.name}</span>
                      <span className="shrink-0 tabular-nums">
                        {outcome.chance.toLocaleString(undefined, {
                          maximumFractionDigits: 4,
                        })}
                        %
                      </span>
                    </li>
                  ))}
                  {roll.successChance < 100 && (
                    <li>No new bloodline: {100 - roll.successChance}%</li>
                  )}
                </ul>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** A phone held sideways scrolls the whole window, as its foot would leave no room. */
const SHORT_SCREEN_WINDOW = "[@media(max-height:500px)]:overflow-y-auto";
const SHORT_SCREEN_BODY =
  "[@media(max-height:500px)]:flex-none [@media(max-height:500px)]:overflow-visible";

/** The window's picture: 128px, and less only on narrow phones. */
const BIG_ART = "h-auto w-[clamp(96px,30vw,128px)] aspect-square";

const NOTE = "text-muted-foreground text-base/[1.33] font-normal";
const STEP =
  "h-[36px] w-[36px] rounded-[10px] text-lg pointer-coarse:h-[44px] pointer-coarse:w-[44px]";
const QUICK =
  "h-[36px] min-w-[44px] rounded-[10px] px-[10px] font-bold tabular-nums pointer-coarse:h-[44px]";
const DETAIL_LINK =
  "text-muted-foreground hover:text-foreground inline-flex items-center gap-[6px] text-base underline-offset-2 hover:underline pointer-coarse:min-h-[44px]";
const SOURCE_LINK =
  "text-link inline-flex items-center font-bold underline underline-offset-2 pointer-coarse:min-h-[44px]";

/** Goods with sections of their own in `ItemWithEffects`. */
const NON_BATTLE_TYPES: ItemType[] = [
  "FURNITURE",
  "MATERIAL",
  "COOKING",
  "MEAL",
  "CARD",
];

/** When a purchase limit starts again. */
const PURCHASE_PERIODS: Record<string, string> = {
  DAILY: "today (UTC)",
  WEEKLY: "this week, resets Monday (UTC)",
  MONTHLY: "this month, resets on the 1st (UTC)",
};

type ShopDiscount = { label: string; value: number };

interface BuyWindowProps {
  item: Item;
  userData: NonNullable<UserWithRelations>;
  /** Ryo price factor after the player's discounts. */
  ryoFactor: number;
  discounts: ShopDiscount[];
  /** What this shop calls its silver in a sentence. */
  silverName: string;
  /** Ways to earn silver, shown while the player is short of it. */
  silverRoutes?: ReactNode;
  /** The tutorial's first purchase: a short summary, its quantity set and details folded. */
  isStarterPurchase?: boolean;
  /** The tile that opened the window, focused again when it closes. */
  returnFocusRef: RefObject<HTMLElement | null>;
  onClose: () => void;
  onPurchased: (result: RouterOutputs["item"]["buy"], itemId: string) => void;
}
