import { vi } from "bun:test";
import type { ReactNode } from "react";
import * as client from "@/app/_trpc/client";
import * as craftingCache from "@/hooks/useCraftingCacheUpdate";
import * as itemDetails from "@/layout/items/ItemDetails";
import * as modal from "@/layout/Modal";

/** Flatten the catalog's modal and leave out item details; restored by `vi.restoreAllMocks()`. */
export const stubCraftingCatalog = () => {
  stubCraftingCache();
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({}),
    occupation: {
      craftItem: {
        useMutation: () => ({ mutate: vi.fn(), isPending: false }),
      },
    },
  });
  vi.spyOn(modal, "default").mockImplementation(
    ({
      children,
      isOpen,
      proceed_label,
      proceedDisabled,
    }: {
      children: ReactNode;
      isOpen: boolean;
      proceed_label?: string | null;
      proceedDisabled?: boolean;
    }) =>
      isOpen ? (
        <div>
          {children}
          {proceed_label && (
            <button type="button" disabled={proceedDisabled}>
              {proceed_label}
            </button>
          )}
        </div>
      ) : null,
  );
  vi.spyOn(itemDetails, "ItemDetails").mockImplementation(() => <></>);
};

/** Replace the craft's cache reconciliation, whose query keys need the real tRPC proxy. */
export const stubCraftingCache = () =>
  vi.spyOn(craftingCache, "useCraftingCacheUpdate").mockReturnValue({
    prepareCraftUpdate: vi.fn(),
    updateCraft: vi.fn(async () => {}),
  } as never);
