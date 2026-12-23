"use client";

import { ChevronDown, X } from "lucide-react";
import { type ReactNode, useRef } from "react";
import { Button } from "@/components/ui/button";
import { NumberInput } from "@/components/ui/number-input";
import { SheetTitle } from "@/components/ui/sheet";
import type { Item } from "@/drizzle/schema";
import { useShopPurchase } from "@/hooks/useShopPurchase";
import Confirm from "@/layout/Confirm";
import ContentImage from "@/layout/ContentImage";
import ItemWithEffects from "@/layout/ItemWithEffects";
import { rarityLabel, rarityTextClass } from "@/layout/items/ItemCard";
import Loader from "@/layout/Loader";
import { ShopItemPreview } from "@/layout/ShopItemPreview";
import { BloodlineOdds } from "@/layout/shop/BloodlineOdds";
import {
  AllowanceError,
  PurchaseAlert,
  PurchaseCheckError,
} from "@/layout/shop/PurchaseNotices";
import { ShopPriceTag } from "@/layout/shop/ShopPriceTag";
import { itemPlaceName } from "@/libs/itemsPage";
import { cn } from "@/libs/shadui";
import type { ShopCurrency } from "@/libs/shop";
import { getShopStackPrice } from "@/libs/shop";
import { parseHtml } from "@/utils/parse";

/**
 * Everything about one item for sale, laid out like the backpack's inspector: art and rarity,
 * a description, a box with price, quantity, limits, discounts and Buy, then the full
 * stats below. Buying asks for confirmation; a rejected purchase keeps the dialog open
 * with the server's message.
 */
