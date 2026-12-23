import type { ReactNode } from "react";
import type { RouterOutputs } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";

/** A check that must succeed before buying, with the way to run it again. */
export function PurchaseCheckError({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => unknown;
}) {
  return (
    <p role="alert" className="text-sm">
      {message}{" "}
      <Button
        variant="link"
        className="h-auto p-0 pointer-coarse:min-h-[44px]"
        onClick={() => void onRetry()}
      >
        Retry
      </Button>
    </p>
  );
}

/** Why the purchase limit keeps an item from being bought, unless the limit is used up. */
export function AllowanceError({
  allowance,
}: {
  allowance: {
    data?: RouterOutputs["item"]["getPurchaseAllowance"];
    isError: boolean;
    refetch: () => unknown;
  };
}) {
  if (allowance.isError)
    return (
      <PurchaseCheckError
        message="Could not load purchase limits."
        onRetry={allowance.refetch}
      />
    );
  if (allowance.data === null)
    return <PurchaseAlert>This item is no longer available.</PurchaseAlert>;
  return null;
}

/** A reason why the item cannot be bought as chosen, in red beside the controls. */
export function PurchaseAlert({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="text-sm text-red-700 dark:text-red-300">
      {children}
    </p>
  );
}
