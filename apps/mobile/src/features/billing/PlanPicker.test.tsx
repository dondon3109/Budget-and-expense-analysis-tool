import { fireEvent, render, screen } from "@testing-library/react-native";
import { familyBillingPlans, personalBillingPlans } from "@zoption/shared";

import { PlanPicker } from "./PlanPicker";

const DURING_PROMO = new Date("2027-03-01T10:00:00+08:00");
const AFTER_PROMO = new Date("2027-12-03T00:00:00+08:00");

async function renderPicker(
  plans: Parameters<typeof PlanPicker>[0]["plans"] = personalBillingPlans,
) {
  const onCheckout = jest.fn();
  await render(
    <PlanPicker
      plans={plans}
      suggestedPlan={plans[0] ?? "budget"}
      current={null}
      busy={null}
      onCheckout={onCheckout}
      onChange={jest.fn()}
    />,
  );
  return onCheckout;
}

describe("PlanPicker", () => {
  afterEach(() => jest.useRealTimers());

  it("leads a new Budget checkout with the weekly launch promo", async () => {
    jest.useFakeTimers({ doNotFake: ["setTimeout", "setInterval", "setImmediate", "nextTick"] });
    jest.setSystemTime(DURING_PROMO);
    const onCheckout = await renderPicker();

    expect(
      screen.getByLabelText(/^Launch promo\. .*Was ₱35, now ₱27 a week\. Save 23%/),
    ).toBeTruthy();
    expect(screen.getByText("₱35")).toBeTruthy();
    expect(screen.getByText("Weekly")).toBeTruthy();

    await fireEvent.press(screen.getByText("Continue with Zoption Budget"));
    expect(onCheckout).toHaveBeenCalledWith({ plan: "budget", interval: "week" }, "dodo");
  });

  it("shows no promo after it ends and opens on monthly", async () => {
    jest.useFakeTimers({ doNotFake: ["setTimeout", "setInterval", "setImmediate", "nextTick"] });
    jest.setSystemTime(AFTER_PROMO);
    const onCheckout = await renderPicker();

    expect(screen.queryByText("LAUNCH PROMO")).toBeNull();
    await fireEvent.press(screen.getByText("Continue with Zoption Budget"));
    expect(onCheckout).toHaveBeenCalledWith({ plan: "budget", interval: "month" }, "dodo");
  });

  it("prices a promo subscriber's current weekly plan at ₱27 after the promo ends", async () => {
    jest.useFakeTimers({ doNotFake: ["setTimeout", "setInterval", "setImmediate", "nextTick"] });
    jest.setSystemTime(new Date("2028-01-15T12:00:00+08:00"));
    await render(
      <PlanPicker
        plans={personalBillingPlans}
        suggestedPlan="budget"
        current={{ plan: "budget", interval: "week", onLaunchPromo: true }}
        busy={null}
        onCheckout={jest.fn()}
        onChange={jest.fn()}
      />,
    );

    expect(screen.getByText("₱27 / week")).toBeTruthy();
    expect(screen.queryByText("₱35 / week")).toBeNull();
  });

  it("never shows the promo for family plans", async () => {
    jest.useFakeTimers({ doNotFake: ["setTimeout", "setInterval", "setImmediate", "nextTick"] });
    jest.setSystemTime(DURING_PROMO);
    await renderPicker(familyBillingPlans);

    expect(screen.queryByText("LAUNCH PROMO")).toBeNull();
    expect(screen.getByText("Monthly")).toBeTruthy();
  });
});
