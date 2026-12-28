/**
 * My Roles, the parts that depend on what the server says and when: loading
 * vs empty vs failed, which company's roles show, and calling off a stop.
 */
import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";

jest.mock("@react-native-async-storage/async-storage", () =>
  jest.requireActual("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
jest.mock("@/components/ui/icons", () => new Proxy({}, { get: () => () => null }));
jest.mock("@/components/ui/DismissibleSheet", () => {
  const { View, ScrollView } = jest.requireActual("react-native");
  return {
    DismissibleSheet: ({ children }: { children: React.ReactNode }) => <View>{children}</View>,
    SheetScrollView: ScrollView,
  };
});
jest.mock("expo-blur", () => ({ BlurView: jest.requireActual("react-native").View }));
jest.mock("expo-haptics", () => new Proxy({}, { get: () => () => Promise.resolve() }));
jest.mock("@/lib/analytics/mixpanel", () => new Proxy({}, { get: () => () => {} }));
const mockFlow: { props: any } = { props: null };
jest.mock("@/components/jobs/create/CreateJobFlowScreen", () => ({
  CreateJobFlowScreen: (props: any) => {
    mockFlow.props = props;
    return null;
  },
}));
const mockPerson: { props: any } = { props: null };
jest.mock("@/components/ui/ProfileDetailSheet", () => ({
  ProfileDetailSheet: (props: any) => {
    mockPerson.props = props;
    return null;
  },
}));
jest.mock("@/components/shell/ShellContext", () => ({
  useShell: () => ({ navigateToMessages: jest.fn() }),
}));
const mockInvalidate = jest.fn();
jest.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: mockInvalidate }),
}));
jest.mock("@/lib/api", () => ({
  browseJobs: jest.fn(),
  getMyJobs: jest.fn(),
  searchAtsOrganizations: jest.fn(),
  sponsorJob: jest.fn(),
  unsponsorJob: jest.fn(),
  updateJob: jest.fn(),
  updateSponsorProfile: jest.fn(),
  getJobApplicantsLikes: jest.fn(),
  likeProfile: jest.fn(),
  createJobFromUrl: jest.fn(),
}));

import * as api from "@/lib/api";
import { JobsView } from "@/components/JobsView";
import { useJobsStore } from "@/stores/useJobsStore";
import { useToastStore } from "@/stores/useToastStore";
import { useUserProfileStore } from "@/stores/useUserProfileStore";

const mocked = api as unknown as Record<string, jest.Mock>;
const flushSyncNow = jest.fn(() => Promise.resolve());

const openRole = (id: string, over: object = {}) => ({
  JOB_ID: id,
  TITLE: `Role ${id}`,
  ORGANIZATION: "Meta",
  FULL_LOCATION: "Austin",
  DESCRIPTION_TEXT: "x",
  EMPLOYMENT_TYPES: null,
  DATE_POSTED: "2026-12-01",
  ...over,
});
const mine = (id: string, ref: string | null = null) => ({
  JOB_ID: id,
  TITLE: `Mine ${id}`,
  COMPANY: "Meta",
  LOCATION: "Austin",
  REFERENCE_JOB_ID: ref,
  CREATED_AT: new Date().toISOString(),
  LIKES_COUNT: 0,
  PENDING_LIKES_COUNT: 0,
});
const setCompany = (company: string) =>
  useUserProfileStore.setState((s) => ({
    data: { ...s.data, professional: { ...s.data.professional, company } },
    flushSyncNow,
  }));
const settle = async (ms = 0) => {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
  await act(async () => {});
};

beforeEach(() => {
  jest.clearAllMocks();
  useJobsStore.getState().reset();
  setCompany("Meta");
  mocked.browseJobs.mockResolvedValue({ jobs: [openRole("1")], total_count: 1 });
  mocked.getMyJobs.mockResolvedValue({ jobs: [mine("m1")], total_count: 1 });
  mocked.searchAtsOrganizations.mockResolvedValue([]);
});

it("never says there are no open roles while they load", async () => {
  setCompany("Slowco");
  mocked.browseJobs.mockReturnValue(new Promise(() => {}));
  const t = render(<JobsView />);
  await settle();
  expect(t.getByText("Mine m1")).toBeTruthy();
  expect(t.queryByText(/can.t see open roles/)).toBeNull();
  t.unmount();
});

it("a failed load of your roles is an error, not the first-run page", async () => {
  mocked.getMyJobs.mockRejectedValueOnce(new Error("offline"));
  const t = render(<JobsView />);
  await settle();
  expect(t.queryByText("START HERE")).toBeNull();
  expect(t.getByText("Couldn't load your roles")).toBeTruthy();
  fireEvent.press(t.getByText("Try again"));
  await settle();
  expect(t.getByText("Mine m1")).toBeTruthy();
  t.unmount();
});

