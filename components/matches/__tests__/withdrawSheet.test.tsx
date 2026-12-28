/** On a small phone, or with large text, the way forward must stay on screen:
 * the words scroll, the buttons don't. */
import { render, within } from "@testing-library/react-native";
import React from "react";

jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
jest.mock("@/components/ui/icons", () => {
  const stub = () => null;
  return new Proxy({}, { get: () => stub });
});
jest.mock("@/lib/analytics/mixpanel", () => new Proxy({}, { get: () => jest.fn() }));
jest.mock("@/lib/api");
jest.mock("@/components/ui/DismissibleSheet", () => {
  const { View } = jest.requireActual("react-native");
  return {
    DismissibleSheet: ({ fitsScreen, children }: any) => <View testID={fitsScreen ? "fits" : "clips"}>{children}</View>,
    SheetScrollView: ({ children }: any) => <View testID="scroll">{children}</View>,
  };
});

import { HowItWorksSheet } from "../../referrals/HowItWorksSheet";
import type { Referral } from "../matchesQueries";
import { WithdrawReferralModal } from "../WithdrawReferralModal";

it("the withdraw button stays outside the scroll", () => {
  const ui = render(
    <WithdrawReferralModal
      referral={{ referralId: "r1", jobTitle: "Lead" } as Referral}
      applicantName="Bo"
      isProcessing={false}
      canUndo
      onCancel={jest.fn()}
      onConfirm={jest.fn()}
    />,
  );
  expect(ui.getByTestId("fits")).toBeTruthy();
  expect(ui.getByText("Yes, withdraw")).toBeTruthy();
  expect(within(ui.getByTestId("scroll")).queryByText("Yes, withdraw")).toBeNull();
});

it("How it works scrolls", () => {
  const ui = render(<HowItWorksSheet visible role="sponsor" onClose={jest.fn()} />);
  expect(within(ui.getByTestId("fits")).getByTestId("scroll")).toBeTruthy();
});
