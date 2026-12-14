import { useState } from "react";
import { api } from "@/app/_trpc/client";
import { useWakeConfirmationSetting } from "@/hooks/sleep";
import { SettingsToggle } from "@/layout/GameSettings";
import { showMutationToast } from "@/libs/toast";
import { useRequiredUserDataSelector } from "@/utils/UserContext";

/** Persist how awake-only actions handle a sleeping character. */
export const ActionSettings = () => {
  const [confirmWake, setConfirmWake] = useWakeConfirmationSetting();
  const { data: user, actionPreferences } = useRequiredUserDataSelector((u) => ({
    autoWakeUp: u.autoWakeUp,
  }));
  const [error, setError] = useState<string>();
  const { mutate, isPending } = api.profile.updatePreferences.useMutation({
    onMutate: (input) => {
      setError(undefined);
      return actionPreferences.prepareUpdate(input);
    },
    onSuccess: async (result, _input, snapshot) => {
      if (!result.success) {
        setError(result.message);
        return;
      }
      if (await actionPreferences.updateCache(result, snapshot))
        showMutationToast(result, { hideSuccess: true });
      else
        setError(
          "Saved, but this page is out of sync. Check the setting and try again.",
        );
    },
    onError: (error) => setError(error.message),
    onSettled: (_result, _error, _input, snapshot) => snapshot?.release(),
  });
  return (
    <div className="pb-2">
      <SettingsToggle
        compact
        label="Wake automatically"
        checked={user?.autoWakeUp ?? true}
        disabled={isPending}
        onCheckedChange={(autoWakeUp) => mutate({ autoWakeUp })}
      />
      <SettingsToggle
        compact
        label="Confirm before waking"
        description="Arena, cross-sector travel and Quick PvP · This browser"
        checked={confirmWake && user?.autoWakeUp !== false}
        disabled={isPending || user?.autoWakeUp === false}
        onCheckedChange={setConfirmWake}
      />
      {isPending && (
        <p role="status" className="text-muted-foreground pt-1 text-sm">
          Saving…
        </p>
      )}
      {error && (
        <p role="alert" className="text-destructive pt-1 text-sm">
          {error}
        </p>
      )}
    </div>
  );
};
