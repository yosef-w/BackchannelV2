import React from "react";
import { render } from "@testing-library/react-native";
import { ReferralsSections } from "../ReferralsSections";

jest.mock("@/components/ui/icons", () => {
  const stub = () => null;
  return new Proxy({}, { get: () => stub });
});

const base = {
  role: "applicant" as const,
  rows: [],
  partialError: false,
  onPressRow: jest.fn(),
  onPressCta: jest.fn(),
  hasMore: false,
  loadingMore: false,
  onLoadMore: jest.fn(),
  onEmptyAction: jest.fn(),
};

describe("ReferralsSections states", () => {
  it("cold load shows row-shaped placeholders instead of a spinner", () => {
    const { getByLabelText } = render(<ReferralsSections {...base} loading />);
    expect(getByLabelText("Loading referrals")).toBeTruthy();
  });

  it("empty state: serif headline and one call to action", () => {
    const { getByText, getByRole } = render(<ReferralsSections {...base} loading={false} />);
    expect(getByRole("header")).toBeTruthy();
    expect(getByText(/Nothing here/)).toBeTruthy();
    expect(getByRole("button", { name: "See today's roles" })).toBeTruthy();
  });
});