it("leaves out companies whose name only contains the sponsor's", async () => {
  mocked.browseJobs.mockResolvedValue({
    jobs: [
      openRole("1", { ORGANIZATION: "Meta Platforms, Inc." }),
      openRole("2", { ORGANIZATION: "Metabase" }),
    ],
  });
  useJobsStore.getState().reset();
  const t = render(<JobsView />);
  await settle();
  expect(t.getByText("Role 1")).toBeTruthy();
  expect(t.queryByText("Role 2")).toBeNull();
  t.unmount();
});

it("reloads when the company changed, after the change has been saved", async () => {
  const first = render(<JobsView />);
  await settle();
  first.unmount();

  setCompany("Figma");
  mocked.browseJobs.mockResolvedValue({ jobs: [openRole("9", { ORGANIZATION: "Figma" })] });
  const t = render(<JobsView />);
  expect(t.queryByText("Role 1")).toBeNull();
  await settle();
  expect(flushSyncNow).toHaveBeenCalled();
  expect(t.getByText("Role 9")).toBeTruthy();
  expect(t.queryByText("Role 1")).toBeNull();
  t.unmount();
});

it("asks for the most roles it can, and searches the server past that", async () => {
  const full = Array.from({ length: 200 }, (_, i) => openRole(`f${i}`));
  mocked.browseJobs.mockImplementation(async (f: { title?: string; location?: string }) => ({
    jobs: f.title ? [openRole("deep", { TITLE: "Glaciologist" })] : f.location ? [] : full,
  }));
  const t = render(<JobsView />);
  await settle();
  expect(mocked.browseJobs).toHaveBeenCalledWith({ limit: 200 });
  expect(t.getByText("200+")).toBeTruthy();
  fireEvent.changeText(t.getByLabelText("Search open roles"), "glaciol");
  expect(t.getByText("Searching…")).toBeTruthy();
  await settle(450);
  expect(t.getByText("Glaciologist")).toBeTruthy();
  t.unmount();
});

it("says why a verified sponsor can't switch company", async () => {
  setCompany("Metta");
  mocked.browseJobs.mockResolvedValue({ jobs: [] });
  mocked.searchAtsOrganizations.mockResolvedValue([{ organization: "Meta", job_count: 3 }]);
  const reason = "Company is locked to your verified work email. Update your work email to change your company.";
  mocked.updateSponsorProfile.mockRejectedValue(new Error(reason));
  const t = render(<JobsView />);
  await settle();
  fireEvent.press(t.getByLabelText("Use Meta"));
  await settle();
  expect(useToastStore.getState().message).toBe(reason);
  t.unmount();
});

it("sponsoring a role you just stopped calls off the stop", async () => {
  mocked.getMyJobs.mockResolvedValue({ jobs: [mine("m1", "1"), mine("m2")] });
  const t = render(<JobsView />);
  await settle();
  fireEvent.press(t.getByLabelText("More for Mine m1"));
  fireEvent.press(t.getByText("Stop sponsoring"));
  fireEvent.press(t.getByText("I added it by mistake"));
  await settle();
  expect(t.queryByText("Mine m1")).toBeNull();

  jest.useFakeTimers();
  try {
    fireEvent.press(t.getByLabelText("Sponsor Role 1"));
    fireEvent.press(t.getByText("Hiring manager"));
    fireEvent.press(t.getByText("Sponsor role"));
    expect(t.getByText("Mine m1")).toBeTruthy();
    expect(mocked.sponsorJob).not.toHaveBeenCalled();
  } finally {
    jest.useRealTimers();
  }
  // Past the Undo window: the stop was never sent.
  await settle(6200);
  expect(mocked.unsponsorJob).not.toHaveBeenCalled();
  t.unmount();
}, 15000);

it("the logo field doesn't open on a stock photo link", async () => {
  const t = render(<JobsView />);
  await settle();
  fireEvent.press(t.getByLabelText("More for Mine m1"));
  fireEvent.press(t.getByText("Replace logo"));
  expect(t.getByLabelText("Logo image link").props.value).toBe("");
  t.unmount();
});

const asker = (id: string, name: string) => ({
  APPLICANT_USER_ID: id,
  FIRST_NAME: name,
  LAST_NAME: "X",
  POSITIONS: '["Designer"]',
  LOCATION: "Austin, TX",
  STATUS: "ACTIVE",
  LIKED_AT: "2026-12-01T00:00:00Z",
});
const waitingRole = (id: string) => ({ ...mine(id), PENDING_LIKES_COUNT: 1 });
const deferred = () => {
  let resolve: (v: unknown) => void = () => {};
  const promise = new Promise((r) => (resolve = r));
  return { promise, resolve };
};
const review = (t: ReturnType<typeof render>, id: string) =>
  fireEvent.press(t.getByLabelText(`Review who wants your referral for Mine ${id}`));

