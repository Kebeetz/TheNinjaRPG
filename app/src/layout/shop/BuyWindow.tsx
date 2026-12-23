"use client";

import {
  BarChartBig,
  ChevronDown,
  MessageSquarePlus,
  SquarePen,
  X,
} from "lucide-react";
import type { ReactNode, RefObject } from "react";
import { useRef } from "react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { NumberInput } from "@/components/ui/number-input";
import type { Item } from "@/drizzle/schema";
import { useIsSecondPress, useSecondPressGuard } from "@/hooks/useSecondPressGuard";
import { useShopPurchase } from "@/hooks/useShopPurchase";
import { CHOSEN, MAIN_ACTION, WINDOW, WINDOW_BODY } from "@/layout/items/controls";
import { GoodDetails } from "@/layout/items/GoodDetails";
import { ItemDetails, ItemHeading } from "@/layout/items/ItemDetails";
import Link from "@/layout/Link";
import { ShopItemPreview } from "@/layout/ShopItemPreview";
import { BloodlineOdds } from "@/layout/shop/BloodlineOdds";
import {
  AllowanceError,
  PurchaseAlert,
  PurchaseCheckError,
} from "@/layout/shop/PurchaseNotices";
import { ShopPriceTag } from "@/layout/shop/ShopPriceTag";
import { getTotalItemQuantity } from "@/libs/crafting";
import { isEquipment, isGoodsItem } from "@/libs/itemStats";
import { cn } from "@/libs/shadui";
import type { ShopCurrency, ShopPrice } from "@/libs/shop";
import {
  getMaxAffordableQuantity,
  getShopWallet,
  shopItemPrices,
  shopQuickAmounts,
} from "@/libs/shop";
import { SHOP_ART_WIDTH } from "@/libs/shopCatalog";
import type { UserWithRelations } from "@/routers/profile";
import { canChangeContent, getContentRole, isStaffRole } from "@/utils/permissions";
import { formatConjunctionList } from "@/utils/string";

/**
 * The wide shop's window for one item: its picture and details, beside the gear worn in its
 * place, over a foot that stays in view with the price, how many to buy and Buy. It is the
 * confirmation too, so the foot says what stays of the balance. A refused purchase keeps it
 * open with the server's message. The parent mounts it per item, so each opens with its own
 * quantity.
 */
