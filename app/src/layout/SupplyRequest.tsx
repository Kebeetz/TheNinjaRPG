"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { NumberInput, validateNumberInputs } from "@/components/ui/number-input";
import {
  SUPPLY_REQUEST_BUNDLE_SIZE,
  SUPPLY_REQUEST_DAILY_LIMIT,
  SUPPLY_REQUEST_EXPERIENCE,
  SUPPLY_REQUEST_PAYOUT_PERCENT,
} from "@/drizzle/constants";
import { useSupplyRequest } from "@/hooks/useSupplyRequest";
import Confirm from "@/layout/Confirm";
import ContentBox from "@/layout/ContentBox";
import Countdown from "@/layout/Countdown";
import { ItemSelect } from "@/layout/items/ItemSelect";
import Loader from "@/layout/Loader";
import { getSupplyRequestReward } from "@/libs/supplyRequest";
import { capitalizeFirstLetter } from "@/utils/string";
import { useRequiredUserInfo } from "@/utils/UserContext";

/** Submit a single carried stack for profession rewards. */
export const SupplyRequest = ({ navigation }: { navigation?: React.ReactNode }) => {
  const { request, result, isSubmitting, submit } = useSupplyRequest();
  const { timeDiff } = useRequiredUserInfo();
  const inputsRef = useRef<HTMLDivElement>(null);
  const [selectedId, setSelectedId] = useState("");
  const [quantity, setQuantity] = useState(SUPPLY_REQUEST_BUNDLE_SIZE);
  const data = request.data;
  const selected = data?.stacks.find((stack) => stack.id === selectedId);
  const reward = selected
    ? getSupplyRequestReward(selected.auctionMaxPrice, quantity)
    : undefined;
  const valid =
    !!selected &&
    quantity >= SUPPLY_REQUEST_BUNDLE_SIZE &&
    quantity <= selected.quantity &&
    quantity % SUPPLY_REQUEST_BUNDLE_SIZE === 0;
  const profession = data?.occupation?.toLowerCase() ?? "profession";

  return (
    <ContentBox
      title="Supply Request"
      subtitle="Daily profession supplies"
      defaultBackHref="/profile"
      topRightContent={navigation}
    >
      <p className="mb-3">
        Submit one stack matching your active profession in complete bundles of{" "}
        {SUPPLY_REQUEST_BUNDLE_SIZE} items. Earn {SUPPLY_REQUEST_PAYOUT_PERCENT}% of its
        auction maximum in ryo and {SUPPLY_REQUEST_EXPERIENCE.toLocaleString()}{" "}
        profession EXP per bundle. All professions share the daily limit.
      </p>
      {request.isPending && <Loader explanation="Loading supplies" />}
      {request.isError && (
        <div role="alert">
          <p>Could not load supplies. {request.error.message}</p>
          <Button onClick={() => void request.refetch()}>Try again</Button>
        </div>
      )}
      {data && (
        <>
          <p className="mb-3">
            <strong>
              {data.remaining} of {SUPPLY_REQUEST_DAILY_LIMIT} requests left
            </strong>
            ,{" "}
            {data.occupation ? capitalizeFirstLetter(data.occupation) : "No profession"}
            . Reset in{" "}
            <Countdown
              targetDate={data.nextResetAt}
              timeDiff={timeDiff}
              onFinish={() => void request.refetch()}
            />
            .
          </p>
          {data.blocked && <p className="rounded-md border p-3">{data.blocked}</p>}
          {!data.blocked && (
            <>
              {data.stacks.length === 0 && (
                <p>
                  No eligible supplies. You need at least {SUPPLY_REQUEST_BUNDLE_SIZE}{" "}
                  items in one plain carried stack matching your profession, with an
                  auction maximum price. Equipped, stored, auctioned, unfinished,
                  modified or imbued copies cannot be submitted.
                </p>
              )}
              {data.stacks.length > 0 && (
                <div className="space-y-3" ref={inputsRef}>
                  <label className="block" htmlFor="supply-stack">
                    Supply stack
                  </label>
                  <ItemSelect
                    id="supply-stack"
                    label="Supply stack"
                    value={selectedId}
                    placeholder="Choose one stack"
                    disabled={isSubmitting}
                    options={data.stacks.map((stack) => ({
                      id: stack.id,
                      item: { name: stack.name, image: stack.image },
                      quantity: stack.quantity,
                      details: (
                        <span className="text-muted-foreground">
                          Auction maximum: {stack.auctionMaxPrice.toLocaleString()} ryo
                          per item
                        </span>
                      ),
                    }))}
                    onChange={(stackId) => {
                      // Choosing the same stack again keeps the quantity already set.
                      if (stackId === selectedId) return;
                      setSelectedId(stackId);
                      setQuantity(SUPPLY_REQUEST_BUNDLE_SIZE);
                    }}
                  />
                  {selected && (
                    <>
                      <label className="block" htmlFor="supply-quantity">
                        Quantity (multiples of {SUPPLY_REQUEST_BUNDLE_SIZE})
                      </label>
                      <div className="flex gap-2">
                        <NumberInput
                          id="supply-quantity"
                          inputMode="numeric"
                          min={SUPPLY_REQUEST_BUNDLE_SIZE}
                          max={selected.quantity}
                          step={SUPPLY_REQUEST_BUNDLE_SIZE}
                          value={quantity}
                          disabled={isSubmitting}
                          onValueChange={setQuantity}
                        />
                        <Button
                          variant="outline"
                          disabled={isSubmitting}
                          onClick={() =>
                            setQuantity(
                              Math.floor(
                                selected.quantity / SUPPLY_REQUEST_BUNDLE_SIZE,
                              ) * SUPPLY_REQUEST_BUNDLE_SIZE,
                            )
                          }
                        >
                          Max
                        </Button>
                      </div>
                      {!valid && (
                        <p role="alert">
                          Choose complete bundles up to{" "}
                          {Math.floor(selected.quantity / SUPPLY_REQUEST_BUNDLE_SIZE) *
                            SUPPLY_REQUEST_BUNDLE_SIZE}{" "}
                          items.
                        </p>
                      )}
                      {valid && reward && (
                        <p>
                          You receive <strong>{reward.ryo.toLocaleString()} ryo</strong>{" "}
                          and{" "}
                          <strong>
                            {reward.experience.toLocaleString()} {profession} EXP
                          </strong>
                          . {selected.quantity - quantity} items remain.
                        </p>
                      )}
                      <Confirm
                        title="Submit supplies?"
                        button={
                          <Button disabled={!valid || isSubmitting}>
                            Submit supplies
                          </Button>
                        }
                        disabled={!valid || isSubmitting}
                        isLoading={isSubmitting}
                        tone="destructive"
                        proceed_label="Submit supplies"
                        onAccept={() => {
                          if (
                            valid &&
                            data.occupation &&
                            validateNumberInputs(inputsRef.current)
                          )
                            submit({
                              userItemId: selected.id,
                              quantity,
                              expectedQuantity: selected.quantity,
                              expectedUpdatedAt: selected.updatedAt,
                              occupation: data.occupation,
                              auctionMaxPrice: selected.auctionMaxPrice,
                            });
                        }}
                      >
                        {valid && reward
                          ? `Permanently exchange ${quantity.toLocaleString()}x ${selected.name} for ${reward.ryo.toLocaleString()} ryo and ${reward.experience.toLocaleString()} ${profession} EXP? This uses one of your remaining requests.`
                          : "Review your supplies before submitting."}
                      </Confirm>
                    </>
                  )}
                </div>
              )}
            </>
          )}
        </>
      )}
      {result && (
        <p
          role={result.success ? "status" : "alert"}
          className="mt-3 rounded-md border p-3"
        >
          {result.message}
        </p>
      )}
    </ContentBox>
  );
};
