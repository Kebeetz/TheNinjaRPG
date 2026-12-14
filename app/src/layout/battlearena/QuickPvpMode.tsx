"use client";

import { Swords } from "lucide-react";
import { useRef } from "react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import {
  DAILY_PVP_SILVER_CAP,
  QUICK_PVP_PARTICIPATION_SILVER,
  QUICK_PVP_REQUIRED_RANK,
  QUICK_PVP_WIN_SILVER,
} from "@/drizzle/constants";
import {
  useJoinQuickPvp,
  useLeaveQuickPvp,
  useQuickPvpSwitch,
} from "@/hooks/useQuickPvp";
import Loader from "@/layout/Loader";
import { WakeConfirmation } from "@/layout/WakeConfirmation";
import { hasRequiredRank } from "@/libs/rank";
import { canManageQuickPvp } from "@/utils/permissions";
import { useRequiredUserDataSelector } from "@/utils/UserContext";

/** Present queue entry/exit, shared Silver progress and the authorized staff availability switch. */
export function QuickPvpMode() {
  const { data: user } = useRequiredUserDataSelector((u) => ({
    rank: u.rank,
    role: u.role,
  }));
  const { data, error, refetch } = api.quickPvp.status.useQuery(undefined, {
    staleTime: 15000,
    refetchInterval: 15000,
  });
  const eligible = !!user && hasRequiredRank(user.rank, QUICK_PVP_REQUIRED_RANK);
  const canJoin = eligible && !!data?.enabled && !data.inQueue;
  const join = useJoinQuickPvp(canJoin);
  const leave = useLeaveQuickPvp();
  const toggle = useQuickPvpSwitch();
  const joinButton = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const retry = error && (
    <Button variant="outline" onClick={() => void refetch()}>
      Retry loading Quick PvP
    </Button>
  );
  if (!data && retry) return retry;
  if (!data || !user) return <Loader explanation="Loading Quick PvP" />;
  const action = data.inQueue ? leave : join;
  return (
    <section
      aria-label="Quick PvP"
      className="bg-card flex flex-col gap-3 rounded-xl border p-4"
    >
      <h2
        ref={heading}
        tabIndex={-1}
        className="flex items-center gap-2 text-base font-bold"
      >
        <Swords className="h-5 w-5" aria-hidden />
        Quick PvP
      </h2>
      <p>
        Fight any Chunin or higher, including outlaws and your own village. Both players
        fight at maximum stats and masteries with their own jutsu, equipment, bloodline,
        elements and Sage Mode when matched.
      </p>
      <p className="font-semibold">
        Open-world PvP consequences apply. Items can be consumed, gear wears down and
        defeat can send you to hospital.
      </p>
      <p>
        Earn {QUICK_PVP_WIN_SILVER} Seichi Silver for a win or{" "}
        {QUICK_PVP_PARTICIPATION_SILVER} for any other result. Quest rewards are
        separate.
      </p>
      <p className="text-muted-foreground">
        PvP Silver today · {data.earned} / {DAILY_PVP_SILVER_CAP} · Resets at midnight
        UTC
      </p>
      <p role="status">
        {data.enabled ? `${data.count} in queue` : "Queue closed"}
        {data.inQueue
          ? " · Finding an opponent…"
          : !eligible
            ? " · Requires Chunin or higher"
            : ""}
      </p>
      {retry}
      <Button
        ref={joinButton}
        disabled={join.isPending || leave.isPending || (!data.inQueue && !canJoin)}
        onClick={data.inQueue ? () => leave.mutate() : join.start}
      >
        {action.isPending
          ? data.inQueue
            ? "Leaving…"
            : "Joining…"
          : data.inQueue
            ? "Leave queue"
            : "Find quick match"}
      </Button>
      {action.data && !action.data.success && <p role="alert">{action.data.message}</p>}
      <WakeConfirmation
        action="join Quick PvP"
        isPending={join.isPending}
        getReturnFocus={() => {
          const button = joinButton.current;
          return button?.isConnected && !button.disabled ? button : heading.current;
        }}
        {...join.wakeConfirmation}
      />
      {canManageQuickPvp(user.role) && (
        <Button
          variant="outline"
          disabled={toggle.isPending}
          onClick={() => toggle.mutate({ enabled: !data.enabled })}
        >
          {data.enabled ? "Disable Quick PvP and clear queue" : "Enable Quick PvP"}
        </Button>
      )}
    </section>
  );
}
