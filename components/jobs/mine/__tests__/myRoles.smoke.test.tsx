/**
 * Render-smoke tests for My Roles (2026-12 redesign): the card, the three
 * sheets, and the toast's Undo. Wiring, not pixels.
 */
import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import type { Job } from "@/types/jobs";
import type { Applicant } from "@/components/jobs/jobTransforms";

jest.mock("@/components/ui/icons", () => {
  const stub = () => null;
  return new Proxy({}, { get: () => stub });
});

// The real sheet wraps children in a gesture root that needs a native
// module jest doesn't have; drag-to-dismiss isn't under test.
jest.mock("@/components/ui/DismissibleSheet", () => {
  const { View, ScrollView } = jest.requireActual("react-native");
  return {
    DismissibleSheet: ({ children, style }: { children: React.ReactNode; style?: unknown }) => (
      <View testID="sheet" style={style}>
        {children}
      </View>
    ),
    SheetScrollView: ScrollView,
  };
});

// The toast's overlay on iOS brings its own gesture root, which needs the
// native module too.
jest.mock("react-native-gesture-handler", () => {
  const { View } = jest.requireActual("react-native");
  return Object.assign({}, jest.requireActual("react-native-gesture-handler"), {
    GestureHandlerRootView: View,
  });
});

jest.mock("expo-blur", () => {
  const { View } = jest.requireActual("react-native");
  return { BlurView: View };
});

jest.mock("expo-haptics", () => ({
  selectionAsync: jest.fn(() => Promise.resolve()),
  impactAsync: jest.fn(() => Promise.resolve()),
  notificationAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Light: "light", Medium: "medium" },
  NotificationFeedbackType: { Success: "success", Error: "error" },
}));

import { YourRoleCard } from "../YourRoleCard";
import { SponsorRoleSheet } from "../SponsorRoleSheet";
import { ReviewInterestSheet } from "../ReviewInterestSheet";
import { RoleMenuSheet } from "../RoleMenuSheet";
import { AppToast } from "@/components/ui/AppToast";
import { useToastStore } from "@/stores/useToastStore";
import { SafeAreaProvider } from "react-native-safe-area-context";

const NOW = Date.UTC(2026, 11, 11, 12);
const job = {
  id: "r1",
  title: "Senior Product Designer",
  company: "Acme",
  location: "New York, NY",
  salary: "Competitive",
  type: "Full-time",
  image: "",
  applicants: 5,
  pendingApplicants: 3,
  createdAt: "2026-12-01T12:00:00Z",
  expiresAt: "2027-01-20T12:00:00Z",
} as unknown as Job;

describe("YourRoleCard", () => {
  const handlers = { onOpen: jest.fn(), onReview: jest.fn(), onMenu: jest.fn() };
  beforeEach(() => jest.clearAllMocks());

  it("a waiting role: one sentence with a name, and a Review button", () => {
    const { getByText } = render(
      <YourRoleCard
        job={job}
        now={NOW}
        inkAction
        waiting={[{ id: "u1", name: "Maya Chen", photoUrl: null }]}
        {...handlers}
      />,
    );
    expect(getByText("Maya and 2 more want your referral")).toBeTruthy();
    expect(getByText("New York · posted 10 days ago")).toBeTruthy();
    fireEvent.press(getByText("Review"));
    expect(handlers.onReview).toHaveBeenCalled();
  });

  it("a role with nobody waiting has no button", () => {
    const { queryByText, getByText, getByLabelText } = render(
      <YourRoleCard job={{ ...job, pendingApplicants: 0 } as Job} now={NOW} inkAction={false} {...handlers} />,
    );
    expect(queryByText("Review")).toBeNull();
    expect(getByText("5 asked · you've answered everyone")).toBeTruthy();
    fireEvent.press(getByLabelText(`More for ${job.title}`));
    expect(handlers.onMenu).toHaveBeenCalled();
  });
});

describe("SponsorRoleSheet", () => {
  it("can't sponsor until you say how you know the role", () => {
    const onConfirm = jest.fn();
    const { getByText } = render(
      <SponsorRoleSheet job={job} company="Acme" isSponsoring={false} onClose={jest.fn()} onConfirm={onConfirm} />,
    );
    fireEvent.press(getByText("Sponsor role"));
    expect(onConfirm).not.toHaveBeenCalled();

    fireEvent.press(getByText("Hiring manager"));
    fireEvent.press(getByText("Sponsor role"));
    expect(onConfirm).toHaveBeenCalledWith(
      expect.objectContaining({ relationship: "Hiring Manager", canRefer: true }),
    );
    // No take written: every insight empty.
    const { insights } = onConfirm.mock.calls[0][0];
    expect(Object.values(insights).every((v) => !v)).toBe(true);
  });

  it("names the company in the third relationship", () => {
    const { getByText } = render(
      <SponsorRoleSheet job={job} company="Acme" isSponsoring={false} onClose={jest.fn()} onConfirm={jest.fn()} />,
    );
    expect(getByText("Elsewhere at Acme")).toBeTruthy();
  });

  it("a written take goes out as an insight", () => {
    const onConfirm = jest.fn();
    const { getByText, UNSAFE_getAllByType } = render(
      <SponsorRoleSheet job={job} company="Acme" isSponsoring={false} onClose={jest.fn()} onConfirm={onConfirm} />,
    );
    fireEvent.press(getByText("On the team"));
    fireEvent.press(getByText(/Add your take/));
    const { TextInput } = jest.requireActual("react-native");
    const input = UNSAFE_getAllByType(TextInput)[0];
    fireEvent.changeText(input, "Small team, big scope.");
    fireEvent.press(getByText("Sponsor role"));
    const { insights } = onConfirm.mock.calls[0][0];
    expect(Object.values(insights).join(" ")).toContain("Small team, big scope.");
  });
});