export function BuyWindow({
  item,
  userData,
  discounts,
  silverCopy,
  silverRoutes,
  isStarterPurchase = false,
  returnFocusRef,
  fallbackFocusRef,
  onClose,
  onPurchased,
}: BuyWindowProps) {
  const contentRef = useRef<HTMLDivElement>(null);
  // The window opens under the finger or key that pressed the tile.
  const secondPressGuard = useSecondPressGuard();
  const wallet = getShopWallet(userData);
  const {
    isPurchasing,
    allowance,
    stackCapacity,
    maxQuantity,
    hasBloodlineRoll,
    rollOdds,
    canReviewRollOdds,
    quantity,
    setQuantity,
    isQuantityEntered,
    ryoFactor,
    prices,
    missing,
    canBuy,
    buy,
    purchaseError,
    clearPurchaseError,
    amounts,
    shortfall,
    buyLabel,
    outcomeText,
    quantityRangeMessage,
    quantityLimitMessage,
    limitText,
    discountText,
  } = useShopPurchase({
    item,
    wallet,
    villageId: userData.villageId,
    discounts,
    silverName: silverCopy.purchase,
    isStarterPurchase,
    viewRef: contentRef,
    onClose,
    onPurchased,
  });
  // A pressed Retry leaves the page while its check runs, and the window takes the focus, as
  // it does when Buy is pressed: a second Enter must not buy before the player has read what
  // the check found, or why the purchase was refused or failed.
  const isSecondPress = useIsSecondPress(
    `${!!allowance.data && !allowance.isError && canReviewRollOdds} ${isPurchasing}`,
  );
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
  const role = getContentRole(userData);

  const unitPrices = shopItemPrices(item, ryoFactor);
  const affordable = getMaxAffordableQuantity(wallet, item, ryoFactor, maxQuantity);
  // Odds that could not load say so themselves, with a Retry of their own.
  const hasEmptyRoll =
    !rollOdds.isFetching &&
    !rollOdds.isError &&
    !!rollOdds.data?.some((roll) => roll.outcomes.length === 0);

  return (
    <Dialog open onOpenChange={(open) => !open && !isPurchasing && onClose()}>
      <DialogContent
        // A lesson pointing at Buy keeps the whole window readable and stands beside it.
        data-modal=""
        data-spotlight-panel=""
        className={cn(WINDOW, "sm:max-w-[560px] md:max-w-[560px]", SHORT_SCREEN_WINDOW)}
        showCloseButton={false}
        aria-describedby={undefined}
        aria-busy={isPurchasing}
        {...secondPressGuard}
        // The window itself takes the focus, so no control opens with a focus ring.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement | null)?.focus();
        }}
        onCloseAutoFocus={(event) => {
          if (returnFocusRef.current?.isConnected) {
            event.preventDefault();
            returnFocusRef.current.focus();
          } else if (fallbackFocusRef.current) {
            event.preventDefault();
            fallbackFocusRef.current.focus({ preventScroll: true });
          }
        }}
        // Enter buys straight after opening; a focused control keeps its own Enter.
        onKeyDown={(event) => {
          if (
            event.key === "Enter" &&
            !event.repeat &&
            !isSecondPress(event.nativeEvent) &&
            event.target === event.currentTarget
          )
            buy();
        }}
      >
        <div
          ref={contentRef}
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
              <div className="text-scaled-13/18">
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
                  <ShopItemDetails item={item} role={role} />
                </div>
              </details>
            </>
          ) : (
            <ShopItemDetails item={item} role={role} isCompared />
          )}
          {/* They unfold to any length, which in the foot could push Buy off the window. */}
          {maxQuantity > 0 &&
            missing.some(({ currency }) => currency === "silver") &&
            silverRoutes}
        </div>
        {/* Not a form: Enter in the quantity field must not buy, as an on-screen keyboard
            can cover the price. */}
        <div
          data-spotlight-panel=""
          className="border-input/50 bg-card -mx-[16px] flex shrink-0 flex-col gap-[10px] border-t px-[16px] pt-[12px]"
        >
          <div className="flex flex-wrap items-start justify-between gap-x-[14px] gap-y-[2px]">
            {isQuantityEntered ? (
              <span className="flex flex-wrap items-center gap-x-[12px]">
                <ShopPriceTag
                  prices={prices}
                  missing={missing}
                  silverLabel={silverCopy.catalog}
                />
                {(quantity > 1 || isStarterPurchase) && (
                  <span className={NOTE}>{amounts(unitPrices)} each</span>
                )}
              </span>
            ) : (
              quantityRangeMessage && (
                <PurchaseAlert>{quantityRangeMessage}</PurchaseAlert>
              )
            )}
            {unitPrices.length > 0 && (
              <span className={NOTE}>
                You have{" "}
                {formatConjunctionList(
                  unitPrices.map(({ currency }) =>
                    amounts([{ currency, amount: wallet[currency] }]),
                  ),
                )}
              </span>
            )}
          </div>
          {discountText && (
            <p className="text-scaled-12/16 text-emerald-700 dark:text-emerald-300">
              {discountText}
            </p>
          )}
          {stackCapacity > 1 && (
            <QuantityPicker
              quantity={quantity}
              stackCapacity={stackCapacity}
              maxQuantity={maxQuantity}
              // The first purchase of a new player keeps to the plain stepper.
              quickAmounts={
                isStarterPurchase ? [] : shopQuickAmounts(maxQuantity, affordable)
              }
              affordable={isStarterPurchase ? undefined : affordable}
              onChange={(next) => {
                // Another quantity is another purchase, which the refusal says nothing about.
                clearPurchaseError();
                setQuantity(next);
              }}
            />
          )}
          {allowance.isPending && <p className={NOTE}>Checking purchase limits…</p>}
          <AllowanceError allowance={allowance} />
          {limitText && <p className={NOTE}>{limitText}</p>}
          {quantityLimitMessage && (
            <PurchaseAlert>{quantityLimitMessage}</PurchaseAlert>
          )}
          {hasEmptyRoll && (
            <PurchaseCheckError
              message="No bloodlines are currently available for this roll."
              onRetry={rollOdds.refetch}
            />
          )}
          {maxQuantity > 0 && missing.length > 0 && (
            <CurrencySources missing={missing} bank={userData.bank} />
          )}
          {isQuantityEntered && maxQuantity > 0 && !shortfall && (
            <p className={NOTE}>{outcomeText}</p>
          )}
          {purchaseError && <PurchaseAlert>{purchaseError}</PurchaseAlert>}
          <Button
            type="button"
            id={
              isStarterPurchase
                ? "tutorial-itemshop-confirmPurchase-proceed"
                : undefined
            }
            disabled={!canBuy}
            onClick={(event) => {
              // Buy is off while the purchase runs, which would drop the focus out of the window.
              event.currentTarget.closest<HTMLElement>("[role=dialog]")?.focus();
              buy();
            }}
            className="text-scaled-14 h-auto min-h-[44px] w-full rounded-[12px] font-bold whitespace-normal"
          >
            {buyLabel}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** What the item does and what it is for, with the statistics and staff links. */
