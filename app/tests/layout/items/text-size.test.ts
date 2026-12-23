import { expect, it } from "bun:test";
import { cn } from "@/libs/shadui";

it("merges scaled text as a size with its line height, never as a colour", () => {
  expect(cn("text-scaled-13/18 text-muted-foreground", "text-scaled-11")).toBe(
    "text-muted-foreground text-scaled-11",
  );
  expect(cn("text-scaled-12.5 text-foreground", "text-primary text-sm")).toBe(
    "text-primary text-sm",
  );
  expect(cn("leading-4", "leading-scaled-18")).toBe("leading-scaled-18");
  expect(cn("leading-4", "text-scaled-13/18")).toBe("text-scaled-13/18");
});