export function ShopInspector({
  item,
  wallet,
  villageId,
  discounts,
  silverCopy,
  silverRoutes,
  isStarterPurchase,
  onClose,
  onPurchased,
}: ShopInspectorProps) {
  const inspectorRef = useRef<HTMLElement>(null);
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
    costText,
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
    villageId,
    discounts,
    silverName: silverCopy.purchase,
    isStarterPurchase,
    viewRef: inspectorRef,
    onClose,
    onPurchased,
  });
  // The Buy button already says so before review; the open confirmation needs its own reason.
  const confirmLimitMessage =
    maxQuantity === 0 && !purchaseError
      ? "You have reached the purchase limit."
      : quantityLimitMessage;
  const itemPlace = itemPlaceName(item);
  const { ryoCost: unitRyoPrice } = getShopStackPrice(item, 1, ryoFactor);

  return (
    // A lesson pointing at Buy lights the whole item where the screen has room, else what
    // the purchase needs: the sheet sits outside the page's `ContentBox`.
    <section
      ref={inspectorRef}
      aria-label={item.name}
      data-spotlight-panel=""
      className="flex flex-col gap-3"
    >
      <div className="flex items-start gap-3">
        <span className="relative h-16 w-16 shrink-0">
          <ContentImage
            image={item.image}
            alt=""
            rarity={item.rarity}
            className="h-full w-full"
          />
        </span>
        <div className="min-w-0 flex-1">
          <SheetTitle className="font-bold">{item.name}</SheetTitle>
          <p className={cn("text-sm font-medium", rarityTextClass[item.rarity])}>
            {rarityLabel[item.rarity]} {item.itemType.toLowerCase()}
            {/* The kind of an accessory or keystone already says where it goes. */}
            {item.slot !== "NONE" &&
              itemPlace.toUpperCase() !== item.itemType &&
              ` · fits ${itemPlace}`}
          </p>
        </div>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Close item"
          className="h-9 w-9 shrink-0 pointer-coarse:h-[44px] pointer-coarse:w-[44px]"
          onClick={onClose}
        >
          <X className="h-5 w-5" />
        </Button>
      </div>
      <div data-spotlight-panel="" className="flex flex-col gap-3">
        {isStarterPurchase ? (
          <div className="text-sm">
            <p className="font-semibold">{unitRyoPrice.toLocaleString()} ryo each</p>
            <p>You have {wallet.ryo.toLocaleString()} ryo.</p>
            <p>Range: {item.range} tiles.</p>
            {item.destroyOnUse && <p>One is used up each time you throw it.</p>}
          </div>
        ) : (
          item.description && (
            <div data-reading-text className="text-muted-foreground text-sm">
              {parseHtml(item.description)}
            </div>
          )
        )}
        {item.itemType === "FURNITURE" && (
          <p className="text-sm">Furniture is delivered to your home storage.</p>
        )}
        {hasBloodlineRoll && <BloodlineOdds rollOdds={rollOdds} />}
        <div className="bg-card flex flex-col gap-2 rounded-lg border p-3">
          {isQuantityEntered ? (
            <ShopPriceTag
              prices={prices}
              missing={missing}
              silverLabel={silverCopy.catalog}
            />
          ) : (
            quantityRangeMessage && (
              <PurchaseAlert>{quantityRangeMessage}</PurchaseAlert>
            )
          )}
          {stackCapacity > 1 && (
            <div className="flex items-center justify-between gap-2 text-sm">
              <span className="font-semibold">How many</span>
              <span className="flex items-center gap-1.5">
                <Button
                  variant="outline"
                  size="icon"
                  className="h-9 w-9 pointer-coarse:h-[44px] pointer-coarse:w-[44px]"
                  aria-label="One less"
                  disabled={!isQuantityEntered || quantity <= 1}
                  onClick={() => setQuantity(Math.max(1, quantity - 1))}
                >
                  −
                </Button>
                <NumberInput
                  aria-label="How many to buy"
                  className="h-9 w-16 text-center tabular-nums pointer-coarse:h-[44px] pointer-coarse:px-1 pointer-coarse:text-[max(16px,calc(16px*var(--font-scale)))]"
                  min={1}
                  // The allowance can reset while typing. Keep the draft numeric so
                  // isQuantityValid can recheck it whenever the allowance changes.
                  max={stackCapacity}
                  value={quantity}
                  onValueChange={setQuantity}
                />
                <Button
                  variant="outline"
                  size="icon"
                  className="h-9 w-9 pointer-coarse:h-[44px] pointer-coarse:w-[44px]"
                  aria-label="One more"
                  disabled={!isQuantityEntered || quantity >= maxQuantity}
                  onClick={() => setQuantity(Math.min(maxQuantity, quantity + 1))}
                >
                  +
                </Button>
              </span>
            </div>
          )}
          {item.expireFromStoreAt && (
            <p className="text-muted-foreground text-xs">
              Leaves the shop on {item.expireFromStoreAt} (UTC)
            </p>
          )}
          {allowance.isPending && (
            <p className="text-muted-foreground text-xs">Checking purchase limits…</p>
          )}
          <AllowanceError allowance={allowance} />
          {limitText && <p className="text-muted-foreground text-xs">{limitText}</p>}
          {quantityLimitMessage && (
            <PurchaseAlert>{quantityLimitMessage}</PurchaseAlert>
          )}
          {missing.some(({ currency }) => currency === "silver") && silverRoutes}
          {discountText && (
            <p className="text-xs text-emerald-700 dark:text-emerald-300">
              {discountText}
            </p>
          )}
          {purchaseError && <PurchaseAlert>{purchaseError}</PurchaseAlert>}
          <Confirm
            id={isStarterPurchase ? "tutorial-itemshop-confirmPurchase" : undefined}
            title={`Buy ${item.name}?`}
            proceed_label={`Buy for ${costText}`}
            proceed_loading_label="Buying…"
            isLoading={isPurchasing}
            guardsSecondPress
            keepOpenOnAccept
            disabled={!canBuy}
            confirmDisabled={!canBuy}
            onClose={clearPurchaseError}
            button={
              <Button
                id={isStarterPurchase ? "tutorial-itemshop-buy" : undefined}
                className="h-11 w-full pointer-coarse:h-[44px]"
                disabled={!canBuy}
              >
                {buyLabel}
              </Button>
            }
            onAccept={(event) => {
              event.preventDefault();
              buy();
            }}
          >
            <p>
              Buy{" "}
              <b>
                {quantity > 1 ? `${quantity}× ` : ""}
                {item.name}
              </b>{" "}
              for <b>{costText}</b>?
            </p>
            {shortfall ? (
              <PurchaseAlert>{shortfall}</PurchaseAlert>
            ) : (
              <p className="text-muted-foreground text-sm">{outcomeText}</p>
            )}
            <AllowanceError allowance={allowance} />
            {!canReviewRollOdds &&
              (rollOdds.isFetching ? (
                <Loader explanation="Loading your possible bloodlines" />
              ) : (
                <PurchaseCheckError
                  message={
                    rollOdds.isError || !rollOdds.data?.length
                      ? "Could not load bloodline odds."
                      : "No bloodlines are currently available for this roll."
                  }
                  onRetry={rollOdds.refetch}
                />
              ))}
            {confirmLimitMessage && (
              <PurchaseAlert>{confirmLimitMessage}</PurchaseAlert>
            )}
            {purchaseError && <PurchaseAlert>{purchaseError}</PurchaseAlert>}
          </Confirm>
        </div>
      </div>
      {isStarterPurchase ? (
        <details className="group bg-muted/40 rounded-md border">
          <summary className="text-primary flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-2 px-3 font-semibold [&::-webkit-details-marker]:hidden">
            Advanced item details
            <ChevronDown
              className="h-[16px] w-[16px] shrink-0 group-open:rotate-180 motion-safe:transition-transform"
              aria-hidden
            />
          </summary>
          <ItemWithEffects
            item={item}
            hideTitle
            hideImage
            showEdit="item"
            showStatistic="item"
            shopRyoPrice={unitRyoPrice}
          />
        </details>
      ) : (
        <section aria-label="Details" className="bg-card rounded-lg border">
          <h3 className="px-3 pt-2 text-sm font-semibold">Details</h3>
          <div className="p-2">
            {/* The header above already shows the description. */}
            <ItemWithEffects
              item={{ ...item, description: "" }}
              key={item.id}
              notice={<ShopItemPreview item={item} />}
              hideTitle
              hideImage
              hideDates
              showEdit="item"
              showStatistic="item"
              shopRyoPrice={unitRyoPrice}
            />
          </div>
        </section>
      )}
    </section>
  );
}

interface ShopInspectorProps {
  item: Item;
  wallet: Record<ShopCurrency, number>;
  villageId: string | null;
  discounts: { label: string; value: number }[];
  silverCopy: { catalog: string; purchase: string };
  /** Ways to earn silver, shown while the player is short of it. */
  silverRoutes?: ReactNode;
  /** The tutorial's first purchase: a short summary, its quantity set and details folded. */
  isStarterPurchase?: boolean;
  onClose: () => void;
  onPurchased: (itemId: string) => void;
}
