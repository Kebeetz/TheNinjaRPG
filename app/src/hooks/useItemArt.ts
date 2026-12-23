import { useMemo } from "react";
import { api } from "@/app/_trpc/client";

/**
 * Pictures by item ID or by the unique item name, for lists whose own data names items
 * without their art. Hidden and removed items have none, and neither has any item until
 * the names are loaded.
 */
export const useItemArt = (enabled: boolean, key: "id" | "name" = "id") => {
  const { data } = api.item.getAllNames.useQuery(undefined, { enabled });
  return useMemo(
    () => new Map(data?.map((item) => [item[key], item.image] as const)),
    [data, key],
  );
};
