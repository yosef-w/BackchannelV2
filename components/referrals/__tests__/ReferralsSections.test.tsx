import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import { ReferralsSections, resetReferralsSnoozes } from "../ReferralsSections";
import { buildReferralRows } from "../referralRows";
import type { InterestedSponsor } from "../../matches/matchesQueries";

jest.mock("@/components/ui/icons", () => {
  const stub = () => null;
  return new Proxy({}, { get: () => stub });
});

const base = {
  role: "applicant" as const,
  rows: [],
  partialError: false,
  onPressRow: jest.fn(),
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

const NOW = Date.parse("2026-12-08T12:00:00Z");
const sponsor = (likeId: string, name: string): InterestedSponsor => ({
  likeId,
  userId: `u-${likeId}`,
  likedAt: new Date(NOW - 86_400_000).toISOString(),
  name,
  firstName: name.split(" ")[0],
  role: "Engineer",
  company: "Stripe",
  image: "",
  jobTitle: "Designer",
  jobCompany: "Stripe",
});
const rowsWith = (sponsors: InterestedSponsor[]) =>
  buildReferralRows({
    role: "applicant",
    conversations: [
      {
        id: "c9",
        status: "CLOSED",
        otherParticipant: { id: "x", name: "Old Match", profileImageUrl: null },
        unreadCount: 0,
        jobContext: { jobId: "j9", jobTitle: "PM", company: "Ramp" },
      },
    ],
    matches: [],
    referrals: [],
    interestedSponsors: sponsors,
    now: NOW,
  });

describe("ReferralsSections first load", () => {
  beforeEach(() => resetReferralsSnoozes());

  // The first-open flicker: the tab-bar badge warms some lists before the
  // tab is ever opened, so rows exist while the rest are still loading.
  // Those partial rows must not paint (the queue would re-sort as each
  // list landed); the placeholders hold until everything is in.
  it("holds the placeholders while loading even when some rows already exist", () => {
    const rows = rowsWith([sponsor("a", "Maya Chen"), sponsor("b", "Sam Ruiz")]);
    const { getByLabelText, queryByText, rerender, getByText } = render(
      <ReferralsSections {...base} loading rows={rows} onUpNextAction={jest.fn()} onQuickCheckIn={jest.fn()} />,
    );
    expect(getByLabelText("Loading referrals")).toBeTruthy();
    expect(queryByText("Maya wants to refer you")).toBeNull();

    rerender(
      <ReferralsSections {...base} loading={false} rows={rows} onUpNextAction={jest.fn()} onQuickCheckIn={jest.fn()} />,
    );
    expect(getByText("Maya wants to refer you")).toBeTruthy();
  });

  it("finishing the load with rows does not play the empty-door arrival", () => {
    const rows = rowsWith([sponsor("a", "Maya Chen")]);
    const { rerender, queryByText, getByText } = render(
      <ReferralsSections {...base} loading rows={[]} onUpNextAction={jest.fn()} onQuickCheckIn={jest.fn()} />,
    );
    rerender(
      <ReferralsSections {...base} loading={false} rows={rows} onUpNextAction={jest.fn()} onQuickCheckIn={jest.fn()} />,
    );
    expect(queryByText(/Nothing here/)).toBeNull();
    expect(getByText("Maya wants to refer you")).toBeTruthy();
  });
});

describe("ReferralsSections queue", () => {
  beforeEach(() => resetReferralsSnoozes());

  it("leads with one Up next card whose button finishes the job", () => {
    const onUpNextAction = jest.fn();
    const { getByText, getByRole } = render(
      <ReferralsSections
        {...base}
        loading={false}
        rows={rowsWith([sponsor("a", "Maya Chen"), sponsor("b", "Sam Ruiz")])}
        onUpNextAction={onUpNextAction}
        onQuickCheckIn={jest.fn()}
      />,
    );
    expect(getByText("Maya wants to refer you")).toBeTruthy();
    expect(getByText("1 of 2")).toBeTruthy();
    fireEvent.press(getByRole("button", { name: "Connect, Maya Chen" }));
    expect(onUpNextAction).toHaveBeenCalledWith(
      expect.objectContaining({ key: "interest:a" }),
      "connect",
    );
  });

  it("Not now moves the card to the back; tapping a row brings it forward", () => {
    const { getByText, getByRole, queryByText } = render(
      <ReferralsSections
        {...base}
        loading={false}
        rows={rowsWith([sponsor("a", "Maya Chen"), sponsor("b", "Sam Ruiz")])}
        onUpNextAction={jest.fn()}
        onQuickCheckIn={jest.fn()}
      />,
    );
    fireEvent.press(getByRole("button", { name: "Not now, show Maya Chen later" }));
    expect(getByText("Sam wants to refer you")).toBeTruthy();
    expect(queryByText("Maya wants to refer you")).toBeNull();
    fireEvent.press(getByRole("button", { name: /^Maya Chen/ }));
    expect(getByText("Maya wants to refer you")).toBeTruthy();
  });

  it("bringing a row forward scrolls to the top first, then swaps the card", () => {
    jest.useFakeTimers();
    const onScrollToTop = jest.fn();
    const { getByText, getByRole, queryByText } = render(
      <ReferralsSections
        {...base}
        loading={false}
        rows={rowsWith([sponsor("a", "Maya Chen"), sponsor("b", "Sam Ruiz")])}
        onUpNextAction={jest.fn()}
        onQuickCheckIn={jest.fn()}
        onScrollToTop={onScrollToTop}
      />,
    );
    fireEvent.press(getByRole("button", { name: /^Sam Ruiz/ }));
    expect(onScrollToTop).toHaveBeenCalledTimes(1);
    // Not yet — the swap waits for the scroll to land.
    expect(queryByText("Sam wants to refer you")).toBeNull();
    act(() => {
      jest.advanceTimersByTime(300);
    });
    expect(getByText("Sam wants to refer you")).toBeTruthy();
    jest.useRealTimers();
  });

  it("caught up: says so, with one way to find more; closed hides behind a link", () => {
    const { getByText, getByRole, queryByText } = render(
      <ReferralsSections
        {...base}
        loading={false}
        rows={rowsWith([])}
        onUpNextAction={jest.fn()}
        onQuickCheckIn={jest.fn()}
      />,
    );
    expect(getByText(/caught up/)).toBeTruthy();
    expect(getByRole("button", { name: "Find more sponsors" })).toBeTruthy();
    expect(queryByText("Old Match")).toBeNull();
    fireEvent.press(getByRole("button", { name: "Show 1 closed" }));
    expect(getByText("Old Match")).toBeTruthy();
  });
});