describe("ReviewInterestSheet", () => {
  const people: Applicant[] = [
    { id: "a1", name: "Maya Chen", role: "Designer", company: "Brooklyn", image: "", status: "ACTIVE" },
    { id: "a2", name: "Leo Park", role: "Designer", company: "", image: "", status: "MATCHED" },
  ] as unknown as Applicant[];
  const props = {
    job,
    applicants: people,
    isLoading: false,
    error: null,
    connectingId: null,
    connectedIds: {},
    onConnect: jest.fn(),
    onOpenPerson: jest.fn(),
    onSayHi: jest.fn(),
    onRetry: jest.fn(),
    onClose: jest.fn(),
  };
  beforeEach(() => jest.clearAllMocks());

  it("Connect on someone waiting, Say hi on someone already connected — no Pass", () => {
    const { getByLabelText, queryByText } = render(<ReviewInterestSheet {...props} />);
    fireEvent.press(getByLabelText("Connect with Maya Chen"));
    expect(props.onConnect).toHaveBeenCalledWith(people[0]);
    fireEvent.press(getByLabelText("Connected with Leo Park. Say hi"));
    expect(props.onSayHi).toHaveBeenCalledWith(people[1]);
    expect(queryByText("Pass")).toBeNull();
  });

  it("someone just connected flips to Say hi", () => {
    const { queryByLabelText, getByLabelText } = render(
      <ReviewInterestSheet {...props} connectedIds={{ a1: true }} />,
    );
    expect(queryByLabelText("Connect with Maya Chen")).toBeNull();
    expect(getByLabelText("Connected with Maya Chen. Say hi")).toBeTruthy();
  });

  it("sizes to its content instead of a fixed 80%", () => {
    const { StyleSheet } = jest.requireActual("react-native");
    const { getByTestId, getByText, UNSAFE_getByType } = render(<ReviewInterestSheet {...props} />);
    // Header block ends 120pt down the sheet; the list is 150pt tall.
    fireEvent(getByText("WANTS YOUR REFERRAL").parent!.parent!, "layout", {
      nativeEvent: { layout: { x: 0, y: 40, width: 360, height: 80 } },
    });
    const { ScrollView } = jest.requireActual("react-native");
    fireEvent(UNSAFE_getByType(ScrollView), "contentSizeChange", 360, 150);
    // 120 + 8 gap + 150 + 36 bottom padding.
    expect(StyleSheet.flatten(getByTestId("sheet").props.style).height).toBe(314);
  });

  it("a failed load offers a retry", () => {
    const { getByText } = render(<ReviewInterestSheet {...props} applicants={[]} error="boom" />);
    fireEvent.press(getByText("Try again"));
    expect(props.onRetry).toHaveBeenCalled();
  });
});

describe("RoleMenuSheet", () => {
  const base = {
    job,
    onSetMode: jest.fn(),
    onEdit: jest.fn(),
    onStop: jest.fn(),
    logoUrl: "",
    onSetLogoUrl: jest.fn(),
    isSavingLogo: false,
    onSaveLogo: jest.fn(),
    onClose: jest.fn(),
  };
  beforeEach(() => jest.clearAllMocks());

  it("stop is last, and asks why before anything happens", () => {
    const { getByText } = render(<RoleMenuSheet {...base} mode="root" />);
    fireEvent.press(getByText("Stop sponsoring"));
    expect(base.onSetMode).toHaveBeenCalledWith("stop");
    expect(base.onStop).not.toHaveBeenCalled();
  });

  it("one tap on a reason stops, with the server's reason value", () => {
    const { getByText } = render(<RoleMenuSheet {...base} mode="stop" />);
    fireEvent.press(getByText("It's been filled"));
    expect(base.onStop).toHaveBeenCalledWith("role_filled");
  });
});

describe("toast Undo", () => {
  it("shows the action and runs it", () => {
    const undo = jest.fn();
    const { getByText } = render(
      <SafeAreaProvider
        initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } }}
      >
        <AppToast />
      </SafeAreaProvider>,
    );
    act(() => {
      useToastStore.getState().showToast("Stopped sponsoring Designer.", "info", { label: "Undo", onPress: undo });
    });
    expect(getByText("Stopped sponsoring Designer.")).toBeTruthy();
    fireEvent.press(getByText("Undo"));
    expect(undo).toHaveBeenCalledTimes(1);
    act(() => useToastStore.getState().hideToast());
  });
});
