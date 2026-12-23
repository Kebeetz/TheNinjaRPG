import { Gem, Star } from "lucide-react";
import { RyoAmount } from "@/layout/items/RyoAmount";
import type { ShopCurrency, ShopPrice } from "@/libs/shop";
import { missingForPrices } from "@/libs/shop";

/**
 * What an item costs in each of its currencies and, only when the player cannot pay it, how
 * much is missing. One line is kept free for that, so prices align along a row unless a
 * shortfall in two currencies wraps.
 */
export function ShopPriceTag({
  prices,
  wallet,
  silverLabel,
}: {
  prices: ShopPrice[];
  wallet: Record<ShopCurrency, number>;
  silverLabel: string;
}) {
  const missing = missingForPrices(prices, wallet);
  const inWords = ({ currency, amount }: ShopPrice) =>
    `${amount.toLocaleString()} ${currency === "silver" ? silverLabel : currency}`;
  return (
    <span className="block pt-[2px]">
      <span className="text-card-foreground flex flex-wrap items-center gap-x-[10px] text-base">
        {prices.map((price) => {
          if (price.currency === "ryo")
            return <RyoAmount key="ryo" amount={price.amount} isSmall />;
          const Icon = price.currency === "rep" ? Star : Gem;
          return (
            <span
              key={price.currency}
              className="inline-flex items-center gap-[5px] font-bold tabular-nums"
            >
              <Icon className="h-[16px] w-[16px] shrink-0" aria-hidden />
              {inWords(price)}
            </span>
          );
        })}
      </span>
      {/* The theme's own red is too light for small text on the tinted tiles. */}
      <span className="block min-h-[1.27em] font-semibold text-red-700 dark:text-red-300">
        {missing.length > 0 && `Need ${missing.map(inWords).join(", ")} more`}
      </span>
    </span>
  );
}
