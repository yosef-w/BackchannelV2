import React from "react";
import { fireEvent, render } from "@testing-library/react-native";

jest.mock("@/components/ui/icons", () => {
  const stub = () => null;
  return new Proxy({}, { get: () => stub });
});
jest.mock("react-native-safe-area-context", () => {
  const { View } = require("react-native");
  return { SafeAreaView: View };
});
jest.mock("@/lib/analytics/mixpanel", () => ({
  trackApiError: jest.fn(),
  trackLinkQrShown: jest.fn(),
  trackLinkShared: jest.fn(),
}));
jest.mock("@/stores/useUserProfileStore", () => ({
  useUserProfileStore: (sel: (s: unknown) => unknown) => sel({ userId: "u1" }),
}));

import { Share } from "react-native";
import { trackLinkQrShown, trackLinkShared } from "@/lib/analytics/mixpanel";
import { QrSheet } from "../QrSheet";

describe("QrSheet", () => {
  it("logs \"QR shown\" on open, and \"shared\" only when they actually share", async () => {
    const share = jest.spyOn(Share, "share").mockResolvedValue({ action: Share.sharedAction });
    const r = render(
      <QrSheet visible onClose={jest.fn()} url="https://backchannel.it.com/r/yosef" publicName="Yosef W." company="Lumen" from="settings" />,
    );
    expect(trackLinkQrShown).toHaveBeenCalledWith({ surface: "settings" });
    expect(trackLinkShared).not.toHaveBeenCalled();
    expect(r.getByLabelText(/QR code for your referral link, backchannel.it.com\/r\/yosef/)).toBeTruthy();
    fireEvent.press(r.getByText("Share link"));
    await Promise.resolve();
    await Promise.resolve();
    expect(trackLinkShared).toHaveBeenCalledWith({ method: "share", surface: "qr_sheet" });
    share.mockRestore();
  });
});