function ShopItemDetails({
  item,
  role,
  isCompared,
}: {
  item: Item;
  role: ReturnType<typeof getContentRole>;
  isCompared?: boolean;
}) {
  // The foot gives the price and the purchase limit.
  const details = { ...item, inShop: false };
  const canEdit = canChangeContent(role);
  const EditIcon = canEdit ? SquarePen : MessageSquarePlus;
  return (
    <>
      <ItemDetails
        item={details}
        isCompared={isCompared}
        facts={
          isGoodsItem(item) ? <GoodDetails item={details} evolutions={[]} /> : undefined
        }
      />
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

/** How many to buy: one at a time, typed, or a quick amount up to what the player can pay. */
function QuantityPicker({
  quantity,
  stackCapacity,
  maxQuantity,
  quickAmounts,
  affordable,
  onChange,
}: {
  /** Not a number while the field is empty or holds no whole number of the stack. */
  quantity: number;
  stackCapacity: number;
  /** What the purchase limit leaves of the stack at the moment. */
  maxQuantity: number;
  quickAmounts: number[];
  /** The most the player can pay for; without it there is no Max. */
  affordable?: number;
  onChange: (quantity: number) => void;
}) {
  const isEntered = Number.isFinite(quantity);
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
          disabled={!isEntered || quantity <= 1}
          onClick={() => onChange(Math.max(1, quantity - 1))}
        >
          −
        </Button>
        <NumberInput
          aria-label="How many to buy"
          className="h-[36px] w-[64px] rounded-[10px] text-center font-bold tabular-nums pointer-coarse:h-[44px] pointer-coarse:px-1 pointer-coarse:text-[max(16px,calc(16px*var(--font-scale)))]"
          min={1}
          // The limit can reset while typing. The draft stays a number, so it is checked
          // again whenever the limit changes.
          max={stackCapacity}
          enterKeyHint="done"
          value={quantity}
          onValueChange={onChange}
          onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
        />
        <Button
          type="button"
          variant="outline"
          size="icon"
          className={STEP}
          aria-label="One more"
          disabled={!isEntered || quantity >= maxQuantity}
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
              aria-pressed={quantity === amount}
              className={cn(QUICK, quantity === amount && CHOSEN)}
              onClick={() => onChange(amount)}
            >
              {amount}
            </Button>
          ))}
          <Button
            type="button"
            variant="outline"
            disabled={affordable === 0}
            aria-pressed={quantity === affordable}
            className={cn(QUICK, quantity === affordable && CHOSEN)}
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

/** Where to get the ryo or reputation the player is short of. */
function CurrencySources({ missing, bank }: { missing: ShopPrice[]; bank: number }) {
  const isShortOf = (currency: ShopCurrency) =>
    missing.some((entry) => entry.currency === currency);
  if (!isShortOf("ryo") && !isShortOf("rep")) return null;
  return (
    <p className="text-scaled-13/18 flex flex-wrap items-center gap-x-[12px]">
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
  );
}

/** A phone held sideways scrolls the whole window, as its foot would leave no room. */
const SHORT_SCREEN_WINDOW = "[@media(max-height:500px)]:overflow-y-auto";
const SHORT_SCREEN_BODY =
  "[@media(max-height:500px)]:flex-none [@media(max-height:500px)]:overflow-visible";

/** The size of the window's picture. */
const BIG_ART = "h-[128px] w-[128px]";

const NOTE = "text-muted-foreground text-scaled-12/16 font-normal";
const STEP =
  "h-[36px] w-[36px] rounded-[10px] text-lg pointer-coarse:h-[44px] pointer-coarse:w-[44px]";
const QUICK =
  "h-[36px] min-w-[44px] rounded-[10px] px-[10px] font-bold tabular-nums pointer-coarse:h-[44px]";
const DETAIL_LINK =
  "text-muted-foreground hover:text-foreground inline-flex items-center gap-[6px] text-scaled-12 underline-offset-2 hover:underline pointer-coarse:min-h-[44px]";
const SOURCE_LINK =
  "text-link inline-flex items-center font-bold underline underline-offset-2 pointer-coarse:min-h-[44px]";

interface BuyWindowProps {
  item: Item;
  userData: NonNullable<UserWithRelations>;
  discounts: { label: string; value: number }[];
  /** What this shop calls its silver on a price and in a sentence. */
  silverCopy: { catalog: string; purchase: string };
  /** Ways to earn silver, shown under the details while the player is short of it. */
  silverRoutes?: ReactNode;
  /** The tutorial's first purchase: a short summary, its quantity set and details folded. */
  isStarterPurchase?: boolean;
  /** The tile that opened the window, focused again when it closes. */
  returnFocusRef: RefObject<HTMLElement | null>;
  /** Takes the focus when a purchase has removed that tile from the list. */
  fallbackFocusRef: RefObject<HTMLElement | null>;
  onClose: () => void;
  onPurchased: (itemId: string) => void;
}