it("says they're all sponsored, not that there are none", async () => {
  mocked.getMyJobs.mockResolvedValue({ jobs: [mine("m1", "1")] });
  const t = render(<JobsView />);
  await settle();
  expect(t.getByText("You're sponsoring every open role at Meta.")).toBeTruthy();
  expect(t.queryByText(/can.t see open roles/)).toBeNull();
  t.unmount();
});

it("a slow answer for one role never fills another role's list", async () => {
  mocked.getMyJobs.mockResolvedValue({ jobs: [waitingRole("s1"), waitingRole("s2")] });
  mocked.getJobApplicantsLikes.mockResolvedValue({ applicants: [] });
  const t = render(<JobsView />);
  await settle();
  const slow = deferred();
  const quick = deferred();
  mocked.getJobApplicantsLikes.mockImplementation((id: string) =>
    id === "s1" ? slow.promise : quick.promise,
  );
  review(t, "s1");
  review(t, "s2");
  await act(async () => quick.resolve({ applicants: [asker("u2", "Bo")] }));
  await act(async () => slow.resolve({ applicants: [asker("u1", "Ana")] }));
  await settle();
  expect(t.getByText("Bo X")).toBeTruthy();
  expect(t.queryByText("Ana X")).toBeNull();
  t.unmount();
});

it("a failed connect leaves the person open; a report takes them off the list", async () => {
  mocked.getMyJobs.mockResolvedValue({ jobs: [waitingRole("p1")] });
  mocked.getJobApplicantsLikes.mockResolvedValue({ applicants: [asker("u1", "Ana")] });
  mocked.likeProfile.mockRejectedValue(new Error("offline"));
  const t = render(<JobsView />);
  await settle();
  review(t, "p1");
  await settle();
  // The place is a place, not an employer.
  expect(t.getByText("Designer · Austin, TX")).toBeTruthy();
  fireEvent.press(t.getByLabelText("Ana X, Designer · Austin, TX"));
  await settle(300);
  expect(mockPerson.props.initial.company).toBe("");
  await act(async () => mockPerson.props.primaryCta.onPress());
  expect(mockPerson.props.primaryCta.label).toBe("Connect with Ana");
  await act(async () => mockPerson.props.onReported());
  expect(mockInvalidate).toHaveBeenCalledWith({ queryKey: ["matchesScreen"] });
  expect(mockInvalidate).toHaveBeenCalledWith({ queryKey: ["conversations"] });
  mocked.getJobApplicantsLikes.mockReturnValue(new Promise(() => {}));
  t.unmount();
});

const publish = (url: string, title: string) => ({
  url,
  structured: { title },
  canRefer: true,
  rawText: "",
  insights: { dayToDay: "", teamCulture: "", idealCandidate: "", insiderInsights: "" },
});

it("closing the flow mid-publish doesn't block the next role, and still says how it went", async () => {
  const slow = deferred();
  mocked.createJobFromUrl.mockReturnValueOnce(slow.promise).mockResolvedValueOnce({ job_id: "b" });
  const t = render(<JobsView />);
  await settle();
  await act(async () => {
    void mockFlow.props.onPublish(publish("https://a.co/a", "Role A"));
  });
  act(() => mockFlow.props.onClose());
  fireEvent.press(t.getByText("New role"));
  await act(async () => mockFlow.props.onPublish(publish("https://a.co/b", "Role B")));
  await settle();
  expect(mockFlow.props.published).toBe(true);
  await act(async () => slow.resolve({ job_id: "a" }));
  await settle();
  expect(useToastStore.getState().message).toBe("Published Role A.");
  t.unmount();
});

it("a publish whose answer was lost isn't called a failure when the role is there", async () => {
  mocked.createJobFromUrl.mockRejectedValue(Object.assign(new Error("lost"), { name: "NetworkError" }));
  const t = render(<JobsView />);
  await settle();
  mocked.getMyJobs.mockResolvedValue({
    jobs: [mine("m1"), { ...mine("new"), URL: "https://a.co/lost" }],
  });
  fireEvent.press(t.getByText("New role"));
  await act(async () => {
    mockFlow.props.onPublish(publish("https://a.co/lost", "Role L"));
  });
  await settle(1700);
  expect(mockFlow.props.published).toBe(true);
  t.unmount();
});
