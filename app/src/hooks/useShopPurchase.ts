import { type RefObject, useRef, useState } from "react";
import { api } from "@/app/_trpc/client";
import { EXPRESS_TRIALS_SHURIKEN } from "@/drizzle/constants";
import type { Item } from "@/drizzle/schema";
import { useShopPurchaseCacheUpdate } from "@/hooks/useShopPurchaseCacheUpdate";
import { useShopPurchaseChecks } from "@/hooks/useShopPurchaseChecks";
import type { ShopCurrency, ShopPrice } from "@/libs/shop";
import {
  missingForPrices,
  shopCurrencyName,
  shopItemDiscountFactor,
  shopItemPrices,
} from "@/libs/shop";
import { showMutationToast } from "@/libs/toast";

/**
 * One item's purchase, shared by the phone's sheet and the wide shop's window: the chosen
 * quantity, its price, every reason why it cannot be bought and the purchase itself. Mount
 * it once per item, so each opens with its own quantity.
 */
export const useShopPurchase = ({
  item,
  wallet,
  villageId,
  discounts,
  silverName,
  isStarterPurchase = false,
  viewRef,
  onClose,
  onPurchased,
}: {
  item: Item;
  wallet: Record<ShopCurrency, number>;
  villageId: string | null;
  discounts: { label: string; value: number }[];
  /** What this shop calls its silver in a sentence. */
  silverName: string;
  /** The tutorial's first purchase opens with its quantity set. */
  isStarterPurchase?: boolean;
  /** The view that shows a refusal; once it is gone, the reply comes as a toast. */
  viewRef: RefObject<HTMLElement | null>;
  onClose: () => void;
  onPurchased: (itemId: string) => void;
}) => {
  const [quantity, setQuantity] = useState(
    isStarterPurchase && item.canStack ? EXPRESS_TRIALS_SHURIKEN : 1,
  );
  const [purchaseError, setPurchaseError] = useState<string | null>(null);
  // Set as the purchase is sent, so a second press before the next render cannot buy twice.
  const isPurchaseSent = useRef(false);

  const checks = useShopPurchaseChecks(item);
  const { isPurchasing, allowance, maxQuantity, canReviewRollOdds } = checks;
  const { preparePurchaseUpdate, updatePurchase } = useShopPurchaseCacheUpdate(
    item,
    allowance.data?.limit != null ? "item" : "none",
  );
  const { mutate: purchase } = api.item.buy.useMutation({
    // Without a connection it fails at once instead of buying unasked on reconnect.
    networkMode: "always",
    onMutate: preparePurchaseUpdate,
    onSuccess: (data, variables, snapshot) => {
      // A catalog refresh or a rotation can unmount the inline error before the reply.
      showMutationToast(data, { hideError: !!viewRef.current });
      if (data.success) {
        updatePurchase(data, snapshot);
        // Only the view that submitted the purchase may close itself.
        if (viewRef.current) onClose();
        onPurchased(variables.itemId);
      } else {
        setPurchaseError(data.message);
        void allowance.refetch();
      }
    },
    onSettled: () => {
      isPurchaseSent.current = false;
    },
  });

  // NumberInput keeps an invalid draft and reports NaN until the player corrects it.
  const isQuantityEntered = Number.isFinite(quantity);
  const isQuantityValid =
    !!allowance.data &&
    !allowance.isError &&
    Number.isInteger(quantity) &&
    quantity >= 1 &&
    quantity <= maxQuantity;

  const ryoFactor = shopItemDiscountFactor(discounts);
  const prices = isQuantityEntered ? shopItemPrices(item, ryoFactor, quantity) : [];
  const missing = missingForPrices(prices, wallet);
  const amounts = (list: ShopPrice[]) =>
    list
      .map(
        ({ currency, amount }) =>
          `${amount.toLocaleString()} ${shopCurrencyName(currency, silverName)}`,
      )
      .join(", ");
  const canBuy =
    missing.length === 0 && isQuantityValid && canReviewRollOdds && !isPurchasing;
  const costText = amounts(prices);
  const shortfall = missing.length > 0 ? `Need ${amounts(missing)} more` : null;
  // The price floor caps the discounts, so show what the price actually gets.
  const totalDiscount = Math.round((1 - ryoFactor) * 100);
  const limit = allowance.data?.limit != null ? allowance.data : null;

  const buy = () => {
    if (!canBuy || isPurchaseSent.current) return;
    isPurchaseSent.current = true;
    setPurchaseError(null);
    purchase({ itemId: item.id, stack: quantity, villageId });
  };

  return {
    ...checks,
    quantity,
    setQuantity,
    isQuantityEntered,
    ryoFactor,
    prices,
    missing,
    canBuy,
    buy,
    purchaseError,
    clearPurchaseError: () => setPurchaseError(null),
    /** Names each amount with its currency, as in a sentence. */
    amounts,
    costText,
    shortfall,
    buyLabel: isPurchasing
      ? "Buying…"
      : maxQuantity === 0
        ? "Limit reached"
        : !isQuantityEntered
          ? "Buy"
          : (shortfall ?? `Buy for ${costText}`),
    /** What stays of the balance, before the player confirms. */
    outcomeText: `You will have ${amounts(
      prices.map(({ currency, amount }) => ({
        currency,
        amount: wallet[currency] - amount,
      })),
    )} left. Purchases cannot be undone.`,
    /** Which numbers fit, while the field holds none of them. */
    quantityRangeMessage:
      isQuantityEntered || maxQuantity === 0
        ? null
        : maxQuantity === 1
          ? "Enter 1 to buy this item."
          : `Enter a whole number from 1 to ${maxQuantity}.`,
    quantityLimitMessage:
      isQuantityEntered && maxQuantity > 0 && quantity > maxQuantity
        ? `Quantity exceeds the current limit of ${maxQuantity}.`
        : null,
    limitText: limit
      ? `Bought ${limit.purchased} of ${limit.limit} ${
          limit.period === "WEEKLY"
            ? "this week · resets Monday (UTC)"
            : limit.period === "MONTHLY"
              ? "this month · resets on the 1st (UTC)"
              : "today (UTC)"
        }`
      : null,
    discountText:
      totalDiscount > 0 && prices.some(({ currency }) => currency === "ryo")
        ? `Ryo discount −${totalDiscount}% · ${discounts
            .map((discount) => discount.label)
            .join(", ")}`
        : null,
  };
};
