import { X } from "lucide-react";

/** The filters that are on, each with its count, where that is known, and a way to take it off. */
export function FilterChips({
  chips,
  onClear,
  onTaken,
}: {
  chips: { key: string; label: string; count?: number; onRemove: () => void }[];
  onClear: () => void;
  /** A filter was taken off here, whose button leaves with the focus: move it on. */
  onTaken: () => void;
}) {
  if (chips.length === 0) return null;
  return (
    <fieldset
      aria-label="Filters on"
      className="text-foreground flex shrink-0 flex-wrap items-center gap-x-[6px]"
    >
      {chips.map((chip) => (
        <button
          key={chip.key}
          type="button"
          aria-label={`Remove filter ${chip.label}`}
          onClick={() => {
            chip.onRemove();
            onTaken();
          }}
          className="group focus-visible:ring-ring flex cursor-pointer items-center rounded-full outline-none focus-visible:ring-2 pointer-coarse:h-[44px]"
        >
          <span className="bg-muted group-hover:bg-muted/70 text-scaled-13 flex h-[30px] items-center gap-[6px] rounded-full pr-[10px] pl-[13px] font-bold">
            {chip.label}
            {chip.count !== undefined && (
              <span className="text-muted-foreground text-scaled-12 font-medium tabular-nums">
                {chip.count}
              </span>
            )}
            <X className="h-[14px] w-[14px]" aria-hidden />
          </span>
        </button>
      ))}
      <button
        type="button"
        aria-label="Clear filters"
        onClick={() => {
          onClear();
          onTaken();
        }}
        className="focus-visible:ring-ring text-scaled-13 h-[30px] cursor-pointer rounded-[8px] px-[8px] font-bold outline-none hover:underline focus-visible:ring-2 pointer-coarse:h-[44px]"
      >
        Clear
      </button>
    </fieldset>
  );
}
