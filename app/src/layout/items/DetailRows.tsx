import { cn } from "@/libs/shadui";

/**
 * Labels with their values in two columns; with `hasFluidColumns` in one where two would be
 * too narrow to read.
 */
export function DetailRows({
  rows,
  hasFluidColumns = false,
}: {
  rows: { label: string; value: string }[];
  hasFluidColumns?: boolean;
}) {
  if (rows.length === 0) return null;
  return (
    <dl
      className={cn(
        "grid gap-x-[16px] gap-y-[6px]",
        hasFluidColumns
          ? "grid-cols-[repeat(auto-fit,minmax(min(100%,max(9rem,calc(50%-8px))),1fr))]"
          : "grid-cols-2",
      )}
    >
      {rows.map((row, index) => (
        // Rows can repeat, such as two upgrades of one kind that are not in use.
        <div
          key={`${row.label}-${index}`}
          className="text-scaled-12.5/17 flex min-w-0 justify-between gap-[6px]"
        >
          <dt className="text-muted-foreground">{row.label}</dt>
          <dd className="text-right font-bold">{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}
