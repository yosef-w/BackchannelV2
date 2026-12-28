import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import React from "react";
import { getPublicProfile, listReferrals, submitReferral } from "@/lib/api";
import { ApiError } from "@/lib/apiError";
import { ReferralSigningScreen } from "../ReferralSigningScreen";

/* eslint-disable @typescript-eslint/no-explicit-any */
jest.mock("@react-native-async-storage/async-storage", () => ({
  getItem: async () => "1",
  setItem: async () => {},
}));
jest.mock("@/components/ui/icons", () => new Proxy({}, { get: () => () => null }));
jest.mock("expo-haptics", () => ({
  impactAsync: async () => {},
  notificationAsync: async () => {},
  selectionAsync: async () => {},
  ImpactFeedbackStyle: {},
  NotificationFeedbackType: {},
}));
jest.mock("expo-router", () => ({ useRouter: () => ({}) }));
jest.mock("@/lib/analytics/mixpanel", () => ({ trackReferralSubmitted: jest.fn() }));
jest.mock("@/stores/useUserProfileStore", () => ({
  useUserProfileStore: (pick: any) => pick({ data: { personal: { firstName: "Mona" } } }),
}));
jest.mock("@/components/brand/DoorMark", () => ({ DoorMark: () => null }));
jest.mock("@/components/brand/DoorThreshold", () => ({
  SignedDoor: ({ onDone }: any) => {
    const { useEffect } = jest.requireActual("react");
    useEffect(onDone, [onDone]);
    return null;
  },
}));
jest.mock("../../ui/CompanyLogo", () => ({ CompanyLogo: () => null }));
jest.mock("../../matches/JobSheetKit", () => {
  const { Text: T, View: V } = jest.requireActual("react-native");
  const Button = ({ label, onPress }: any) => <T onPress={onPress}>{label}</T>;
  return {
    PillButton: Button,
    QuietAction: Button,
    SkeletonCard: () => null,
    SectionCard: ({ children }: any) => <V>{children}</V>,
    PacketCard: ({ fields }: any) =>
      fields.map((f: any) => <T key={f.label}>{`${f.label}: ${f.value}`}</T>),
  };
});
jest.mock("@/lib/api", () => ({
  getPublicProfile: jest.fn(),
  getReferralDetail: jest.fn(),
  listReferrals: jest.fn(),
  submitReferral: jest.fn(),
}));

const conversation: any = {
  id: "c1",
  name: "Bo Li",
  otherParticipant: { id: "a1", name: "Bo Li", profileImageUrl: null },
  jobContext: { jobId: "j1", jobTitle: "Engineer", company: "Acme" },
};
const onSubmitted = jest.fn();

/** Through the four statements to the signature. */
async function toSignature() {
  await render(
    <ReferralSigningScreen
      visible
      conversation={conversation}
      onClose={() => {}}
      onSubmitted={onSubmitted}
    />,
  );
  await fireEvent.press(await screen.findByText("This is who I'm referring"));
  for (const words of [/messaged and spoken/, /confident/, /know Bo's/, /comfortable/]) {
    await screen.findByText(words);
    await fireEvent.press(screen.getByText("I stand behind this"));
  }
  await screen.findByText("Hold to sign");
}
const sign = async () =>
  fireEvent(
    screen.getByLabelText("Hold to sign and submit the referral"),
    "accessibilityAction",
    { nativeEvent: { actionName: "activate" } },
  );

const lostReply = () => {
  const err = new Error("That took too long. Check your connection and try again.");
  err.name = "NetworkError";
  return err;
};

beforeEach(() => {
  jest.clearAllMocks();
  // What sign-up leaves on GET /api/profiles/<id>/public/.
  (getPublicProfile as jest.Mock).mockResolvedValue({
    FIRST_NAME: "Bo",
    LAST_NAME: "Li",
    LOCATION: "Austin, TX",
    CITY: null,
    STATE: null,
    applicant_profile: {
      CURRENT_ROLE: null,
      YEARS_EXPERIENCE: "1",
      PROFESSIONAL_EXPERIENCES: [
        { title: "Data Engineer", company: "Globex", dates: "2025 - Present" },
      ],
      EDUCATION_ENTRIES: [],
      SKILLS: [],
    },
  });
});

it("finishes when the first try went through and only its reply was lost", async () => {
  (submitReferral as jest.Mock)
    .mockRejectedValueOnce(lostReply())
    .mockRejectedValueOnce(
      new ApiError("An active referral already exists for this applicant and job", 400),
    );
  (listReferrals as jest.Mock).mockResolvedValue({
    referrals: [
      { STATUS: "WITHDRAWN", APPLICANT_USER_ID: "a1", JOB_ID: "j1", APPLICANT_EMAIL: "old@x.co" },
      { STATUS: "REFERRED", APPLICANT_USER_ID: "a1", JOB_ID: "j1", APPLICANT_EMAIL: "bo@x.co" },
    ],
  });
  await toSignature();
  await sign();
  await screen.findByText(/That took too long/);
  expect(onSubmitted).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText("Sign and send"));
  await screen.findByText("Thank you, Mona.");
  expect(onSubmitted).toHaveBeenCalledWith("a1", "j1");
  await waitFor(() => expect(screen.getByText("Email: bo@x.co")).toBeTruthy());
  // The packet, from what sign-up saved.
  expect(screen.getByText("Location: Austin, TX")).toBeTruthy();
  expect(screen.getByText("Role: Data Engineer")).toBeTruthy();
  expect(screen.getByText("Experience: 1 year")).toBeTruthy();
}, 20000);

it("still says so when they aren't matched", async () => {
  (submitReferral as jest.Mock).mockRejectedValue(
    new ApiError("No match exists for this sponsor/applicant/job combination", 403),
  );
  await toSignature();
  await sign();
  await screen.findByText(/must be matched/);
  expect(onSubmitted).not.toHaveBeenCalled();
}, 20000);

it("reads properly for someone without a name", async () => {
  await render(
    <ReferralSigningScreen
      visible
      conversation={{
        ...conversation,
        name: "",
        otherParticipant: { ...conversation.otherParticipant, name: "" },
      }}
      onClose={() => {}}
      onSubmitted={onSubmitted}
    />,
  );
  expect(await screen.findByText("this applicant.")).toBeTruthy();
  expect(screen.queryByText(/undefined|\bthem\b's/)).toBeNull();
});
