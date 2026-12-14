import type { RefObject } from "react";
import { Button } from "@/components/ui/button";
import Modal from "@/layout/Modal";

/** Use the shared confirmation modal while the selected action settles. */
export function WakeConfirmation({
  action,
  open,
  isPending,
  onCancel,
  onConfirm,
  returnFocusRef,
  getReturnFocus,
}: {
  action: "start the fight" | "start training" | "join Quick PvP";
  open: boolean;
  isPending: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  returnFocusRef?: RefObject<HTMLElement | null>;
  getReturnFocus?: () => HTMLElement | null;
}) {
  return (
    <Modal
      title={`Wake up and ${action}?`}
      isOpen={open}
      setIsOpen={(isOpen) => !isOpen && onCancel()}
      isLoading={isPending}
      closeWhenSettled
      returnFocusRef={returnFocusRef}
      getReturnFocus={getReturnFocus}
      proceed_label={`Wake up and ${action}`}
      footerClassName="[&>:is(button,a)]:min-h-[44px] sm:[&>:is(button,a)]:min-h-[44px]"
      proceed_loading_label="Starting"
      onAccept={onConfirm}
      closeButton={false}
      footerExtra={
        <Button variant="outline" disabled={isPending} onClick={onCancel}>
          Stay asleep
        </Button>
      }
    >
      <p>You’re asleep. Starting now will end your rest.</p>
    </Modal>
  );
}
