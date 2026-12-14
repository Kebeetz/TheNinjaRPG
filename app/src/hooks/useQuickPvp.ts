import { useEffect, useRef } from "react";
import { api, type RouterOutputs } from "@/app/_trpc/client";
import { useNavigationRouter } from "@/hooks/navigation";
import { useWakeConfirmationSetting } from "@/hooks/sleep";
import { useSingleFlight } from "@/hooks/useSingleFlight";
import { WAKE_CONFIRMATION_REQUIRED } from "@/libs/actionReadiness";
import { showMutationToast } from "@/libs/toast";
import { pushToCombat } from "@/utils/routing";
import { useUserDataSelector } from "@/utils/UserContext";

/** Reconcile a confirmed entry or exit with the profile captured before the action. */
const useQuickQueueMutationOptions = (action: "join" | "leave") => {
  const utils = api.useUtils();
  const { prepareUserUpdate, updateUser, refreshUser } = useUserDataSelector(
    (u) => u.userId,
  );
  return {
    onMutate: prepareUserUpdate,
    onSuccess: (
      data: RouterOutputs["quickPvp"]["join"],
      _input: unknown,
      revision: number | undefined,
    ) => {
      showMutationToast(data, { hideSuccess: true });
      if (data.success || data.userRecovery) void updateUser(data, { revision });
      if (action === "join" && data.message === WAKE_CONFIRMATION_REQUIRED)
        void refreshUser();
    },
    onSettled: async (data: RouterOutputs["quickPvp"]["join"] | undefined) => {
      await Promise.all([
        utils.quickPvp.status.invalidate(),
        utils.raids.getQueuedActivity.invalidate(),
        !data || (action === "leave" && !data.success)
          ? utils.profile.getUser.invalidate()
          : undefined,
      ]);
    },
  };
};

export const useLeaveQuickPvp = () =>
  api.quickPvp.leave.useMutation(useQuickQueueMutationOptions("leave"));

/** Hold an explicit join for the character who opened the wake confirmation. */
export const useJoinQuickPvp = (canJoin: boolean) => {
  const { data: actor } = useUserDataSelector((user) => ({
    userId: user.userId,
    status: user.status,
    autoWakeUp: user.autoWakeUp,
  }));
  const [confirmWake] = useWakeConfirmationSetting();
  const join = api.quickPvp.join.useMutation(useQuickQueueMutationOptions("join"));
  const flight = useSingleFlight();
  const wakePrompt = useSingleFlight<{ userId: string }>();
  const shouldConfirm = confirmWake && actor?.status === "ASLEEP" && actor.autoWakeUp;
  const { pending, release } = wakePrompt;
  const wakeRequest =
    ((canJoin && shouldConfirm) || flight.isPending) &&
    pending?.userId === actor?.userId
      ? pending
      : null;
  useEffect(() => {
    if (pending && !wakeRequest) release(pending);
  }, [pending, wakeRequest, release]);

  const dispatch = (confirmedWake = false) => {
    const input = confirmWake && !confirmedWake ? { preventAutoWake: true } : undefined;
    // The global mutation handler reports transport errors. Release the claim for retry.
    void flight.run(true, () => join.mutateAsync(input)).catch(() => undefined);
  };

  return {
    data: join.data,
    isPending: join.isPending || flight.isPending,
    start: () => {
      if (!actor || !canJoin || flight.current() || wakePrompt.current()) return;
      if (shouldConfirm) wakePrompt.claim({ userId: actor.userId });
      else dispatch();
    },
    wakeConfirmation: {
      open: !!wakeRequest,
      onCancel: () => wakePrompt.release(),
      onConfirm: () => {
        if (wakeRequest && wakePrompt.owns(wakeRequest)) dispatch(true);
      },
    },
  };
};

/** The global queue notice keeps matchmaking active away from the Arena. */
export const useQuickMatch = () => {
  const utils = api.useUtils();
  const router = useNavigationRouter();
  const { pusher, prepareUserUpdate, updateUser } = useUserDataSelector(
    (u) => u.userId,
  );
  const pending = useRef(false);
  const { mutate, data, error } = api.quickPvp.match.useMutation({
    meta: { handlesTransportError: true },
    onMutate: prepareUserUpdate,
    onSettled: () => {
      pending.current = false;
    },
    onSuccess: async (result, _input, revision) => {
      if (result.inQueue) return;
      const applied =
        "success" in result &&
        result.success &&
        (await updateUser(result, { revision, refetch: false }));
      await Promise.all([
        utils.quickPvp.status.invalidate(),
        !applied ? utils.profile.getUser.invalidate() : undefined,
        utils.raids.getQueuedActivity.invalidate(),
      ]);
      if (result.battleId) pushToCombat(router, result.battleId);
    },
    onError: () => utils.profile.getUser.invalidate(),
  });
  useEffect(() => {
    const interval = setInterval(() => {
      if (!pending.current) {
        pending.current = true;
        mutate({ originSocketId: pusher?.connection.socket_id });
      }
    }, 5000);
    return () => clearInterval(interval);
  }, [mutate, pusher]);
  return error ? "Could not check for matches. Retrying…" : data?.message;
};

/** Show the staff availability change result and refresh queue status after every outcome. */
export const useQuickPvpSwitch = () => {
  const utils = api.useUtils();
  return api.quickPvp.setEnabled.useMutation({
    onSuccess: (data) => {
      showMutationToast(data);
    },
    onSettled: () => utils.quickPvp.status.invalidate(),
  });
};
